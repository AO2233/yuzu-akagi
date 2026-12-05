#!/usr/bin/env bash
# Prepare runtime/epsilon/ for the built-in bot's Epsilon-Prism model:
#
#   runtime/epsilon/
#     epsilon-bridge.jar            Java sidecar (built from ../epsilon)
#     rank-head-{4,3}p.bin          final-rank heads (../epsilon/epsilon-research/heads)
#     g-head-{4,3}p.bin             between-hand table -> final ranks (same place)
#     epsilon-prism-v760/           4p weights   (KoutaChan/Epsilon release)
#     epsilon-prism-3p-u3-v413/     3p weights   (KoutaChan/Epsilon pre-release)
#     libtorch/lib/                 CPU libtorch 2.11.0, runtime .so only
#     libtorch-cu130/lib/           (--gpu) CUDA 13 libtorch 2.11.0 runtime .so,
#                                   libdjl_torch.so rebuilt with the CUDA kernels,
#                                   and libcudart.so.13
#
# Usage: scripts/fetch-epsilon.sh [--gpu] [EPSILON_SRC]
#   EPSILON_SRC defaults to ../epsilon (the yuzu layout), then ../../Epsilon.
#
# Needs: JDK 21+, gh logged in with the read:packages scope (the Epsilon build
# pulls KoutaChan's DJL fork from GitHub Packages), curl, unzip.
# --gpu also needs: a CUDA 13.x toolkit (nvcc; CUDA_HOME or /usr/local/cuda-13*),
# cmake, a C++17 compiler and git. Override the GPU architectures with
# TORCH_CUDA_ARCH_LIST (default 12.0 = RTX 50 series; e.g. "8.9;12.0").
# Linux x86_64 only.
set -euo pipefail

GPU=0
if [[ "${1:-}" == "--gpu" ]]; then
  GPU=1
  shift
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${1:-}"
if [[ -z "$SRC" ]]; then
  for c in "$ROOT/../epsilon" "$ROOT/../Epsilon"; do
    [[ -f "$c/epsilon-bridge/pom.xml" ]] && SRC="$c" && break
  done
fi
[[ -n "$SRC" && -f "$SRC/epsilon-bridge/pom.xml" ]] || { echo "Epsilon source with epsilon-bridge not found" >&2; exit 1; }
OUT="$ROOT/runtime/epsilon"
TORCH_VERSION=2.11.0
# The djl-rocm commit whose native sources carry the CUDA packed relation
# attention kernel (2026-12-03). The JNI must stay ABI-compatible with the DJL
# fork the Epsilon build pulls in; bump both together.
DJL_COMMIT=7a02afc
mkdir -p "$OUT"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "==> building epsilon-bridge from $SRC"
(
  cd "$SRC"
  chmod +x mvnw
  GITHUB_ACTOR="$(gh api user --jq .login)" GITHUB_TOKEN="$(gh auth token)" \
    ./mvnw -B -q -s .mvn/github-settings.xml -DskipTests \
    -pl epsilon-bridge -am package
)
cp "$SRC/epsilon-bridge/target/epsilon-bridge-1.0-SNAPSHOT-all.jar" "$OUT/epsilon-bridge.jar"
# Final-rank heads (P(1st)..P(last) per option) and G (the settled table at a
# hora / ryukyoku); the bridge reads them beside the weights.
for h in "$SRC"/epsilon-research/heads/rank-head-*p.bin "$SRC"/epsilon-research/heads/g-head-*p.bin; do
  [[ -f "$h" ]] && cp "$h" "$OUT/"
done

echo "==> fetching weights"
gh release download epsilon-prism-v760 -R KoutaChan/Epsilon \
  -p 'epsilon-prism-v760.zip' -p SHA256SUMS.txt -D "$TMP/4p"
(cd "$TMP/4p" && sha256sum -c SHA256SUMS.txt --ignore-missing)
gh release download epsilon-prism-3p-u3-v413 -R KoutaChan/Epsilon \
  -p 'epsilon-prism-3p-u3-v413.zip' -p SHA256SUMS.txt -D "$TMP/3p"
(cd "$TMP/3p" && sha256sum -c SHA256SUMS.txt --ignore-missing)
unzip -o -q "$TMP/4p/epsilon-prism-v760.zip" -d "$OUT"
unzip -o -q "$TMP/3p/epsilon-prism-3p-u3-v413.zip" -d "$OUT"

# Copy only what inference loads. DJL loads every library in the directory
# (subdirectories included), and libtorch_python / libnnapi_backend need a
# Python interpreter to link; the test libraries and cufile_rdma are dead
# weight with unresolved symbols.
copy_runtime_libs() {
  local from=$1 to=$2 f
  mkdir -p "$to"
  for f in "$from"/*.so*; do
    case "$(basename "$f")" in
      libtorch_python.so|libnnapi_backend.so|*test*.so|libaoti_custom_ops.so|libbackend_with_compiler.so|libcufile_rdma*) ;;
      *) cp -a "$f" "$to/" ;;
    esac
  done
}

if [[ ! -f "$OUT/libtorch/lib/libtorch_cpu.so" ]]; then
  echo "==> fetching libtorch $TORCH_VERSION (cpu)"
  curl -fL --retry 3 -o "$TMP/libtorch.zip" \
    "https://download.pytorch.org/libtorch/cpu/libtorch-shared-with-deps-${TORCH_VERSION}%2Bcpu.zip"
  unzip -q "$TMP/libtorch.zip" 'libtorch/lib/*.so*' -d "$TMP/cpu"
  copy_runtime_libs "$TMP/cpu/libtorch/lib" "$OUT/libtorch/lib"
fi

if [[ $GPU == 1 ]]; then
  CUDA_HOME="${CUDA_HOME:-$(ls -d /usr/local/cuda-13* 2>/dev/null | sort -V | tail -1)}"
  [[ -x "$CUDA_HOME/bin/nvcc" ]] || { echo "CUDA 13.x toolkit not found; set CUDA_HOME" >&2; exit 1; }
  echo "==> building libdjl_torch (cu130) with $CUDA_HOME/bin/nvcc"
  DJL="$TMP/djl-rocm"
  git clone -q --filter=blob:none --sparse https://github.com/KoutaChan/djl-rocm.git "$DJL"
  git -C "$DJL" checkout -q "$DJL_COMMIT"
  git -C "$DJL" sparse-checkout set engines/pytorch/pytorch-native \
    engines/pytorch/pytorch-engine/src/main/java api/src/main/native
  NATIVE="$DJL/engines/pytorch/pytorch-native"
  curl -fL --retry 3 -o "$TMP/libtorch-cu130.zip" \
    "https://download-r2.pytorch.org/libtorch/cu130/libtorch-shared-with-deps-${TORCH_VERSION}%2Bcu130.zip"
  (cd "$NATIVE" && unzip -q "$TMP/libtorch-cu130.zip")
  # nvcc 13.x cannot parse one dependent type in torch 2.11's List_inl.h when
  # compiling the .cu kernels. It is just the vector iterator's difference
  # type; spell it std::ptrdiff_t in the build copy (runtime libs untouched).
  sed -i 's/static_cast<typename decltype(impl_->list)::difference_type>(pos)/static_cast<std::ptrdiff_t>(pos)/' \
    "$NATIVE/libtorch/include/ATen/core/List_inl.h"
  (
    cd "$NATIVE"
    export CUDA_HOME CUDACXX="$CUDA_HOME/bin/nvcc" PATH="$CUDA_HOME/bin:$PATH"
    export TORCH_CUDA_ARCH_LIST="${TORCH_CUDA_ARCH_LIST:-12.0}"
    ./build.sh "$TORCH_VERSION" cu130 "" amd64
  )
  rm -rf "$OUT/libtorch-cu130"
  copy_runtime_libs "$NATIVE/libtorch/lib" "$OUT/libtorch-cu130/lib"
  cp "$NATIVE/build/libdjl_torch.so" "$OUT/libtorch-cu130/lib/"
  # The JNI links the toolkit's libcudart.so.13; ship it (redistributable) so
  # the target only needs the NVIDIA driver.
  cp -L "$CUDA_HOME/targets/x86_64-linux/lib/libcudart.so.13" "$OUT/libtorch-cu130/lib/"
fi

echo "==> done: $OUT"
du -sh "$OUT"/* | sort -h
