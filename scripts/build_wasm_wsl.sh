#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.cargo/bin:$HOME/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CRATE_DIR="$REPO_ROOT/crates/fea-kernel-rs"
OUT_THREADS="$REPO_ROOT/packages/solver-fea/src/wasm-pkg"
OUT_SEQ="$REPO_ROOT/packages/solver-fea/src/wasm-pkg-seq"

echo "==> [Phase 0] Checking Rust nightly & wasm-pack toolchain in WSL2..."
if ! command -v rustup >/dev/null 2>&1; then
  echo "ERROR: rustup not found. Install with:"
  echo "  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y"
  exit 1
fi

rustup toolchain install nightly --component rust-src --target wasm32-unknown-unknown
if ! command -v wasm-pack >/dev/null 2>&1; then
  echo "==> Installing wasm-pack..."
  cargo install wasm-pack --locked
fi

echo "==> [Phase 0] Running native Rust engineering verification suite..."
cd "$CRATE_DIR"
cargo +nightly test --release

echo "==> [Phase 0] Compiling multithreaded SIMD+Rayon WASM package -> $OUT_THREADS"
wasm-pack build --release --target web \
  --out-dir "$OUT_THREADS" \
  -- --features wasm-threads -Z build-std=panic_abort,std

if [[ "${BUILD_SEQ_FALLBACK:-0}" == "1" ]]; then
  echo "==> [Phase 0] Compiling single-threaded WASM fallback -> $OUT_SEQ"
  wasm-pack build --release --target web \
    --out-dir "$OUT_SEQ" \
    -- --features wasm
fi

WASM_FILE="$OUT_THREADS/fea_kernel_rs_bg.wasm"
if [[ ! -f "$WASM_FILE" ]]; then
  echo "ERROR: Expected WASM artifact missing at $WASM_FILE"
  exit 1
fi

SIZE_KB=$(du -k "$WASM_FILE" | cut -f1)
echo "==> [Phase 0] Rust WASM build PASSED ($WASM_FILE: ${SIZE_KB} KB)."
