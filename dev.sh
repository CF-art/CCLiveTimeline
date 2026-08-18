#!/usr/bin/env bash
#
# ClaudeCode Live Timeline — 分别启动 / 停止前端、后端的开发脚本
#
# 用法:
#   ./dev.sh backend     # 只启动后端 (uvicorn :8000) — 后台运行 + PID 文件
#   ./dev.sh frontend    # 只启动前端 (vite dev :5173) — 后台运行 + PID 文件
#   ./dev.sh all         # 先后端再前端，然后跟随输出
#   ./dev.sh stop        # 停掉本脚本启动的前端 + 后端
#   ./dev.sh status      # 查看前后端运行状态
#
# 环境变量（可覆盖）:
#   CCLIVE_HOST / CCLIVE_PORT / CCLIVE_FRONTEND_PORT / PYTHON
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT/backend"
FRONTEND_DIR="$ROOT/frontend"

BACKEND_HOST="${CCLIVE_HOST:-127.0.0.1}"
BACKEND_PORT="${CCLIVE_PORT:-8000}"
FRONTEND_PORT="${CCLIVE_FRONTEND_PORT:-5173}"
BACKEND_BASE="http://$BACKEND_HOST:$BACKEND_PORT"

PID_BACKEND="/tmp/cclive-backend.pid"
PID_FRONTEND="/tmp/cclive-frontend.pid"
LOG_BACKEND="/tmp/cclive-backend.log"
LOG_FRONTEND="/tmp/cclive-frontend.log"

PY="${PYTHON:-python3}"

is_running() { # pidfile
  [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null
}

start_backend() {
  if is_running "$PID_BACKEND"; then
    echo "[backend] 已在运行 (pid $(cat "$PID_BACKEND"))"
    return 0
  fi
  echo "[backend] 启动 $BACKEND_BASE → log: $LOG_BACKEND"
  ( cd "$BACKEND_DIR" \
      && exec "$PY" -m uvicorn app.main:app --host "$BACKEND_HOST" --port "$BACKEND_PORT" ) \
    >"$LOG_BACKEND" 2>&1 &
  echo $! > "$PID_BACKEND"
  for _ in $(seq 1 40); do
    if curl -sf "$BACKEND_BASE/api/health" >/dev/null 2>&1; then
      echo "[backend] 就绪 OK"
      return 0
    fi
    sleep 0.25
  done
  echo "[backend] 启动超时，请查看 $LOG_BACKEND" >&2
  exit 1
}

start_frontend() {
  if is_running "$PID_FRONTEND"; then
    echo "[frontend] 已在运行 (pid $(cat "$PID_FRONTEND"))"
    return 0
  fi
  [ -f "$FRONTEND_DIR/package.json" ] || { echo "[frontend] 找不到 $FRONTEND_DIR/package.json" >&2; exit 1; }
  echo "[frontend] 启动 http://$BACKEND_HOST:$FRONTEND_PORT → log: $LOG_FRONTEND"
  # vite 默认绑定 IPv6 环回 ::1，用 --host 强制绑定到 BACKEND_HOST（IPv4）方便访问
  ( cd "$FRONTEND_DIR" \
      && CCLIVE_BACKEND="$BACKEND_BASE" CCLIVE_FRONTEND_PORT="$FRONTEND_PORT" \
         exec npm run dev -- --host "$BACKEND_HOST" ) \
    >"$LOG_FRONTEND" 2>&1 &
  echo $! > "$PID_FRONTEND"
  for _ in $(seq 1 40); do
    if curl -sf "http://$BACKEND_HOST:$FRONTEND_PORT" >/dev/null 2>&1; then
      echo "[frontend] 就绪 OK"
      return 0
    fi
    sleep 0.25
  done
  echo "[frontend] 启动超时，请查看 $LOG_FRONTEND" >&2
  exit 1
}

stop_one() { # name pidfile
  local name="$1" pf="$2"
  if is_running "$pf"; then
    local p; p="$(cat "$pf")"
    kill "$p" 2>/dev/null && echo "[$name] 已停止 (pid $p)"
    rm -f "$pf"
  else
    echo "[$name] 未在运行"
  fi
}

case "${1:-all}" in
  backend)  start_backend ;;
  frontend) start_frontend ;;
  all)
    start_backend
    start_frontend
    echo "── ClaudeCode Live Timeline ─────────────────────"
    echo "  后端  $BACKEND_BASE   前端  http://$BACKEND_HOST:$FRONTEND_PORT"
    echo "  按 Ctrl+C 结束前台跟随（前后端仍在后台运行）"
    echo "  停止: ./dev.sh stop"
    echo "───────────────────────────────────────────────"
    tail -f "$LOG_BACKEND" "$LOG_FRONTEND"
    ;;
  stop)
    stop_one "frontend" "$PID_FRONTEND"
    stop_one "backend"  "$PID_BACKEND"
    ;;
  status)
    echo -n "backend  : "; is_running "$PID_BACKEND" && echo "运行中 pid $(cat "$PID_BACKEND")" || echo "未运行"
    echo -n "frontend : "; is_running "$PID_FRONTEND" && echo "运行中 pid $(cat "$PID_FRONTEND")" || echo "未运行"
    ;;
  *) echo "用法: ./dev.sh {backend|frontend|all|stop|status}" >&2; exit 1 ;;
esac
