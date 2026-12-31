# Draft PR Review Prompt — CFDEI Analysis Workbench & EI AVIFF Monorepo

Use the prompt below when reviewing this Draft PR (either with an AI code-review agent or during engineering design review):

---

```markdown
Review this Draft PR for `reallakshman19/CFDEI_Analysis` (`D:\CodeH\CFD EI`), covering the integrated CAD/CAE + Energy Institute AVIFF Piping (`Piping (EI)`) + Empirical Screening (`Empirical`) + UXML/EIT/PCF/OpenFOAM workbench.

Focus your review on correctness, architectural discipline, numerical parity, known limitations, and readiness for production/CI.

## 1. Changes Included in This PR

1. **Layer 0 Contracts & Single-Source EI Screening Kernels (`packages/core-contracts/src/`):**
   - Core 3D CAD/FEA contracts (`sceneModel.ts`, `kernelPort.ts`, `simulationPort.ts`, `storagePort.ts`, `workerRpc.ts`, `exportPort.ts`, `asmeMaterialsDb.ts`, `asmeFlangeDb.ts`, `nozzleStandards.ts`).
   - Unified piping & empirical contracts (`pipingContracts.ts`, `empiricalContracts.ts`, `eitContracts.ts`, `uxmlContracts.ts`, `acousticNetworkContracts.ts`, `surgeNetworkContracts.ts`, `pipeStressContracts.ts`, `fluidDynamicsContracts.ts`, `shellPsdContracts.ts`, `shellSubmodelContracts.ts`, `plasticityContracts.ts`, `contactMpcContracts.ts`, `cfdContracts.ts`, `openFoamDaemonContracts.ts`, `projectCouplingContracts.ts`, `physicsHandoff.ts`, `engineeringUnitSystem.ts`, `signalPsd.ts`, `internalCfdHandoff.ts`).
   - Shared zero-dependency screening math in `eiFvCorrelations.ts` and `eiScreeningKernels.ts` (unifying `FIT`, `FIP T2.6 + Rayleigh Quarter-Wave`, `AIV Carucci-Mueller PWL + T2.7`, `Type-1 SBC Matrix`, and `EI Thermowell T4.2` across both `Piping (EI)` and `Empirical`).

2. **Layer 2 Solvers, Parsers & Screening Engines (`packages/` + `crates/fea-kernel-rs/`):**
   - **EI AVIFF 3D Network Screening & Legacy Importers (`packages/ei-aviff/src/`):**
     - `evaluator.ts`, `fitScreening.ts`, `aivScreening.ts`, `aivPathTracer.ts`, `fivSbcScreening.ts`, `pipeSchedules.ts`: network FIT/AIV/FIP/SBC/Cavitation/Thermowell evaluation with `hostSegmentId` segment ownership.
     - **`.eit` Importer (`eitParser.ts`):** Parses Energy Institute AVIFF Worked Examples (`.eit` JSON), lays out parallel rack runs (`eit_s_<rid>`) with `hostSegmentId` isolation, populates thermowell/SBC-matrix/cavitation benchmark metadata (`tra_data`).
     - **`.uxml` Topology Parser & Writer (`uxmlModel.ts`, `uxmlExtractors.ts`, `uxmlParser.ts`, `uxmlWriter.ts`):** Ports legacy `uxml-topology-v1` / `UXML-TOPOLOGY-FULL` + `<PipingSystem>` XML support, `+Z mm -> Y-up m` coordinate transforms, disjoint-set port/anchor merging, mid-span support & OLET splitting, EI attachment round-tripping, and XML/JSON hardening.
     - **`.pcf` Importer (`pcfParser.ts`):** ISOGEN PCF piping topology import.
   - **Isolated Empirical Engine (`packages/ei-empirical/src/`):**
     - `fitEmpirical.ts`, `aivFipEmpirical.ts`, `cavTransientEmpirical.ts`, `sbcTwB313Empirical.ts`, `sbcMatrixLookup.ts`, `benchmarksRegistry.ts`, `benchmarkFixturesData.ts`: 10 screening calculators delegating shared EI formulas to Layer 0 while preserving all **35 frozen EI/ASME benchmarks** (`35/35`).
   - **Rust / WASM Solid, Shell & Network FEA Kernel (`crates/fea-kernel-rs/src/` & `packages/solver-fea/src/`):**
     - `solver.rs` (3D Tet4/Tet10 linear static), `modal.rs`, `thermal.rs`, `shell_mitc4.rs` (CURVED 5/6-DOF `CST+DKT` / MITC4 shell & nozzle submodels), `pipe_stress_nl.rs`, `plasticity.rs`, `contact_mpc.rs`, `acoustic_network.rs`, `surge_network.rs`, `fluid_1d.rs`, `dynamics.rs`, `modal_transient.rs`, `psd.rs`, `aiv_3d_psd.rs`, `post.rs` (ASME Sec VIII Div 2 stress linearization + volumetric tet slicing).
     - `packages/solver-fea/src/wasm-pkg/`: prebuilt WASM/JS bindings so JS builds and tests run without requiring local Rust nightly.
   - **CAD, Mesher & CFD/Exporters (`packages/kernel-occt`, `packages/mesher-gmsh`, `packages/solver-cfd-lbm`, `packages/exporter-fea`, `packages/exporter-cfd`):**
     - OpenCASCADE parametric solid & thin-wall shell operations, Gmsh 2D/3D meshing (`shellSkinExtractor.ts`), WebGPU D3Q19 LBM solver, CalculiX `.INP`/`.VTU`/`.STEP` & OpenFOAM case exporters.
   - **Local OpenFOAM Daemon (`services/openfoam-daemon/`):** Node companion daemon (`server.mjs`, `foamRunner.mjs`, `logParsers.mjs`, `tarExtractor.mjs`).

3. **Layer 4 Three.js Viewport (`packages/viewport-gpu/src/` & `apps/studio-web/src/viewport/`):**
   - MSAA WebGL2 studio viewport, infinite adaptive ground grid, Perspective/Orthographic `CameraRig` + `ViewCube`, B-Rep face/edge picking, Move/Rotate/Scale gizmos, 3D BC/Load glyphs, solid volumetric slice caps, wireframe/hotspot overlays, and live AIV/FIV `PipingOverlayLayer` (color-coded LOF segments, PSV/Valve cones, dead-leg/SBC/thermowell stems).

4. **Layer 1, 5, 6 Unified Studio App (`apps/studio-web/`), Tests, Fixtures & Evidence:**
   - Four unified workspaces in `StudioRibbon.tsx`: `Model`, `Simulate`, `Piping (EI)`, `Empirical`.
   - `ui/piping/`: `PipingBrowserPanel.tsx`, `PipingInspectorPanel.tsx`, `PipingNodeAttachments.tsx`, `AivFivBottomDock.tsx`, `EitBenchmarkTab.tsx`, `CommittedNumInput.tsx`, `pipingFileImporters.ts`, `aivFivNetworkOps.ts`.
   - `ui/empirical/`: `EmpiricalWorkspace.tsx`, interactive method canvases, SVG response charts, `35/35` Reference Suite, and Audit Receipt / HTML+JSON exports.
   - Coupled engineering modals (SBC/TW M1, Acoustic Net V1.1, Surge MOC V1.2, B31.3 Pipe Stress V1.3, 3D Tee AIV PSD V2.2, J2 Plasticity V2.3, Contact/Bolts V2.4, OpenFOAM V3, ASME Dossier P4, D3Q19 LBM M5).
   - **34 Vitest suites / 124 tests** (`apps/studio-web/tests/`) with bundled UXML fixtures (`apps/studio-web/tests/fixtures/uxml/`) and verification screenshots/report (`docs/evidence/`).

---

## 2. Core Engineering & Architectural Logics

1. **Strict Layered DAG (`archBoundaries.test.ts`):**
   - Enforces `Layer 0 (core-contracts, zero deps) -> Layer 1 (state) -> Layer 2 (solvers/kernels/ei-*) -> Layer 3 (exporters) -> Layer 4 (viewport-gpu) -> Layer 5 (ui) -> Layer 6 (app)` with `<= 450 LOC` per production source file, zero Node.js built-ins in production `src/`, synchronized `APP_VERSION`, and zero skipped tests.
2. **Elimination of EI Screening Split-Brain:**
   - Both `@g3d/ei-aviff` (3D piping network) and `@g3d/ei-empirical` (single-component calculator + `35/35` benchmark suite) delegate core equations to `eiFvCorrelations.ts` and `eiScreeningKernels.ts` so UI authoring (`0.00%` velocity delta) and handoffs (`Inspect ->`) match numerically.
3. **Inline Topology Ownership (`hostSegmentId`):**
   - Attachments (`acousticSource`, `deadLeg`, `sbc`, `thermowell`) bind explicitly via `hostSegmentId` (initialized at extrusion/import and editable in `PipingInspectorPanel`), preventing large downstream headers (e.g., `20"` two-phase `L9-S1`) from overwriting upstream inline mechanisms (e.g., `6"` gas `L8-PSVDn`).
4. **UXML Coordinate, Connectivity & Hardening Logic (`uxmlParser.ts`, `uxmlModel.ts`):**
   - Transforms legacy CAD `+Z up` (`mm`) coordinates to Three.js `+Y up` (`m`) via `(x, y, z)_uxml -> (x, z, -y) * unitScaleToM` and inverse (`threeMToUxmlMm`).
   - Merges shared topology points using union-find over explicit reciprocal `Ports` plus `SNAP_MM = 0.5` Euclidean tolerance; splits `PIPE_AXIS` straight spans at mid-span `SUPPORTS` and `OLET` host stations.
   - Enforces `MAX_UXML_BYTES = 16 MiB`, rejects `<!DOCTYPE`/`<!ENTITY`, rejects XML namespaces, rejects prototype-pollution keys (`__proto__`/`constructor`/`prototype`), and caps JSON recursion depth (`64`) and visited nodes (`1,000,000`).

---

## 3. Known Issues & Limitations

1. **EI 2008 2nd Ed. vs `.eit` v5 Variances (`L7 FIP` & `L8 AIV LOF`):**
   - Layer 0 preserves EI AVIFF 2008 Table 2.6 (`L7 / EI08-FIP-D2-2 = 0.29`) and Carucci-Mueller + Table 2.7 (`L8 AIV PWL = 164.685 dB`, `LOF = 0.29`) so all `35/35` frozen benchmarks remain exact, whereas `.eit` v5 reports `L7 FIP = 1.00` and `L8 AIV LOF = 1.484`. Both are surfaced explicitly via edition basis annotations and `ΔLOF` in `EitBenchmarkTab.tsx`.
2. **`.eit` 2-Decimal Truncation Distortion:**
   - Worked examples with very low FIT (`L1–L3`: `0.01415`, `0.0069`, `0.0064`) store `"fit": "0.01"` in `.eit`, causing large relative `%` differences despite small absolute `ΔLOF <= 0.004`.
3. **UXML Round-Trip & Geometry Tradeoffs (`uxmlWriter.ts`, `uxmlParser.ts`):**
   - `exportPipingNetworkToUxml` pairs coincident ports at a shared node in pairs (`i += 2`), leaving 3rd+ ports at a tee pointing to `"ENDPOINT"` instead of synthesizing explicit `<TEE>` junction records (geometric `0.5 mm` snapping still reconnects them on re-import).
   - UXML elbows flagged `VISUAL_CORNER_ONLY` (`WT01_C2.uxml`, `engineering.uxml`) emit `VISUAL_CORNER_ONLY` warning diagnostics and map as corner `elbow` nodes rather than reconstructing curved torus arcs.
   - UXML records without fluid properties fall back to conservative defaults (`25 kg/m³`, `22 m/s`, `420 m/s`, `1 MPa` for gas) with `DEFAULT_OPERATING_FLUID` info diagnostics.
4. **WRC 537 Polar Patch Audit Header (`FeatureBrowser.tsx`):**
   - As noted in prior FEA verification, `solveShellNozzle` omits `shellMeta` on the specialized WRC polar patch, causing `FeatureBrowser` to label its mesh audit `Mesh Audit (TET4)` even when solved by the shell patch path (general 3D shell solves use `gmsh` 2D skin and display `TRI3 SHELL` correctly).
5. **Vite Bundle Chunk Warning & Tracked WASM Artifact:**
   - `vite build` logs a `> 500 kB` chunk warning for `dist/assets/index-*.js` (`893.03 kB` raw / `247.35 kB` gzip; eager brotli passes static dist gate at `206.8 KB <= 250.0 KB`) and a `@loumalouomega/gmsh-wasm` externalization info notice for Node `"module"`.
   - `packages/solver-fea/src/wasm-pkg/` (~1.6 MB) is checked into git for zero-Rust JS checkout builds; `.rs` edits still require rebuilding via `wasm-pack` (WSL2/MSVC).
6. **Live OpenFOAM Execution & Automated CI:**
   - `services/openfoam-daemon` (`V3`) is unit-tested against mocks in `v3OpenFoamDaemon.test.ts`; live end-to-end case execution requires a local OpenFOAM/WSL2 daemon environment.
   - No `.github/workflows/ci.yml` exists yet in this repository.

---

## 4. Pending Actions (Before Marking Ready for Review)

- [ ] **Add GitHub Actions CI (`.github/workflows/ci.yml`):** Run `npm ci`, `npm run typecheck:src`, `npm run typecheck:test`, `npm test`, `npm run build`, and `node scripts/check_dist_gates.mjs` on PRs (and optional Rust `cargo test --release` job for `crates/fea-kernel-rs`).
- [ ] **Synthesize Explicit Multi-Way Tee Ports in `uxmlWriter.ts`:** Emit dedicated 3-port tee/branch junction links cleanly instead of pairwise `i += 2` pipe-end pairing.
- [ ] **True Tangent-Arc Elbow Reconstruction:** Optionally reconstruct bend tangent radius from adjoining directions for `VISUAL_CORNER_ONLY` UXML elbows or allow interactive bend-radius override in `PipingInspectorPanel`.
- [ ] **Code-Split Main Three.js Chunk:** Move `three` / heavy viewport/studio vendor bundles into Vite `manualChunks` to clear the `> 500 kB` chunk warning on `dist/assets/index-*.js`.
- [ ] **Attach `shellMeta` on WRC Polar Patch Results:** Ensure `solveShellNozzle` populates `shellMeta` so `FeatureBrowser` displays `TRI3/QUAD4 SHELL` consistently.
- [ ] **Live WSL2 OpenFOAM E2E Verification:** Run an unmocked case through `services/openfoam-daemon` and archive case solver logs in `docs/evidence/`.
- [ ] **Live UXML Round-Trip Browser Check:** Upload -> Export `.UXML` -> Re-import in Playwright/browser and confirm zero regression in LOF and diagnostics.
```
