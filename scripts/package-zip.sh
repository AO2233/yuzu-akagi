#!/usr/bin/env bash
#
# Package a portable zip for the given target triple.
#
# Layout:
#   dist/akagi-<version>-<os>-<arch>.zip
#     akagi-<version>-<os>-<arch>/
#       akagi[.exe]
#       runtime/python/<triple>/...
#       runtime/uv/<triple>/...
#       LICENSE.txt
#       NOTICE
#       README.txt
#
# Usage:
#   scripts/package-zip.sh <target-triple>
#   PKG_NAME=yuzu PKG_VERSION=0.1.0 scripts/package-zip.sh <target-triple>
#     (name / version of the zip and its folder; default akagi-<Cargo version>)
#   PKG_GPU=1 scripts/package-zip.sh <target-triple>
#     (also ship the CUDA libtorch, trimmed; ~1.7 GB more. Off by default:
#     Epsilon-Prism decides in ~4 ms on CPU vs ~3 ms on GPU, with the same
#     values, so the CPU build is the one to ship)
#
# Prerequisites:
#   1. Binary built into target/<triple>/release/akagi[.exe]
#      (e.g. via `cargo tauri build --no-bundle --target <triple>`)
#   2. Runtime fetched into runtime/{python,uv}/<triple>/
#      (e.g. via `scripts/fetch-runtime.sh <triple>`)
#
# Reads the package version from the first `version = "..."` line in
# Cargo.toml — that's the [package] version because [package] is the
# first table.

set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "usage: $0 <target-triple>" >&2
  exit 2
fi

TARGET="$1"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(grep -m1 '^version = ' "$ROOT/Cargo.toml" | cut -d'"' -f2)"

case "$TARGET" in
  x86_64-unknown-linux-gnu) OS=linux;   ARCH=x64;   EXE=akagi ;;
  aarch64-apple-darwin)     OS=macos;   ARCH=arm64; EXE=akagi ;;
  x86_64-pc-windows-msvc)   OS=windows; ARCH=x64;   EXE=akagi.exe ;;
  *)
    echo "unknown target triple: $TARGET" >&2
    exit 2
    ;;
esac

PKG="${PKG_NAME:-akagi}-${PKG_VERSION:-$VERSION}-${OS}-${ARCH}"
STAGE_ROOT="$ROOT/dist/staging"
STAGE="$STAGE_ROOT/$PKG"
ARCHIVE="$ROOT/dist/${PKG}.zip"

BIN_SRC="$ROOT/target/$TARGET/release/$EXE"
PY_SRC="$ROOT/runtime/python/$TARGET"
UV_SRC="$ROOT/runtime/uv/$TARGET"

if [[ ! -f "$BIN_SRC" ]]; then
  echo "binary not found at $BIN_SRC — run cargo build / tauri build first" >&2
  exit 1
fi
if [[ ! -d "$PY_SRC" ]] || [[ ! -d "$UV_SRC" ]]; then
  echo "runtime tree missing — run scripts/fetch-runtime.sh $TARGET first" >&2
  exit 1
fi

rm -rf "$STAGE"
mkdir -p "$STAGE/runtime/python" "$STAGE/runtime/uv"

cp "$BIN_SRC" "$STAGE/$EXE"
if [[ "$OS" != "windows" ]]; then
  chmod +x "$STAGE/$EXE"
fi

# -RP preserves symlinks (python-build-standalone uses internal symlinks
# like bin/python3.12 -> bin/python on linux/mac; without -P they get
# duplicated and the zip nearly doubles).
cp -RP "$PY_SRC" "$STAGE/runtime/python/$TARGET"
cp -RP "$UV_SRC" "$STAGE/runtime/uv/$TARGET"

# Epsilon-Prism runtime for the built-in bot's new model (bridge jar, weights,
# trimmed libtorch). Optional: without it the built-in bot plays the embedded
# model. Prepared by scripts/fetch-epsilon.sh.
EPS_SRC="$ROOT/runtime/epsilon"
if [[ -f "$EPS_SRC/epsilon-bridge.jar" ]]; then
  mkdir -p "$STAGE/runtime/epsilon"
  for f in "$EPS_SRC"/*; do
    [[ "$(basename "$f")" == libtorch-cu130 ]] && continue
    cp -RP "$f" "$STAGE/runtime/epsilon/"
  done
  # Epsilon is GPL-3.0: ship its license text with it (see NOTICE).
  EPS_LICENSE="${EPS_LICENSE:-$ROOT/../epsilon/LICENSE}"
  if [[ -f "$EPS_LICENSE" ]]; then
    cp "$EPS_LICENSE" "$STAGE/runtime/epsilon/LICENSE"
  else
    echo "warning: Epsilon license not found at $EPS_LICENSE" >&2
  fi
  if [[ "${PKG_GPU:-0}" == 1 && -d "$EPS_SRC/libtorch-cu130" ]]; then
    # Libraries libtorch only dlopens for features inference never uses
    # (2:4 sparsity, NVSHMEM / RDMA / GPUDirect storage, the profiler, NVRTC
    # JIT fusion, CUDA linalg, cuDNN engines). Checked on an RTX 5080: the
    # same values for 119 decisions with and without them.
    cp -RP "$EPS_SRC/libtorch-cu130" "$STAGE/runtime/epsilon/"
    (cd "$STAGE/runtime/epsilon/libtorch-cu130/lib" && rm -f \
      libcusparseLt-*.so* libnvshmem_host-*.so* libcufile-*.so* libibverbs-*.so* \
      libmlx5-*.so* librdmacm-*.so* libnl-*.so* libnvperf_host-*.so libnvrtc-*.so* \
      libnvrtc-builtins.so libcaffe2_nvrtc.so libtorch_cuda_linalg.so libcudnn_adv.so.9 \
      libcudnn_cnn.so.9 libcudnn_engines_precompiled.so.9 \
      libcudnn_engines_runtime_compiled.so.9 libcudnn_heuristic.so.9 libcudnn_ops.so.9 \
      libcudnn_graph.so.9)
  fi
else
  echo "note: runtime/epsilon missing — packaging without Epsilon-Prism" >&2
fi

# Debug info is most of the binary and of python-build-standalone's libpython
# (208 MB -> 29 MB); nothing at runtime reads it. Its bin/python3.12 is left
# alone: stripping that executable breaks its symbol versioning.
if [[ "$OS" == "linux" ]] && command -v strip >/dev/null; then
  strip --strip-unneeded "$STAGE/$EXE"
  find "$STAGE/runtime/python/$TARGET" -type f \( -name '*.so' -o -name '*.so.*' \) \
    -exec strip --strip-unneeded {} +
fi

# yuzu launcher: checks Java / glibc / GPU, picks the Epsilon device.
if [[ "$OS" == "linux" ]]; then
  install -m 755 "$ROOT/scripts/start.sh" "$STAGE/start.sh"
fi

cp "$ROOT/LICENSE.txt" "$STAGE/LICENSE.txt"
cp "$ROOT/NOTICE"      "$STAGE/NOTICE"

cat > "$STAGE/README.txt" <<EOF
Yuzu $VERSION — portable build ($OS-$ARCH)

Quick start
-----------
1. Move this folder anywhere you have write permission (e.g. ~/Apps/, Desktop, etc.).
2. Run the binary:
     Linux/macOS:  ./akagi
     Windows:      akagi.exe
3. On first launch, Yuzu creates these directories alongside the binary:
     config.toml   logs/   history/   ca/   mjai_bot/

Platform notes
--------------
EOF

case "$OS" in
  windows)
    cat >> "$STAGE/README.txt" <<'EOF'
- WebView2 runtime is required. Windows 10 1803+ and Windows 11 ship it
  by default; older systems can install it from
  https://developer.microsoft.com/microsoft-edge/webview2/
- The binary is unsigned, so SmartScreen will warn on first launch.
  Click "More info" then "Run anyway".
EOF
    ;;
  macos)
    cat >> "$STAGE/README.txt" <<EOF
- The binary is unsigned. macOS Gatekeeper will block the first launch.
  Either run once with the quarantine bit removed:
    xattr -cr "\$(pwd)/$PKG"
  or right-click the binary and choose "Open" the first time.
- Apple Silicon only — no Intel build.
EOF
    ;;
  linux)
    cat >> "$STAGE/README.txt" <<'EOF'
- Start with ./start.sh (checks Java / glibc / GPU, then runs ./akagi).
  It keeps settings, the browser profile (logins), history and logs in
  ~/.local/share/yuzu (or $YUZU_DATA_DIR), so a new release finds them.
    ./start.sh --cpu | --gpu      force the Epsilon-Prism device
    ./start.sh -c my-config.toml  pass a config file through
- Requires glibc 2.39 or newer (built on Debian 13).
- Epsilon-Prism (the built-in bot's new model) needs Java 21+:
    Debian/Ubuntu:  apt install openjdk-25-jre-headless
  (or unpack a JRE into runtime/epsilon/jre). Without it the built-in bot
  plays the default model.
- GPU inference: an NVIDIA driver supporting CUDA 13 (R580 or newer).
  Without one, Epsilon-Prism runs on the CPU.
- Requires WebKit2GTK 4.1:
    Debian/Ubuntu:  apt install libwebkit2gtk-4.1-0
    Fedora:         dnf install webkit2gtk4.1
    Arch:           pacman -S webkit2gtk-4.1
EOF
    ;;
esac

cat >> "$STAGE/README.txt" <<'EOF'

Source: https://github.com/AO2233/yuzu-akagi
Based on Akagi v3 (https://github.com/shinkuan/AkagiV3), Apache-2.0; see NOTICE.
EOF

# Pick a zip tool. windows-latest GHA runners ship 7z but not zip;
# linux/macos runners (and most user shells) ship the `zip` command.
mkdir -p "$ROOT/dist"
rm -f "$ARCHIVE"

if [[ "$OS" == "windows" ]]; then
  # 7z preserves the directory tree and is faster than PowerShell's
  # Compress-Archive on this many small files.
  (cd "$STAGE_ROOT" && 7z a -tzip -mx=5 "$ARCHIVE" "$PKG/" >/dev/null)
else
  # -y preserves the symlinks inside the python-build-standalone tree.
  (cd "$STAGE_ROOT" && zip -r -y -9 "$ARCHIVE" "$PKG/" >/dev/null)
fi

echo "wrote $ARCHIVE"
