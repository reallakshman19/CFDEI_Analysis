# Verification & Benchmark Evidence (`CFD EI` Monorepo + UXML/EIT Parity)

## 1. Automated Verification Summary

All automated checks below were executed on the exact tree submitted in this Draft PR (`apps/`, `packages/`, `crates/`, `services/`, `scripts/`, and bundled test fixtures under `apps/studio-web/tests/fixtures/uxml/`):

| Check Command | Scope | Outcome |
| --- | --- | --- |
| `npx tsc -p tsconfig.json --noEmit` | Strict TypeScript check across all `packages/*/src` and `apps/*/src` | **Passed (0 errors)** |
| `npx tsc -p tsconfig.test.json --noEmit` | Strict TypeScript check across `src/` and `apps/*/tests/**` | **Passed (0 errors)** |
| `npm test -- --reporter=basic` | Full Vitest suite: **35 test files / 129 tests** (`archBoundaries.test.ts` DAG & `<= 450 LOC` rules, `graphicMappingProtocol.test.ts` valve/flange/support protocol tests, 35 EI empirical benchmarks, UXML import/export/security tests, `.eit` parity tests, M1–M5, V1.1–V1.3, V2.1–V2.4, V3, P2–P4, FEA/Viewport) | **Passed (35/35 files, 129/129 tests in 11.86s)** |
| `npm run build` | Production Vite build (`@g3d/studio-web`) | **Passed (263 modules transformed, built in 51.58s)** |
| `node scripts/check_dist_gates.mjs` | COOP/COEP `_headers`, PWA `manifest.webmanifest`/`sw.js`, zero Node built-ins in `dist/`, lazy WASM boundaries, eager brotli size budget (`<= 250.0 KB`) | **Passed (`51 files`, eager `221.5 KB` brotli)** |

> **WASM Binary & CI Portability Note:**
> - Prebuilt multithreaded WASM output from `crates/fea-kernel-rs` (`packages/solver-fea/src/wasm-pkg/fea_kernel_rs_bg.wasm`, `1,577.7 KB`) is tracked so `npm install && npm test && npm run build && node scripts/check_dist_gates.mjs` succeed on fresh clones without requiring nightly Rust + `wasm-pack` locally. `crates/*/target/` remains excluded via `.gitignore`.
> - UXML test fixtures (`small-nonuniform.uxml`, `WT01_C2.uxml`, `engineering.uxml`, `sample_piping_topology.xml`) are bundled in `apps/studio-web/tests/fixtures/uxml/` so `uxmlImport.test.ts` has zero host-specific path dependencies.

---

## 2. Live Browser & Engineering Evidence

### 2.1 `.eit` Input Benchmark Parity (`0.00%` Delta Across Worked Examples)
UI-authored piping runs using `Exact OD/Wall`, ASME schedules, and `hostSegmentId` segment ownership match Energy Institute `.eit` worked examples to `0.00%` velocity error.

![Input Benchmark Parity](./screenshots/01_eit_input_benchmark_parity.png)

### 2.2 `.EIT` vs `Empirical` Screening Outputs & Handoff Comparison
Dual comparison of `.EIT Ref`, `.EIT -> Empirical`, and `UI -> Empirical` LOF values with edition basis annotations (`EI 2008 T4.2`, `2-dp rounded match`) and one-click `Inspect ->` handoffs into the Empirical tab.

![Empirical vs EIT Outputs Comparison](./screenshots/02_eit_empirical_outputs_comparison.png)

### 2.3 `.eit` Parallel Rack Layout & Upstream/Downstream Source Isolation (`L5`)
Importing multi-line `.eit` P&ID projects builds parallel rack runs with `hostSegmentId: eit_s_<rid>`, preventing upstream relief sources from contaminating separate process streams (`L5` retains `129.36 dB`, `LOF 0.00`).

![Rack L5 Source Isolation](./screenshots/03_eit_rack_l5_isolation.png)

### 2.4 Partial Blank-Canvas Tag Authoring Isolation (`L4-S7`)
Re-authoring individual runs (`L4-S7`) on a blank canvas (`f1 = 22.1 Hz`, `St = 0.44`, `T2.6 = 1.00 (LOF 1.00)`) without false cross-line matches against unmodeled benchmark rows.

![Partial Tag UI Isolation](./screenshots/04_ui_partial_tag_isolation.png)

### 2.5 Legacy `.UXML` Topology Import (`WT01_C2.uxml`, `44` Nodes / `34` Segments)
Direct `.UXML` import of a real `uxml-topology-v1` industrial piping file (`+Z mm` → Three.js `Y-up m`), rendering connected 3D runs, `MAX 0.58 (FIT)`, and `[VISUAL_CORNER_ONLY]` elbow diagnostics.

![WT01_C2 UXML 3D Viewport](./screenshots/05_uxml_wt01_c2_3d_viewport.png)

### 2.6 Isolated `Empirical` Engineering Workspace (`35/35` Reference Suite)
Dedicated `Empirical` workspace computing `FIT`, `AIV & T2.7`, `FIP / Dead-Leg`, `Cavitation & Flash`, `Surge / Transient`, `SBC (EI T1)`, `Thermowell EI T4.2`, `PTC 19.3 TW`, `BS 7608`, and `B31.3 Elbow SIF` alongside the frozen `35/35` Reference Suite and Audit Receipt.

![Empirical Workspace 35 of 35](./screenshots/06_empirical_workspace_35_of_35.png)

### 2.7 3D Thin-Shell `5-DOF` FEA (`Vertical Vessel + 2:1 Head`)
Unified CAD/CAE `Simulate` workspace solving a `2,217`-triangle (`1,127`-node) Gmsh 2D midsurface mesh with the Rust/WASM `CST+DKT` shell kernel (`Max VM: 99.47 MPa` at `25 bar` internal pressure, `WITHIN S`).

![Shell 5-DOF Vertical Vessel FEA](./screenshots/07_shell_5dof_vertical_vessel_fea.png)

### 2.8 `GraphicMappingProtocol.v1` 3D Valves, Bolted Flanges, Reducers & Supports (`WT01_C2.uxml`)
Live browser verification showing bolted weld-neck flanges (`INLET_FLANGE`/`OUTLET_FLANGE` with raised faces, hubs, and 8 bolt heads), gate valve (`VALVE_CHEST` + bonnet + stem + handwheel), concentric reducer (`RED1`), and basis-independent protocol supports (`REST` gold upward arrows, `GUIDE` 2-way/4-way teal arrows, `LINE_STOP` amber axial lane arrows, `ANCHOR`, and outboard `SPRING_CAN` helical coil) with zero spurious support rings or console errors.

![3D Valve Flange Support Presentation](./screenshots/08_valve_flange_support_3d_protocol.png)
