#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

web_pid=""
worker_pid=""

cleanup() {
  trap - EXIT TERM INT
  [ -n "$web_pid" ] && kill -TERM -- "-$web_pid" 2>/dev/null || true
  [ -n "$worker_pid" ] && kill -TERM -- "-$worker_pid" 2>/dev/null || true
  wait 2>/dev/null || true
}
trap cleanup EXIT TERM INT

setsid pnpm start &
web_pid=$!

setsid node --env-file=.env dist/worker.js &
worker_pid=$!

# 任一进程退出就整体退出，交给 1Panel 发现异常后重启
wait -n "$web_pid" "$worker_pid" || true
echo "Web 或 Worker 已退出，正在停止另一个进程" >&2
exit 1
