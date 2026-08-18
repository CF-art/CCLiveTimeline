"""Claude Code hooks 安装 / 卸载。

cc-live 通过向 `~/.claude/settings.json` 的 hooks 配置追加一条命令 hook，
让 Claude Code 在每个事件触发时调用 `cclive-hook`（hook_shim），事件经
hook_shim 转发到本机 socket，由后端观察者落库 + 广播。

关键保证（不影响 cc）：
- 追加而非覆盖：与用户已有 hook 共存（hooks 跨来源 merge）；
- hook_shim 恒 exit 0 + 200ms 超时自断，绝不断言 agent；
- 退出 cc-live 时可卸载我们追加的条目，保留用户其它 hook。

环境变量：
- CCLIVE_SOCK             socket 路径
- CCLIVE_HOOK_DIR         生成 wrapper 的目录（默认 ~/.claude/cclive）
- CCLIVE_HOOK_CMD         手动指定 hook 命令（覆盖，需自行确保无空格/已引用）
"""
from __future__ import annotations

import json
import os
import shutil
import stat
import sys
from pathlib import Path

USER_SETTINGS = Path.home() / ".claude" / "settings.json"
HOOK_DIR = Path(os.environ.get("CCLIVE_HOOK_DIR", Path.home() / ".claude" / "cclive"))
HOOK_BIN = HOOK_DIR / "hook"
HOOK_MARKER = "cclive"  # 用于识别「属于 cc-live」的 hook 命令


# 我们管理的 hook 事件（与 README 相同的周期事件）
HOOK_EVENTS = [
    "SessionStart", "SessionEnd", "UserPromptSubmit", "PreToolUse",
    "PostToolUse", "PostToolUseFailure", "Notification", "Stop",
    "PermissionRequest",
]


def hook_command() -> str:
    """生成一个「无空格路径」的可执行 wrapper，返回其绝对路径。

    根因修复：Claude Code 将 command 拆词执行；若直接把 python 与
    含空格的真实 shim 路径拼进 command，会被拆成 `python .../CC` 而失败、
    非零退出从而阻塞 cc。因此我们把调用逻辑写进一个存放在无空格目录的
    wrapper 脚本（内部用引号包裹带空格的真实路径），command 只指向这个
    无空格路径，绝无空格、绝不因路径截断而翻车。
    """
    env_cmd = os.environ.get("CCLIVE_HOOK_CMD")
    if env_cmd:
        return env_cmd

    py = shutil.which(sys.executable) or sys.executable
    shim = Path(__file__).resolve().with_name("hook_shim.py")
    sock = os.environ.get("CCLIVE_SOCK", "/tmp/cclive.sock")

    script = (
        "#!/bin/sh\n"
        f"export CCLIVE_SOCK=\"{sock}\"\n"
        f"exec \"{py}\" \"{shim}\" \"$@\"\n"
    )
    HOOK_DIR.mkdir(parents=True, exist_ok=True)
    HOOK_BIN.write_text(script, encoding="utf-8")
    HOOK_BIN.chmod(HOOK_BIN.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)
    return str(HOOK_BIN)


def _load_settings() -> dict:
    if not USER_SETTINGS.exists():
        return {}
    try:
        return json.loads(USER_SETTINGS.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return {}


def _save_settings(data: dict) -> None:
    USER_SETTINGS.parent.mkdir(parents=True, exist_ok=True)
    # 保留原文件的权限位，避免安全回归
    USER_SETTINGS.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def _is_ours(hook: dict) -> bool:
    cmd = (hook.get("command") or "").strip()
    # 新 wrapper：~/.claude/cclive/hook ；旧版残留：*hook_shim.py
    return HOOK_MARKER in cmd.split("/") or cmd.endswith("hook_shim.py")


def install_hooks() -> list[str]:
    """向用户 settings 追加我们的事件 hook，返回新增的事件名列表。"""
    settings = _load_settings()
    hooks_cfg = settings.setdefault("hooks", {})
    cmd = hook_command()
    added: list[str] = []

    for event in HOOK_EVENTS:
        groups = hooks_cfg.setdefault(event, [])
        # 找到 matcher=.* 的组，或新建
        group = None
        for g in groups:
            if g.get("matcher") == ".*":
                group = g
                break
        if group is None:
            group = {"matcher": ".*", "hooks": []}
            groups.append(group)
        entries = group.setdefault("hooks", [])
        # 若已有我们/他人的该命令，则跳过，避免重复
        if any(_is_ours(h) for h in entries):
            continue
        entries.append({"type": "command", "command": cmd})
        added.append(event)

    if added:
        _save_settings(settings)
    return added


def uninstall_hooks() -> list[str]:
    """移除我们追加的 hook 条目，保留其它 hook。"""
    settings = _load_settings()
    hooks_cfg = settings.get("hooks") or {}
    removed: list[str] = []
    dirty = False

    for event, groups in list(hooks_cfg.items()):
        for g in list(groups):
            entries = g.get("hooks") or []
            before = len(entries)
            g["hooks"] = [h for h in entries if not _is_ours(h)]
            if len(g["hooks"]) != before:
                removed.append(event)
                dirty = True
            # 组里没有钩子了就移除该组
            if not g.get("hooks"):
                groups.remove(g)
                dirty = True

    if dirty:
        # 去掉空的事件键
        for event in [e for e, gs in hooks_cfg.items() if not gs]:
            del hooks_cfg[event]
        if not hooks_cfg and "hooks" in settings:
            del settings["hooks"]
        _save_settings(settings)
    return removed
