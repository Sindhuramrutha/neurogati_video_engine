#!/usr/bin/env bash
# Opens the Explainer on macOS and Linux (Windows: start.ps1).
#   ./next/start.sh              opens the app (a second start brings the open window to the front)
#   ./next/start.sh --stop       closes the app, with its renders, voices and terminals (they go on at its next start)
#   ./next/start.sh --restart
# The app is rebuilt first when its code changed since the last build. Its log: .rt/logs/explainer.log.
set -euo pipefail
. "$(cd "$(dirname "$0")" && pwd)/tools/env.sh"
PORT=20130
LOG="$RT/logs/explainer.log"
up() { curl -s -o /dev/null -m 2 "http://127.0.0.1:$PORT/"; }
stop() {
  if ! up; then echo "The app is not running."; return; fi
  curl -s -m 5 -X POST -H 'content-type: application/json' -d '{}' "http://127.0.0.1:$PORT/api/close" >/dev/null || true
  for _ in $(seq 40); do up || break; sleep 0.25; done
  echo "The app is closed."
}
case "${1:-}" in --stop) stop; exit 0 ;; --restart) stop ;; esac
for need in "$ELECTRON" "$RT/node/bin/node" "$NEXT/node_modules/.package-lock.json"; do
  [ -e "$need" ] || { echo "The Explainer is not installed yet (missing: $need). Run this once: $NEXT/install.sh"; exit 1; }
done
built="$NEXT/build/app/server.js"
if [ ! -f "$built" ] || [ -n "$(find "$NEXT/app/src" "$NEXT/engine/src" "$NEXT/skills" -type f -newer "$built" -print -quit)" ]; then
  echo "Building the app (its code changed)..."
  bun "$NEXT/tools/build-app.ts" >"$RT/logs/build.log" 2>&1 || { echo "Building the app failed. The details are in $RT/logs/build.log"; exit 1; }
fi
if up; then "$ELECTRON" "$NEXT/app/main.cjs" >/dev/null 2>&1 & echo "The app is already open: its window is brought to the front."; exit 0; fi
nohup "$ELECTRON" ${EXPLAINER_ELECTRON_FLAGS:-} "$NEXT/app/main.cjs" >>"$RT/logs/electron.log" 2>&1 &
pid=$!
for _ in $(seq 120); do
  if up; then echo "The Explainer is open."; exit 0; fi
  kill -0 "$pid" 2>/dev/null || { echo "The Explainer closed as it started. The end of its log ($LOG):"; tail -12 "$LOG" 2>/dev/null || true; exit 1; }
  sleep 0.5
done
echo "The Explainer did not answer within a minute. Its log: $LOG"; exit 1
