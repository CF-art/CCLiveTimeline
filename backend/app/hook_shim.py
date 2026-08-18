"""ClaudeCode Live Timeline hook shim。

Claude Code 在每个 hook 事件（PreToolUse / PostToolUse / SessionStart / SessionEnd /
Notification / Stop ...）时调用本程序，我们把它收到的 JSON 原样转发到本机 socket，
由后端落库 + WebSocket 广播。

「不影响 cc」的保证：
- 恒定 exit 0：即使出错也从不让 Claude 的 hook 流程感知到失败；
- 200ms 超时看门狗：转发动作被线程限定在 200ms 内，超时立即退出；
- 不向 stdout 输出任何 decision JSON / permissionDecision；也不阻塞主流程。

可用环境变量（由 cc-live 安装时写入）：
- CCLIVE_SOCK       本机 Unix socket 路径（macOS/Linux）
- CCLIVE_HOOK_CMD   调试：直接输出收到的 payload 到该路径而非 socket
"""
from __future__ import annotations

import json
import os
import socket
import sys
import threading
import time

SOCK_PATH = os.environ.get("CCLIVE_SOCK", "/tmp/cclive.sock")
WATCHDOG_MS = int(os.environ.get("CCLIVE_HOOK_TIMEOUT_MS", "200"))


def _read_stdin_json() -> dict | None:
    try:
        raw = sys.stdin.read() or "{}"
        return json.loads(raw)
    except Exception:
        return {}


def _send_via_socket(payload: dict) -> None:
    """尝试连接本机 socket 并发送（fire-and-forget）。任何异常都吞掉。"""
    try:
        if os.name == "nt":  # Windows 命名管道（占位）
            return
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
            s.settimeout(0.15)
            s.connect(SOCK_PATH)
            data = (json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8")
            s.sendall(data)
    except Exception:
        # 后端没起来 / socket 忙：静默丢弃，绝不影响 cc
        pass


def _watchdog_kill() -> None:
    """超过阈值后硬退出进程，保证 cc 的 hook 调用永远不被拖住。"""
    time.sleep(WATCHDOG_MS / 1000.0)
    os._exit(0)


def main() -> int:
    threading.Thread(target=_watchdog_kill, daemon=True).start()

    # 富集来源信息，便于后端区分 agent / 会话
    payload: dict = _read_stdin_json() or {}
    payload["_cclive_time"] = time.time()
    payload.setdefault("session_id", payload.get("session_id"))
    payload.setdefault("cwd", os.getcwd())

    if os.environ.get("CCLIVE_HOOK_ECHO"):
        echo = os.environ["CCLIVE_HOOK_ECHO"]
        try:
            with open(echo, "a") as f:
                f.write(json.dumps(payload, ensure_ascii=False) + "\n")
        except Exception:
            pass
        return 0

    _send_via_socket(payload)
    return 0


if __name__ == "__main__":
    sys.exit(main())
