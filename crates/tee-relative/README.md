# Optional static tee comparison

This isolated sequential module uses the existing relative-rotation MITC4 element and stress recovery from fea-kernel-rs. The default solver and its WASM files stay independent. The TypeScript adapter supplies the complete mapped pressure field and nodal loads in SI. Transfer both forces and moments in the local tee frame before transforming to the assembly frame. The cut moments include the arm from the end centre to the cap. End actions are equal and opposite to the corresponding support reactions after changing moment origin.

Build from the repository root with a Rust toolchain supporting wasm32-unknown-unknown. The checked binary used rustc 1.103.0-nightly (86e1353db). No wasm-bindgen step is needed.

```sh
export CARGO_TARGET_DIR="$PWD/target/tee-relative"
cargo +nightly build --locked --manifest-path crates/tee-relative/Cargo.toml --target wasm32-unknown-unknown --release
cp "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/tee_relative.wasm" packages/solver-fea/src/
npm test -- apps/studio-web/tests/reactionHistory.test.ts
```

Binary SHA-256 is 74c911579b245ce4af8e67cc90b8390cf70195be00218bf658a39751b6da7ea3. The adapter is loaded on demand in the solver worker. Input and output use contiguous float64 buffers. Input contains coordinates, six restraint flags per node, six loads per node, then four node indices and thickness per element. Output contains six displacement components, six residual components, nodal von Mises stress and 24 internal wrench components per element. Copy recovered fields before another call.

The relative formulation improves global equilibrium in the studied tee. Its local stresses are mesh and recovery sensitive. Keep independent comparisons, particularly at the intersection.
