import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(".");
const errors = [];
const warnings = [];

const requiredPaths = [
  "crates/fea-kernel-rs/Cargo.toml",
  "packages/core-contracts/src/index.ts",
  "packages/core-contracts/src/simulationPort.ts",
  "packages/core-contracts/src/pipingContracts.ts",
  "packages/viewport-gpu/src/viewportEngine.ts",
  "packages/viewport-gpu/src/pipingOverlayLayer.ts",
  "packages/kernel-occt/src/occtKernelClient.ts",
  "packages/mesher-gmsh/src/gmshMesherClient.ts",
  "packages/solver-fea/src/feaSolverClient.ts",
  "packages/exporter-fea/src/feaDeckExporters.ts",
  "packages/ei-aviff/src/index.ts",
  "apps/studio-web/src/App.tsx",
  "apps/studio-web/src/app/StudioRoot.tsx",
  "apps/studio-web/public/_headers",
  "apps/studio-web/public/manifest.webmanifest",
  "apps/studio-web/public/sw.js",
];

for (const rel of requiredPaths) {
  if (!existsSync(join(root, rel))) errors.push(`Missing required file: ${rel}`);
}

const ccIdx = join(root, "packages/core-contracts/src/index.ts");
if (existsSync(ccIdx)) {
  const txt = readFileSync(ccIdx, "utf-8");
  if (!txt.includes("simulationPort")) errors.push("packages/core-contracts/src/index.ts must export './simulationPort'.");
  if (!txt.includes("pipingContracts")) errors.push("packages/core-contracts/src/index.ts must export './pipingContracts'.");
}

const htmlPath = join(root, "apps/studio-web/index.html");
if (existsSync(htmlPath)) {
  const html = readFileSync(htmlPath, "utf-8");
  if (!html.includes("/src/app/main.tsx")) warnings.push("apps/studio-web/index.html should load '/src/app/main.tsx' (Layer 6 Composition Root).");
  if (!html.includes("manifest.webmanifest")) warnings.push("apps/studio-web/index.html should link './manifest.webmanifest' for offline PWA.");
}

const wasmJs = join(root, "packages/solver-fea/src/wasm-pkg/fea_kernel_rs.js");
if (!existsSync(wasmJs)) {
  warnings.push("Compiled Rust WASM package not found at packages/solver-fea/src/wasm-pkg/fea_kernel_rs.js — run scripts/build_wasm_wsl.sh first.");
}

for (const w of warnings) console.warn(`WARN: ${w}`);
if (errors.length > 0) {
  console.error("Phase 0 Pre-Flight Audit FAILED:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`Phase 0 Pre-Flight Audit PASSED (${requiredPaths.length} core paths verified).`);
