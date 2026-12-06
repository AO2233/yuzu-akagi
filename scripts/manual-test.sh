#!/usr/bin/env bash
# Manual UI test: start the dev client (`cargo tauri dev`) and inject
# messages into its live buses from a menu: recorded games (4P / 3P, fast or
# at play speed), notifications, capture and bot states. No game client
# needed; every page reacts as in a real session.
#
# Usage: scripts/manual-test.sh [-r ROUTE] [-g GAMES_DIR]
#   -r ROUTE      page to open at start (default /game)
#   -g GAMES_DIR  recorded games, *.mjai.jsonl
#                 (default ${XDG_DATA_HOME:-~/.local/share}/yuzu/history/games)
#
# Runs the debug build: YUZU_INJECT (src/dev_inject.rs) is read only there.
# Client log: $LOG (printed at start). q quits and closes the client.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROUTE=/game
GAMES="${XDG_DATA_HOME:-$HOME/.local/share}/yuzu/history/games"
while getopts "r:g:h" o; do
  case "$o" in
    r) ROUTE="$OPTARG" ;;
    g) GAMES="$OPTARG" ;;
    *) sed -n '2,13p' "$0"; exit 0 ;;
  esac
done

RUN="${XDG_RUNTIME_DIR:-/tmp}/yuzu-manual-test"
mkdir -p "$RUN"
FIFO="$RUN/inject.fifo"
LOG="$RUN/client.log"
rm -f "$FIFO"
mkfifo "$FIFO"

# Newest recorded game per player count (start_kyoku carries 3 or 4 scores).
pick_game() {
  local n="$1" f
  for f in $(ls -t "$GAMES"/*.mjai.jsonl 2>/dev/null); do
    if [[ "$(jq -c 'select(.type=="start_kyoku") | .scores | map(select(. != 0)) | length' "$f" 2>/dev/null | head -1)" == "$n" ]]; then
      echo "$f"
      return
    fi
  done
}
GAME4="$(pick_game 4)"
GAME3="$(pick_game 3)"

echo "[manual-test] client log: $LOG"
echo "[manual-test] 4P game: ${GAME4:-none}"
echo "[manual-test] 3P game: ${GAME3:-none}"

cd "$ROOT"
VITE_START_ROUTE="$ROUTE" YUZU_INJECT="$FIFO" cargo tauri dev >"$LOG" 2>&1 &
CLIENT=$!
# Hold the FIFO open for writing: the client never sees EOF between messages.
exec 3<>"$FIFO"

cleanup() {
  exec 3>&-
  # cargo tauri dev → cargo run → akagi: stop the whole group.
  pkill -TERM -P "$CLIENT" 2>/dev/null || true
  kill "$CLIENT" 2>/dev/null || true
  for p in /proc/[0-9]*; do
    [[ "$(readlink "$p/exe" 2>/dev/null)" == "$ROOT/target/debug/akagi" ]] && kill "${p#/proc/}" 2>/dev/null
  done
  rm -f "$FIFO"
}
trap cleanup EXIT

send() { printf '%s\n' "$1" >&3; }
notify() { # level title [body] [sticky] [id]
  send "$(jq -cn --arg l "$1" --arg t "$2" --arg b "${3:-}" --argjson s "${4:-false}" --arg i "${5:-}" \
    '{notify: ({level: $l, title: $t, sticky: $s} + (if $b == "" then {} else {body: $b} end) + (if $i == "" then {} else {id: $i} end))}')"
}
replay() { # file ms
  [[ -n "$1" ]] || { echo "  no recorded game for that"; return; }
  send "$(jq -cn --arg p "$1" --argjson ms "$2" '{replay: {path: $p, ms: $ms}}')"
  echo "  replaying $(basename "$1") at ${2}ms/event"
}
capture() { send "{\"capture\": $1}"; }
bot() { send "{\"bot\": $1}"; }
BOT=akagi-native

notifications() {
  notify info "信息通知" "一条普通信息"
  notify success "成功通知" "操作完成"
  notify warn "警告通知" "这是一条警告，正文稍长一些，用来看换行和对齐是否正常。"
  notify error "错误通知" "连接失败：connection refused (os error 111)"
}
progress() {
  local i
  for i in 0 25 50 75 100; do
    notify info "进度 $i%" "同一个 id 的通知应原地更新，不叠加" true manual-progress
    sleep 0.8
  done
  notify success "进度完成" "" false manual-progress
}
captures() {
  capture '{"state":"starting","kind":"mitm","descriptor":"127.0.0.1:23411"}'; sleep 1.2
  capture '{"state":"running","kind":"mitm","descriptor":"127.0.0.1:23411"}'; sleep 1.2
  capture '{"state":"error","kind":"mitm","descriptor":"127.0.0.1:23411","error":"address already in use"}'; sleep 1.2
  capture '{"state":"stopped"}'; sleep 1.2
  capture '{"state":"running","kind":"chromium","descriptor":"chrome-for-testing"}'
}
bots() {
  bot "{\"state\":\"loading\",\"bot\":\"$BOT\",\"stage\":\"spawning\"}"; sleep 1.2
  bot "{\"state\":\"ready\",\"bot\":\"$BOT\",\"actor_id\":0}"; sleep 1.2
  bot "{\"state\":\"error\",\"bot\":\"$BOT\",\"error\":\"epsilon: process exited\"}"; sleep 1.2
  bot "{\"state\":\"stopped\",\"bot\":\"$BOT\"}"; sleep 1.2
  bot '{"state":"idle"}'
}
flood() {
  local i
  for i in $(seq 1 30); do notify info "通知 #$i" "压测通知列表"; done
  echo "  30 notifications sent"
}

menu() {
  cat <<'EOF'

  1  回放 4P 对局（快，60ms/事件）     5  抓包状态：启动→运行→错误→停止→运行
  2  回放 3P 对局（快，60ms/事件）     6  Bot 状态：加载→就绪→错误→停止→待命
  3  回放 4P 对局（实战速度，700ms）   7  通知：info / success / warn / error
  4  回放 3P 对局（实战速度，700ms）   8  同 id 进度通知（原地更新）
                                       9  通知轰炸 ×30
  a  全部状态和通知各来一遍           q  退出（关闭客户端）
EOF
}

echo "[manual-test] starting the client (first build can take a while)…"
menu
while true; do
  if ! kill -0 "$CLIENT" 2>/dev/null; then
    echo "[manual-test] client exited; see $LOG"
    exit 1
  fi
  read -rp "> " c || break
  case "$c" in
    1) replay "$GAME4" 60 ;;
    2) replay "$GAME3" 60 ;;
    3) replay "$GAME4" 700 ;;
    4) replay "$GAME3" 700 ;;
    5) captures ;;
    6) bots ;;
    7) notifications ;;
    8) progress ;;
    9) flood ;;
    a) captures; bots; notifications; progress ;;
    q) break ;;
    ''|'?') menu ;;
    *) echo "  ?"; menu ;;
  esac
done
