#!/bin/bash
# Entrypoint for the ClawGate sandbox-browser container.
# Launches headless Google Chrome with CDP and socat to proxy the debugging port
# to 0.0.0.0:9222 so OpenClaw can reach it.
#
# OpenClaw launches this container with:
#   --read-only --cap-drop ALL --security-opt no-new-privileges --user 0:0
#
# /tmp is symlinked to /dev/shm in the Dockerfile, so browser state can live on
# writable tmpfs even though the container root filesystem is read-only.

set -eo pipefail

CDP_INTERNAL_PORT=9223
CDP_EXTERNAL_PORT="${OPENCLAW_BROWSER_CDP_PORT:-9222}"

CHROME_PID=""
SOCAT_PID=""

cleanup() {
  kill "${CHROME_PID}" "${SOCAT_PID}" 2>/dev/null || true
  wait 2>/dev/null || true
}
trap cleanup EXIT

mkdir -p /tmp/chrome-profile /tmp/chrome-crashes /tmp/home /tmp/.chrome/config /tmp/.chrome/cache
export HOME=/tmp/home
export XDG_CONFIG_HOME=/tmp/.chrome/config
export XDG_CACHE_HOME=/tmp/.chrome/cache
export XDG_RUNTIME_DIR=/tmp

CHROME_ARGS=(
  --headless=new
  --remote-debugging-address=127.0.0.1
  --remote-debugging-port="${CDP_INTERNAL_PORT}"
  --disable-gpu
  --disable-dev-shm-usage
  --disable-software-rasterizer
  --disable-breakpad
  --no-zygote
  --no-first-run
  --user-data-dir=/tmp/chrome-profile
  --crash-dumps-dir=/tmp/chrome-crashes
)

if [ "${OPENCLAW_BROWSER_NO_SANDBOX:-1}" = "1" ]; then
  CHROME_ARGS+=(--no-sandbox --disable-setuid-sandbox)
fi

/usr/bin/google-chrome-stable "${CHROME_ARGS[@]}" &
CHROME_PID=$!

for i in $(seq 1 30); do
  if curl -sf "http://127.0.0.1:${CDP_INTERNAL_PORT}/json/version" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

if ! curl -sf "http://127.0.0.1:${CDP_INTERNAL_PORT}/json/version" >/dev/null 2>&1; then
  echo "ERROR: Chrome did not start on port ${CDP_INTERNAL_PORT}" >&2
  exit 1
fi

echo "Chrome CDP listening on 127.0.0.1:${CDP_INTERNAL_PORT}"

socat "TCP-LISTEN:${CDP_EXTERNAL_PORT},fork,reuseaddr,bind=0.0.0.0" \
      "TCP:127.0.0.1:${CDP_INTERNAL_PORT}" &
SOCAT_PID=$!

echo "CDP proxy: 0.0.0.0:${CDP_EXTERNAL_PORT} -> 127.0.0.1:${CDP_INTERNAL_PORT}"

wait "$CHROME_PID"
