#!/usr/bin/env bash
# jangAI launcher for the portable Linux build (copied next to `akagi` by
# scripts/package-zip.sh). Checks what the Epsilon-Prism engine needs, picks
# the inference device, then starts Akagi.
#
# Usage: ./start.sh [--cpu | --gpu] [-c config.toml]
#   --cpu / --gpu   force the Epsilon device (default: auto — GPU when an NVIDIA
#                   driver and runtime/epsilon/libtorch-cu130 are present)
#   anything else   passed to akagi (e.g. -c ./my-config.toml)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$HERE"

warn() { printf '\033[33m[jangAI] %s\033[0m\n' "$*" >&2; }
info() { printf '[jangAI] %s\n' "$*" >&2; }

ARGS=()
for a in "$@"; do
  case "$a" in
    --cpu) export AKAGI_EPSILON_DEVICE=cpu ;;
    --gpu) export AKAGI_EPSILON_DEVICE=gpu ;;
    *) ARGS+=("$a") ;;
  esac
done
export AKAGI_EPSILON_DEVICE="${AKAGI_EPSILON_DEVICE:-auto}"

[[ -x ./akagi ]] || { warn "./akagi not found — run this from the unpacked release folder"; exit 1; }

# glibc: the binary is built on Debian 13 and needs glibc 2.39+.
glibc=$(ldd --version 2>/dev/null | head -1 | grep -oE '[0-9]+\.[0-9]+$' || true)
if [[ -n "$glibc" ]] && [[ "$(printf '%s\n2.39\n' "$glibc" | sort -V | head -1)" != "2.39" ]]; then
  warn "glibc $glibc is older than 2.39; Akagi may fail to start on this system."
fi

# Java 21+ for the Epsilon sidecar: bundled JRE, AKAGI_EPSILON_JAVA, or PATH.
EPS="$HERE/runtime/epsilon"
java_bin=""
if [[ -n "${AKAGI_EPSILON_JAVA:-}" ]]; then
  java_bin="$AKAGI_EPSILON_JAVA"
elif [[ -x "$EPS/jre/bin/java" ]]; then
  java_bin="$EPS/jre/bin/java"
elif command -v java >/dev/null 2>&1; then
  java_bin="$(command -v java)"
fi
if [[ ! -f "$EPS/epsilon-bridge.jar" ]]; then
  warn "runtime/epsilon is missing: the built-in bot will use the default model."
elif [[ -z "$java_bin" ]]; then
  warn "Java 21+ not found: the built-in bot will use the default model."
  warn "Install a JRE (e.g. 'sudo apt install openjdk-25-jre-headless') or unpack one into runtime/epsilon/jre."
else
  major=$("$java_bin" -version 2>&1 | grep -oE 'version "[0-9]+' | grep -oE '[0-9]+$' || echo 0)
  if (( major < 21 )); then
    warn "Java $major at $java_bin is too old (need 21+): the built-in bot will use the default model."
  else
    info "Java $major: $java_bin"
  fi
  export AKAGI_EPSILON_JAVA="$java_bin"
fi

# Device report.
case "$AKAGI_EPSILON_DEVICE" in
  gpu|auto)
    if [[ -f "$EPS/libtorch-cu130/lib/libdjl_torch.so" ]] && { [[ -e /proc/driver/nvidia/version ]] || nvidia-smi -L >/dev/null 2>&1; }; then
      gpu=$(grep -h '^Model:' /proc/driver/nvidia/gpus/*/information 2>/dev/null | head -1 | sed 's/^Model:[[:space:]]*//')
      [[ -z "$gpu" ]] && gpu=$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -1)
      info "Epsilon device: GPU${gpu:+ ($gpu)}"
    elif [[ "$AKAGI_EPSILON_DEVICE" == gpu ]]; then
      warn "GPU requested but the NVIDIA driver or runtime/epsilon/libtorch-cu130 is missing; Epsilon will fall back to the CPU."
    else
      info "Epsilon device: CPU"
    fi
    ;;
  *) info "Epsilon device: CPU (forced)" ;;
esac

exec ./akagi ${ARGS[@]+"${ARGS[@]}"}
