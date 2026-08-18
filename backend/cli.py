"""cc-live CLI 入口（旁路 Observability 版）。

不再「拉起来一个 Claude 子进程」，而是安装 hook + 启动后端观察者，
从而观察用户在任何终端/IDE 里运行的任何 Claude Code 会话——并且绝不影响 cc。

命令：
  cc-live run       启动后端+前端、安装 hooks、打开浏览器，保持观察
  cc-live hooks     安装 / 查看 / 卸载 hooks
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path

# 允许以 `python -m cli` 或 `cc-live` 方式运行
sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import hooks_install  # noqa: E402

BACKEND_HOST = os.environ.get("CCLIVE_HOST", "127.0.0.1")
BACKEND_PORT = int(os.environ.get("CCLIVE_PORT", "8000"))
FRONTEND_PORT = int(os.environ.get("CCLIVE_FRONTEND_PORT", "5173"))
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
BACKEND_BASE = f"http://{BACKEND_HOST}:{BACKEND_PORT}"


def _start_backend() -> subprocess.Popen:
    env = dict(os.environ)
    env.setdefault("CCLIVE_SOCK", "/tmp/cclive.sock")
    backend_dir = Path(__file__).resolve().parent
    cmd = [
        sys.executable, "-m", "uvicorn", "app.main:app",
        "--host", BACKEND_HOST, "--port", str(BACKEND_PORT),
    ]
    return subprocess.Popen(
        cmd, cwd=backend_dir, env=env,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )


def _wait_for_backend(proc: subprocess.Popen, timeout: float = 15.0) -> bool:
    import urllib.request
    deadline = time.time() + timeout
    while time.time() < deadline:
        if proc.poll() is not None:
            return False
        try:
            urllib.request.urlopen(f"{BACKEND_BASE}/api/health", timeout=1)
            return True
        except Exception:
            time.sleep(0.3)
    return False


def _start_frontend() -> subprocess.Popen | None:
    if not (FRONTEND_DIR / "package.json").exists():
        print("[cc-live] WARN: frontend not found, skipping dev server", file=sys.stderr)
        return None
    env = dict(os.environ)
    env["CCLIVE_FRONTEND_PORT"] = str(FRONTEND_PORT)
    env["CCLIVE_BACKEND"] = BACKEND_BASE
    return subprocess.Popen(
        ["npm", "run", "dev"], cwd=FRONTEND_DIR, env=env,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )


def _wait_for_url(url: str, timeout: float = 20.0) -> bool:
    import urllib.request
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            urllib.request.urlopen(url, timeout=1)
            return True
        except Exception:
            time.sleep(0.3)
    return False


def cmd_run(args) -> int:
    print("[cc-live] 安装 hooks ...")
    added = hooks_install.install_hooks()
    print(f"[cc-live] hooks 就绪（新增事件: {', '.join(added) or '无，已存在'}）")

    backend = _start_backend()
    if not _wait_for_backend(backend):
        print("[cc-live] ERROR: 后端启动失败（端口占用？）", file=sys.stderr)
        return 1
    print(f"[cc-live] 后端就绪 {BACKEND_BASE}（观察 socket: /tmp/cclive.sock）")

    frontend = _start_frontend()
    frontend_url = None
    if frontend:
        _wait_for_url(f"http://{BACKEND_HOST}:{FRONTEND_PORT}")
        frontend_url = f"http://{BACKEND_HOST}:{FRONTEND_PORT}"
        print(f"[cc-live] 前端就绪 {frontend_url}")

    if not args.no_browser and frontend_url:
        threading.Timer(1.0, lambda: webbrowser.open(frontend_url)).start()

    print("[cc-live] 正在观察所有 Claude Code 会话…… 在任何终端运行 cc 即可看到时间线。")
    print("[cc-live] 按 Ctrl+C 停止（会自动卸载 hooks）")
    try:
        while True:
            time.sleep(10)
    except KeyboardInterrupt:
        print("\n[cc-live] 卸载 hooks ...")
        removed = hooks_install.uninstall_hooks()
        print(f"[cc-live] 已卸载（{', '.join(removed) or '无'}）")
    finally:
        backend.terminate()
        backend.wait()
        if frontend:
            frontend.terminate()
            frontend.wait()
    return 0


def cmd_hooks(_args) -> int:
    settings = hooks_install._load_settings()
    hooks = settings.get("hooks") or {}
    print("已配置的 hook 事件：")
    for event, groups in hooks.items():
        for g in groups:
            for h in g.get("hooks") or []:
                cmd = h.get("command", "")
                ours = "CCLIVE" if hooks_install._is_ours(h) else "other"
                print(f"  {event:<20} [{ours:<6}] {cmd}")
    if not any(g.get("hooks") for _, gs in hooks.items() for g in gs):
        print("  (无)")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="cc-live", description="ClaudeCode Live Timeline (Observability)")
    sub = parser.add_subparsers(dest="command")

    run = sub.add_parser("run", help="启动后前端 + 安装 hooks，观察所有 cc 会话")
    run.add_argument("--no-browser", action="store_true")

    hooks = sub.add_parser("hooks", help="查看已安装的 hooks")
    hooks.add_argument("--remove", action="store_true", help="卸载 cc-live 的 hooks")

    args = parser.parse_args()
    if args.command == "run":
        return cmd_run(args)
    if args.command == "hooks":
        if getattr(args, "remove", False):
            removed = hooks_install.uninstall_hooks()
            print(f"已卸载 hooks（{', '.join(removed) or '无'}）")
            return 0
        return cmd_hooks(args)

    parser.print_help()
    return 1


if __name__ == "__main__":
    sys.exit(main())
