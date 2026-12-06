#!/usr/bin/env bash
# Proves this clone can be installed and used on this Mac or Linux machine, and writes a report to send to the app's
# owner when something fails (SETUP.md). It changes nothing outside the repository's own .rt/ folder.
#   ./next/tools/rehearse-install.sh
# Steps: this machine and this clone -> the install -> the app opened -> the app proved (pages, reading, a render, the
# voice) -> the report: .rt/logs/rehearsal.txt
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
LOGS="$REPO/.rt/logs"
mkdir -p "$LOGS"
REPORT="$LOGS/rehearsal.txt"
FAILED=""
say() { echo "$1" | tee -a "$REPORT"; }
step() { # step "<name>" <command...>: its last 40 lines go into the report
  local name="$1"; shift
  say ""; say "== $name"
  local started=$SECONDS out code
  out="$("$@" 2>&1)"; code=$?
  echo "$out" | tail -n 40 | tee -a "$REPORT"
  if [ $code -eq 0 ]; then say "-- ok ($((SECONDS - started)) s)"; else say "-- FAILED ($((SECONDS - started)) s)"; FAILED="$FAILED; $name"; fi
  return $code
}
machine() {
  uname -a
  if command -v free >/dev/null; then free -g | sed -n 2p; else echo "memory: $(( $(sysctl -n hw.memsize) / 1073741824 )) GB"; fi
  df -h "$REPO" | tail -n 1
  echo "Folder: $REPO"
}
clone() {
  git -C "$REPO" log -1 --format="%h %ad %s" --date=short
  echo "Changed files here: $(git -C "$REPO" status --short | wc -l)"
  git -C "$REPO" remote -v | head -n 2
}
opened() {
  bash "$REPO/next/start.sh" || return 1
  curl -fsS -m 20 -o /dev/null http://127.0.0.1:20130/api/chapters || { echo "the app does not answer"; return 1; }
}
pages() {
  for page in app.js styles.css katex/katex.min.css; do echo "page file $page -> $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:20130/$page")"; done
  echo "chapters listed: $(curl -s http://127.0.0.1:20130/api/chapters | grep -o '"id"' | wc -l)"
}
logtail() { if [ -f "$LOGS/explainer.log" ]; then tail -n 30 "$LOGS/explainer.log"; else echo "no log yet"; fi; }

echo "Explainer: install rehearsal, $(date '+%Y-%m-%d %H:%M')" > "$REPORT"
step "This machine" machine
step "This clone" clone
if step "Install (next/install.sh; quick when already done)" bash "$REPO/next/install.sh"; then
  if step "Open the app (next/start.sh)" opened; then
    step "Prove it (next/tools/check-app.mjs: pages, reading, a render, the voice)" "$REPO/.rt/node/bin/node" "$REPO/next/tools/check-app.mjs"
    step "The pages' files are served" pages
  fi
fi
step "The app's log, its last lines" logtail

say ""
if [ -n "$FAILED" ]; then
  say "RESULT: failed:$FAILED"
  say "Send this file to the app's owner: $REPORT"
  exit 1
fi
say "RESULT: everything passed. The app is open: make a chapter (SETUP.md, step 6)."
say "If a deck or document still does not show on the Files page: open http://127.0.0.1:20130 in a browser, open its"
say "developer console, copy the red lines, and send them with this file: $REPORT"
