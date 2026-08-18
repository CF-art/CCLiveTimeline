"""旁路 Observability 观察者（不影响 cc）。

两条数据通道，都汇入现有 SQLite + WebSocket：
1. Hook 通道：cc-live 在 ~/.claude/settings.json 里追加 hooks，
   每个 hook 事件由 hook_shim 转发到本机 Unix socket，本模块在此监听。
2. Transcript 通道（兜底）：只读 tail 各会话的 transcript JSONL，
   补全 hook 可能漏掉的历史事件 / 纯文本消息。

二者都不修改 Claude 的行为：hook 恒 exit 0、只读 transcript，
即使本观察者崩溃也绝不阻塞或改变 cc 会话。
"""
from __future__ import annotations

import asyncio
import json
import os
import socket
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from sqlmodel import Session as DBSession

from . import db
from .models import EventType, SessionStatus
from .parser import extract_agent, map_hook_payload
from .ws_manager import manager

SOCK_PATH = os.environ.get("CCLIVE_SOCK", "/tmp/cclive.sock")

# 会话空闲多久（秒）自动收尾，避免僵尸会话一直占着 Live 工位
SESSION_TIMEOUT = float(os.environ.get("CCLIVE_SESSION_TIMEOUT", "1800"))

# LLM 调用归组宽限期（秒）：同一次流式调用（thinking/text/tool_use 块）超过
# 这个跨度仍无新块，就视为已结束并结算，避免 pending 永不结算。
LLMCALL_GRACE = float(os.environ.get("CCLIVE_LLMCALL_GRACE", "60"))

# session_id -> 观察到的 transcript 文件偏移（bytes），用于增量 tail
_transcript_pos: dict[str, int] = {}
_transcript_paths: dict[str, str] = {}
_lock = threading.Lock()

# session_id -> 最近一次事件时间（time.monotonic），供 timeout_loop 判定僵尸会话
_last_activity: dict[str, float] = {}

# msg_id -> 待结算的 LLM 调用（跨多次 tail 批次累积首个/末个块的时间戳）。
# 同一次流式调用（同 message.id）共享同一份 usage 累计值，token 只计一次；
# duration = 末个块 - 首个块。见新 msg_id 即结算旧的，transcript_loop 兜底超时结算。
_pending_calls: dict[str, dict] = {}


# ---------------------------------------------------------------------------
# 事件落库 + 广播（在同进程 uvicorn loop 内运行，可直接 await）
# ---------------------------------------------------------------------------

async def ingest_event(session_id: str, agent: dict, etype: EventType,
                       title: str, detail: str = "", metadata: dict | None = None,
                       project_path: str | None = None) -> None:
    """落库一条事件并广播。session 不存在时自动创建；agent 为 {id,name,emoji,type}。"""
    with DBSession(db.engine) as s:
        db.ensure_session(s, session_id, project_path or ".")
        db.get_or_create_agent(s, agent["id"], name=agent.get("name"),
                               emoji=agent.get("emoji", "👩‍💻"),
                               agent_type=agent.get("type", "coding"))
        event = db.add_event(
            s, session_id, agent["id"], etype, title, detail, metadata or {},
        )
    payload = {"type": "event", "data": db._event_payload(event)}
    await manager.broadcast(session_id, payload)


async def ingest_hook_payload(payload: dict) -> None:
    """处理一条来自通道 1 的 hook payload。"""
    session_id = payload.get("session_id")
    if not session_id:
        return
    project_path = payload.get("cwd") or "."
    _last_activity[session_id] = time.monotonic()
    # 记录 transcript 路径供兜底通道使用
    _transcript_paths[session_id] = payload.get("transcript_path") or _transcript_paths.get(session_id, "")

    agent = extract_agent(payload)

    mapped = map_hook_payload(payload)
    if mapped is None:
        return
    etype, title, detail, metadata = mapped

    if etype == EventType.START:
        with DBSession(db.engine) as s:
            db.ensure_session(s, session_id, project_path)
        # START 事件本身也记录
    await ingest_event(session_id, agent, etype, title, detail, metadata,
                       project_path)

    if payload.get("hook_event_name") == "SessionEnd":
        with DBSession(db.engine) as s:
            db.end_session(s, session_id, SessionStatus.COMPLETED)
        await manager.broadcast(session_id, {
            "type": "session_end", "data": {"status": "completed"},
        })


# ---------------------------------------------------------------------------
# 通道 1：Unix socket server
# ---------------------------------------------------------------------------

async def _handle_conn(reader: asyncio.StreamReader, _writer) -> None:
    # 每条 hook 转发一行 JSON
    line = (await reader.readline()).decode("utf-8", errors="replace").strip()
    if not line:
        return
    try:
        payload = json.loads(line)
    except json.JSONDecodeError:
        return
    try:
        await ingest_hook_payload(payload)
    except Exception:
        # 观察者失败绝不影响 cc
        pass


async def start_socket_server() -> asyncio.AbstractServer:
    if os.path.exists(SOCK_PATH):
        try:
            os.unlink(SOCK_PATH)
        except OSError:
            pass
    server = await asyncio.start_unix_server(_handle_conn, path=SOCK_PATH)
    return server


# ---------------------------------------------------------------------------
# 通道 2：transcript 只读监听（兜底）
# ---------------------------------------------------------------------------

async def tail_transcript(session_id: str, path: str) -> None:
    """增量读取一个 transcript JSONL 的（近乎）新行，作为 hook 的补全。

    hook 已覆盖工具调用等结构化事件；本通道专门抓取纯文本 assistant 消息
    与历史事件，避免 UI 时间线空洞。
    """
    path = Path(path)
    if not path.exists():
        return
    try:
        size = path.stat().st_size
    except OSError:
        return
    pos = _transcript_pos.get(session_id, 0)
    if pos == 0 or size < pos:
        # 首次见面：不回放整份历史（避免把已结束会话灌满），只从当前开始
        pos = size
        _transcript_pos[session_id] = pos
        return
    if size <= pos:
        return
    # 确实有新增内容，刷新会话活跃时间（否则空文件会一直刷新导致永不超时）
    _last_activity[session_id] = time.monotonic()
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            f.seek(pos)
            new_lines = f.read()
            _transcript_pos[session_id] = f.tell()
    except OSError:
        return

    for line in new_lines.splitlines():
        if not line.strip():
            continue
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            continue
        rtype = record.get("type", "")
        # tool_use 已由 hook 通道覆盖，这里只取 assistant 纯文本做 MESSAGE/THINKING
        if rtype == "assistant":
            await _note_assistant_call(session_id, record)
            text = _extract_text(record.get("message") or {})
            if text:
                await ingest_event(
                    session_id,
                    {"id": "claude", "name": "Claude", "emoji": "👩‍💻", "type": "coding"},
                    EventType.THINKING, "Thinking", text[:500],
                    {"source": "transcript"},
                )


def _extract_text(message: dict) -> str:
    parts = []
    for block in message.get("content") or []:
        if isinstance(block, dict) and block.get("type") == "text":
            parts.append(block.get("text", ""))
    return "\n".join(p for p in parts if p).strip()


def _parse_ts(raw) -> datetime | None:
    """解析 transcript 的 ISO 时间戳（'Z' 后缀补时区）；解析失败返回 None。"""
    if not raw:
        return None
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return None


async def _settle_call(msg_id: str, entry: dict) -> None:
    """结算一笔待结算的 LLM 调用：按 msgid 归组的 token + 单次耗时，落库广播。

    已结算（无 token 的纯空消息）直接丢弃。观察者的失败绝不影响 cc。
    """
    try:
        if "has_token" in entry and not entry["has_token"]:
            return
        first = entry.get("first_ts")
        last = entry.get("last_ts")
        duration_ms = int((last - first).total_seconds() * 1000) if (first and last) else 0
        usage = entry.get("usage") or {}
        with DBSession(db.engine) as s:
            if db.get_session(s, entry["session_id"]) is None:
                return
            call = db.add_llm_call(
                s,
                entry["session_id"],
                entry.get("agent_id", "claude"),
                msg_id,
                entry.get("model", ""),
                first or datetime.now(timezone.utc),
                int(usage.get("input_tokens") or 0),
                int(usage.get("output_tokens") or 0),
                int(usage.get("cache_read_input_tokens") or 0),
                int(usage.get("cache_creation_input_tokens") or 0),
                duration_ms,
            )
        payload = {"type": "llm_call", "data": db._llmcall_payload(call)}
        await manager.broadcast(entry["session_id"], payload)
    except Exception:
        pass


async def _note_assistant_call(session_id: str, record: dict) -> None:
    """记录一条 assistant 消息块，累计同一次调用（同 msgid）的 token 与耗时跨度。

    同一次流式调用（thinking/text/tool_use 分块）共享同一 msgid 与同一份 usage
    累计值：token 只计一次，duration = 末块时间 - 首块时间。见同 session 的
    新 msgid 即结算旧的；跨批次未触发的由 transcript_loop 超时兜底。
    """
    msg = record.get("message") or {}
    if not isinstance(msg, dict):
        return
    msg_id = msg.get("id")
    if not msg_id:
        return
    ts = _parse_ts(record.get("timestamp"))
    if ts is None:
        ts = datetime.now(timezone.utc)

    existing = _pending_calls.get(msg_id)
    if existing is not None:
        # 同一调用的后续块：更新末块时间、最新 usage / model
        existing["last_ts"] = ts
        if msg.get("usage"):
            existing["usage"] = msg["usage"]
        if msg.get("model"):
            existing["model"] = msg["model"]
        return

    # 同 session 的其它进行中调用已被新 msgid 替换 → 前一个调用已结束
    for oid in [k for k, v in _pending_calls.items()
                if v.get("session_id") == session_id and k != msg_id]:
        await _settle_call(oid, _pending_calls.pop(oid, None))

    _pending_calls[msg_id] = {
        "session_id": session_id,
        "agent_id": "claude",
        "msg_id": msg_id,
        "model": msg.get("model") or "",
        "first_ts": ts,
        "last_ts": ts,
        "usage": msg.get("usage") or {},
        "has_token": bool(msg.get("usage")),
    }


async def _settle_stale_calls(now: datetime) -> None:
    """结算超过宽限期未更新的进行中调用（会话结束后不会再有新块触发）。"""
    grown = None
    for msg_id, entry in list(_pending_calls.items()):
        last = entry.get("last_ts")
        if last is None:
            continue
        if (now - last).total_seconds() > LLMCALL_GRACE:
            grown = _pending_calls.pop(msg_id, None)
            await _settle_call(msg_id, grown)


def _extract_text(message: dict) -> str:
    parts = []
    for block in message.get("content") or []:
        if isinstance(block, dict) and block.get("type") == "text":
            parts.append(block.get("text", ""))
    return "\n".join(p for p in parts if p).strip()


async def transcript_loop(interval: float = 1.0) -> None:
    """周期性 tail 所有已知 transcript（只读），并结算超时的 LLM 调用。"""
    while True:
        await asyncio.sleep(interval)
        for session_id, path in list(_transcript_paths.items()):
            try:
                await tail_transcript(session_id, path)
            except Exception:
                continue
        # 结算那些已经没有新块、未被"见新 msgid"触发的进行中调用
        try:
            await _settle_stale_calls(datetime.now(timezone.utc))
        except Exception:
            pass


# ---------------------------------------------------------------------------
# 僵尸会话收尾：空闲超过阈值自动 end
# ---------------------------------------------------------------------------

async def timeout_loop(interval: float = 30.0) -> None:
    """周期性检查仍在 running 的会话；若超过 SESSION_TIMEOUT 秒无新事件，
    判定会话已非正常退出（终端直接关掉/进程被杀），自动收尾并广播，
    避免僵尸会话一直占着 Live 工位。
    """
    while True:
        await asyncio.sleep(interval)
        now = time.monotonic()
        # 先看内存里有没有 idle 标记；只有本进程观察过的会话才可能在这里
        stale = [
            sid for sid, last in list(_last_activity.items())
            if now - last > SESSION_TIMEOUT
        ]
        if not stale:
            continue
        # 再以 DB 为准确认仍 running（避免重复 end / 误 end 已收尾会话）
        with DBSession(db.engine) as s:
            for session_id in stale:
                session = db.get_session(s, session_id)
                if session is None or session.status != SessionStatus.RUNNING:
                    _last_activity.pop(session_id, None)
                    continue
                db.end_session(s, session_id, SessionStatus.COMPLETED)
                _last_activity.pop(session_id, None)
                await manager.broadcast(session_id, {
                    "type": "session_end",
                    "data": {"status": "completed", "reason": "timeout"},
                })


# ---------------------------------------------------------------------------
# 生命周期编排（被 FastAPI lifespan 或 CLI 调用）
# ---------------------------------------------------------------------------

async def run_watcher(run_forever: bool = True) -> None:
    """启动 socket server + transcript 兜底循环 + 僵尸会话超时收尾。"""
    server = await start_socket_server()
    t_loop = asyncio.create_task(transcript_loop())
    to_loop = asyncio.create_task(timeout_loop())
    if run_forever:
        try:
            await asyncio.Future()  # 永不结束，直到取消
        finally:
            server.close()
            t_loop.cancel()
            to_loop.cancel()


def start_watcher_in_thread() -> threading.Thread:
    """在独立线程里跑 watcher 的事件循环（供 CLI 使用，无需依赖 FastAPI lifespan）。"""
    def _run():
        try:
            asyncio.run(run_watcher(run_forever=True))
        except Exception:
            pass
    t = threading.Thread(target=_run, daemon=True)
    t.start()
    return t
