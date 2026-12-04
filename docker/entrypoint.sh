#!/usr/bin/env bash
set -euo pipefail
export DISPLAY=:99
export ELECTRON_DISABLE_SANDBOX=1
# Listen on all interfaces inside the container; publish the port explicitly.
export LUBAN_HOST="${LUBAN_HOST:-0.0.0.0}"

if ! pgrep -x Xvfb >/dev/null 2>&1; then
  Xvfb :99 -screen 0 1920x1080x24 -nolisten tcp >/tmp/xvfb.log 2>&1 &
  sleep 1
fi

cd /opt/luban
exec ./node_modules/.bin/tsx apps/server/src/index.ts
