#!/bin/bash
set -euo pipefail

REPO="urzum/openbot"
BASE="https://github.com/$REPO/releases/download/urzum-mac-latest"
STATE="$HOME/Library/Application Support/urzum-openbot-update"
APP="/Applications/OpenBot.app"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$STATE"

remote="$(curl -fsSL "$BASE/urzum-mac-version.txt" | tr -d '[:space:]')"
local_version="$(cat "$STATE/version" 2>/dev/null || true)"
if [ -z "$remote" ] || [ "$remote" = "$local_version" ]; then
  exit 0
fi

curl -fsSL -o "$WORK/app.zip" "$BASE/OpenBot-urzum-mac.zip"
ditto -x -k "$WORK/app.zip" "$WORK/out"
new_app="$(find "$WORK/out" -maxdepth 2 -name '*.app' | head -n 1)"
[ -n "$new_app" ]

if pgrep -x OpenBot >/dev/null; then
  osascript -e 'tell application "OpenBot" to quit'
  for _ in $(seq 1 60); do
    pgrep -x OpenBot >/dev/null || break
    sleep 1
  done
  if pgrep -x OpenBot >/dev/null; then
    exit 0
  fi
fi

rm -rf "$APP.old"
[ -d "$APP" ] && mv "$APP" "$APP.old"
ditto "$new_app" "$APP"
rm -rf "$APP.old"
echo "$remote" > "$STATE/version"
open "$APP"
