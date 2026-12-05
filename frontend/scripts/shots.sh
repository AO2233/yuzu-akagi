#!/usr/bin/env bash
# Screenshot the UI pages (mock data) with headless Chrome, for design review.
#   scripts/shots.sh [OUT_DIR] [BASE_URL] [WIDTHxHEIGHT]
# Needs the Vite dev server (npm run dev, or `cargo tauri dev`) running.
# Uses a throwaway Chrome profile; nothing touches your browser or desktop.
set -euo pipefail
OUT="${1:-/tmp/yuzu-shots}"
BASE="${2:-http://localhost:1420}"
SIZE="${3:-1600,1000}"
LANG_CODE="${YUZU_LANG:-zh-CN}"   # YUZU_THEME=dark for the dark theme
CHROME="$(command -v google-chrome || command -v chromium || command -v chromium-browser)"
if ! curl -fsS -o /dev/null "$BASE/"; then
  echo "dev server not reachable at $BASE — start it with: npm run dev" >&2
  exit 1
fi
mkdir -p "$OUT"
PROFILE="$(mktemp -d)"
trap 'rm -rf "$PROFILE"' EXIT

PAGES=(
  "overview|/"
  "history|/history"
  "logs|/logs"
  "settings-general|/settings?tab=general"
  "settings-game|/settings?tab=game"
  "settings-autoplay|/settings?tab=autoplay"
  "settings-advanced|/settings?tab=advanced"
  "settings-about|/settings?tab=about"
  "setup|/setup?rerun=1"
)
[[ -n "${YUZU_PAGES:-}" ]] && read -ra PAGES <<<"$YUZU_PAGES"

for entry in "${PAGES[@]}"; do
  name="${entry%%|*}"; route="${entry#*|}"
  # ?lang= is read by the mock bootstrap; the hash carries the route.
  url="$BASE/?mock=battle&lang=$LANG_CODE&theme=${YUZU_THEME:-light}#$route"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --no-first-run \
    --user-data-dir="$PROFILE" --window-size="$SIZE" --virtual-time-budget=4000 \
    --screenshot="$OUT/$name.png" "$url" >/dev/null 2>&1 \
    || { echo "failed: $name" >&2; continue; }
  echo "$OUT/$name.png"
done
