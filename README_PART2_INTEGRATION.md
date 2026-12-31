# Part 2: TypeScript Monorepo Packages & Studio-Web Integration (v0.2.0)

Overlay this archive on top of your Sprint 1 monorepo alongside `Part1_Rust_FEA_Kernel_v0.2.0.zip`.

## Quick Integration Steps
1. **Unzip both archives** into the root of your monorepo (`Part1_Rust_FEA_Kernel_v0.2.0.zip` creates `crates/fea-kernel-rs/`; this archive populates `packages/*`, `apps/studio-web/*`, and `scripts/check_dist_gates.mjs`).
2. **Export `simulationPort` in `packages/core-contracts/src/index.ts`**:
   ```ts
   export * from "./simulationPort";
   ```
3. **Update `apps/studio-web/index.html`**:
   - Point script entry to Layer 6: `<script type="module" src="/src/app/main.tsx"></script>`
   - Link the PWA manifest: `<link rel="manifest" href="./manifest.webmanifest" />`
4. **Update root `package.json` workspaces & `tsconfig.base.json` paths** to include:
   - `@g3d/viewport-gpu`, `@g3d/kernel-occt`, `@g3d/mesher-gmsh`, `@g3d/solver-fea`, `@g3d/exporter-fea`
5. **Compile the Rust FEA kernel** into `packages/solver-fea/src/wasm-pkg`:
   ```bash
   cd crates/fea-kernel-rs
   cargo test --release
   wasm-pack build --release --target web \
     --out-dir ../../packages/solver-fea/src/wasm-pkg \
     -- --features wasm-threads -Z build-std=panic_abort,std
   ```
6. **Install, test, and verify static dist gates**:
   ```bash
   npm install
   npm test
   npm run build && node scripts/check_dist_gates.mjs
   ```
