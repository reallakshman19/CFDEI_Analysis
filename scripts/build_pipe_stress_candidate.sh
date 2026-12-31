#!/usr/bin/env bash
# Build the isolated sequential candidate; leave the existing general FEA WASM untouched.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
toolchain="${RUST_TOOLCHAIN:-1.101.0}"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$root/crates/fea-kernel-rs/target/pipe-stress}"
rustup target add wasm32-unknown-unknown --toolchain "$toolchain"
required="$(awk '/name = "wasm-bindgen"/ {getline;gsub(/"/,"",$3);print $3;exit}' "$root/crates/fea-kernel-rs/Cargo.lock")"
test "$(wasm-bindgen --version)" = "wasm-bindgen $required"
(
  cd "$root/crates/fea-kernel-rs"
  RUSTFLAGS="-C target-feature=+simd128" cargo +"$toolchain" build --locked --release --target wasm32-unknown-unknown --features wasm
)
wasm-bindgen --target web --out-dir "$root/packages/solver-fea/src/wasm-pkg-seq" "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/fea_kernel_rs.wasm"
sha256sum "$root/packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm"
