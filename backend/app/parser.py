"""Claude Code 事件 → AgentEvent 转换器。

Claude Code 以 `--output-format stream-json` 输出 jsonl 事件流，每条形如：
    {"type":"assistant","message":{...},"session_id":"...","parent_tool_use_id":...}

我们根据 message 中的 tool_use / content blocks 把原始事件映射为
PRD 定义的事件类型（THINKING / READING / WRITING / RUNNING / TESTING ...）。
"""
from __future__ import annotations

from .models import EventType

# tool name -> (EventType, 模板 title)
_TOOL_MAP = {
    "Read": (EventType.READING, "Read file"),
    "Grep": (EventType.READING, "Search code"),
    "Glob": (EventType.READING, "Find files"),
    "SearchCodebase": (EventType.READING, "Explore codebase"),
    "WebSearch": (EventType.READING, "Search web"),
    "WebFetch": (EventType.READING, "Fetch URL"),
    "LS": (EventType.READING, "List files"),
    "Edit": (EventType.WRITING, "Edit file"),
    "Write": (EventType.WRITING, "Write file"),
    "MultiEdit": (EventType.WRITING, "Multi-edit file"),
    "SearchReplace": (EventType.WRITING, "Edit file"),
    "Bash": (EventType.RUNNING, "Run command"),
    "Task": (EventType.RUNNING, "Delegate task"),
    "TodoWrite": (EventType.RUNNING, "Update plan"),
    "RunCommand": (EventType.RUNNING, "Run command"),
    "WebSearchTool": (EventType.READING, "Search web"),
    "AskUserQuestion": (EventType.WAITING, "Waiting for user"),
    "NotifyUser": (EventType.WAITING, "Notify user"),
}

_TEST_KEYWORDS = ("pytest", "test", "coverage", "vitest", "jest", "go test")


def _extract_tool_input(message: dict) -> dict:
    """从 message 中提取 tool_use 及其 input。"""
    content = message.get("content") or []
    for block in content:
        if isinstance(block, dict) and block.get("type") == "tool_use":
            return block.get("name", ""), block.get("input", {})
        if isinstance(block, dict) and block.get("type") == "tool_result":
            return "", {}
    return "", {}


def _extract_text(message: dict) -> str:
    content = message.get("content") or []
    parts = []
    for block in content:
        if isinstance(block, dict) and block.get("type") == "text":
            parts.append(block.get("text", ""))
    return "\n".join(p for p in parts if p)


def _classify_tool(name: str, input_: dict) -> tuple[EventType, str, str]:
    """根据工具名和输入决定事件类型、标题、详情。"""
    etype, title = _TOOL_MAP.get(name, (EventType.RUNNING, f"Use {name}"))

    # Bash 里若是测试命令则归为 TESTING
    if name in ("Bash", "RunCommand"):
        cmd = str(input_.get("command", "")).lower()
        if any(k in cmd for k in _TEST_KEYWORDS):
            etype, title = EventType.TESTING, "Run tests"
            detail = input_.get("command", "")
            return etype, title, detail

    if name in ("Read", "LS", "Glob", "Grep"):
        detail = input_.get("file_path") or input_.get("path") or input_.get(
            "pattern", ""
        )
    elif name in ("Edit", "Write", "SearchReplace", "MultiEdit"):
        detail = input_.get("file_path", "")
    else:
        detail = str(input_.get("command", "")) or str(input_.get("query", ""))

    return etype, title, detail


def infer_event_type(record: dict) -> EventType:
    """推断记录对应的最大事件类型（供订阅原始流使用）。"""
    return parse_record(record)[0]


def parse_record(record: dict) -> tuple[EventType, str, str]:
    """把一条 Claude Code stream-json 记录映射为 (EventType, title, detail)。

    返回 (EventType.WAITING, "", "") 表示该记录无需生成事件。
    """
    rtype = record.get("type")
    message = record.get("message") or {}

    # 工具调用
    if rtype == "assistant":
        name, input_ = _extract_tool_input(message)
        if not name:
            text = _extract_text(message)
            return (EventType.THINKING, "Thinking", text or "") if text else (
                EventType.WAITING, "", "")
        return _classify_tool(name, input_)

    # 用户提问
    if rtype == "user":
        text = _extract_text(message)
        return (EventType.MESSAGE, "User message", text) if text else (
            EventType.WAITING, "", "")

    if rtype in ("result", "system", "stream_event", "thinking_events"):
        return (EventType.WAITING, "", "")

    return (EventType.WAITING, "", "")


# ---------------------------------------------------------------------------
# Hook payload → AgentEvent 映射
#
# Claude Code 的 hook 输入 JSON 含共通字段：
#   session_id, transcript_path, cwd, hook_event_name
# 以及事件特有字段，例如 PreToolUse/PostToolUse 额外带 tool_name + tool_input。
# ---------------------------------------------------------------------------

_HOOK_EVENT_LABEL = {
    "SessionStart": "Session started",
    "SessionEnd": "Session ended",
    "Stop": "Reply finished",
    "UserPromptSubmit": "New prompt",
    "Notification": "Notification",
    "PreToolUse": "Calling tool",
    "PostToolUse": "Called tool",
    "PostToolUseFailure": "Tool failed",
    "SubagentStart": "Subagent started",
    "SubagentStop": "Subagent finished",
    "PermissionRequest": "Waiting permission",
    "TaskCreated": "Task created",
    "TaskCompleted": "Task completed",
    "PreCompact": "Compacting context",
    "MessageDisplay": "Thinking",
}


def extract_agent(payload: dict) -> dict:
    """从 hook payload 提取 Agent 身份；无 subagent 标识则默认主 Claude。

    返回 {id, name, emoji, type}，供 watcher 区分 / 创建不同 Agent。
    目前可靠来源：Claude Code 的 subagent hook 会带 subagent_id，
    tool hook 在 subagent 调用时也会带对应的 subagent_id。
    """
    sub_id = payload.get("subagent_id")
    is_sub = bool(sub_id)
    agent_id = payload.get("agent_id") or (f"subagent-{sub_id}" if is_sub else "claude")
    return {
        "id": agent_id,
        "name": payload.get("agent_name") or ("Subagent" if is_sub else "Claude"),
        "emoji": payload.get("agent_emoji") or ("🤖" if is_sub else "👩‍💻"),
        "type": payload.get("agent_type") or ("subagent" if is_sub else "coding"),
    }


def map_hook_payload(payload: dict) -> tuple[EventType, str, str, dict] | None:
    """把一条 hook payload 映射为 (type, title, detail, metadata)。

    返回 None 表示该事件无需生成记录（例如无实质内容的事件）。
    """
    event_name = payload.get("hook_event_name") or ""
    session_id = payload.get("session_id")

    if event_name == "SessionStart":
        return (EventType.START, "Session started",
                payload.get("cwd") or "", {"session_id": session_id})

    if event_name == "SessionEnd":
        return (EventType.SUCCESS, "Session ended",
                payload.get("cwd") or "", {"session_id": session_id})

    if event_name in ("UserPromptSubmit",):
        text = payload.get("prompt") or _first_text(payload)
        return (EventType.MESSAGE, "User prompt", text or "", {"event": event_name})

    if event_name == "SubagentStart":
        sub_id = payload.get("subagent_id") or payload.get("agent_id") or "?"
        return (EventType.RUNNING, f"Subagent started ({sub_id})",
                "", {"event": event_name, "subagent_id": sub_id})

    if event_name == "SubagentStop":
        sub_id = payload.get("subagent_id") or payload.get("agent_id") or "?"
        return (EventType.SUCCESS, f"Subagent finished ({sub_id})",
                "", {"event": event_name, "subagent_id": sub_id})

    if event_name in ("PreToolUse", "PostToolUse", "PostToolUseFailure"):
        tool_name = payload.get("tool_name") or ""
        tool_input = payload.get("tool_input") or {}
        etype, title, detail = _classify_tool(tool_name, tool_input)
        if event_name == "PostToolUseFailure":
            etype, title = EventType.ERROR, "Tool failed"
        metadata = {"tool": tool_name, "event": event_name,
                    "session_id": session_id}
        sub_id = payload.get("subagent_id") or payload.get("agent_id")
        if sub_id:
            metadata["subagent_id"] = sub_id
        return (etype, title, detail, metadata)

    # 其余事件统一归为 THINKING/MESSAGE，但要有实质文本才发
    if event_name:
        detail = _first_text(payload)
        text = detail or _HOOK_EVENT_LABEL.get(event_name, event_name)
        return (EventType.THINKING, text, detail or "", {"event": event_name})

    return (EventType.WAITING, "", "", {})


def _first_text(payload: dict) -> str:
    for key in ("tool_input", "message", "reason"):
        val = payload.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
        if isinstance(val, dict):
            for subkey in ("prompt", "text", "reason", "message"):
                v = val.get(subkey)
                if isinstance(v, str) and v.strip():
                    return v.strip()
    return ""


__all__ = [
    "parse_record", "infer_event_type", "map_hook_payload",
    "EventType",
]
