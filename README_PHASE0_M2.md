# Phase 0 (WSL2 Baseline Lock) & M2 (EI AVIFF Piping Screening & 3D Viewer) — v0.7.0

Bundles automated Phase 0 WSL2/Windows verification scripts alongside the complete **M2 Energy Institute (EI AVIFF) Stage 1 Piping Vibration Screening** module (`packages/ei-aviff`), 3D LOF piping overlay (`PipingOverlayLayer`), ISOGEN `.PCF` isometric importer, and interactive **Piping (EI)** workspace tab.

## What Is Included
- **Phase 0 Automation (`scripts/`)**:
  - `scripts/build_wasm_wsl.sh`: Verifies Rust nightly + `rust-src` + `wasm32-unknown-unknown` + `wasm-pack`, runs `cargo test --release` (all 10 Rust FEA benchmarks), and emits `packages/solver-fea/src/wasm-pkg/`.
  - `scripts/verify_phase0.ps1` & `scripts/verify_phase0.mjs`: Full Windows + WSL2 one-command baseline verification (`cargo test`, `wasm-pack`, `npm install`, `npm test`, `npm run build`, `check_dist_gates.mjs`).
- **M2 EI AVIFF Engine (`packages/ei-aviff/` — Layer 2, zero external deps)**:
  - **ASME B36.10M Schedules** (`pipeSchedules.ts`): NPS 0.75" through 30" OD/wall lookup and section inertia.
  - **FIT** (`fitScreening.ts`): Kinetic energy $\rho v^2$, pipe stiffness $F_v$, support class, and two-phase excitation screening.
  - **AIV** (`aivScreening.ts`): Carucci-Mueller choked sound power $P_{WL}$ (dB), Dijkstra graph propagation with distance decay & tee area-splitting, logarithmic multi-source combination, and weld-type limits (`unreinforced_stub`, `weldolet`, `forged_tee`, `full_encirclement_saddle`).
  - **Cavitation, Dead-Leg HFAE & SBC** (`fivSbcScreening.ts`): IEC 60534-7 cavitation $\sigma$, quarter-wave Strouhal lock-in ($0.25 \le St \le 0.60$), and cantilevered SBC natural frequency & 2-plane bracing checks.
  - **ISOGEN `.PCF` Parser** (`pcfParser.ts`): Converts real `.pcf` piping isometric files into connected 3D graphs.
- **3D Piping Viewer & Interactive Mitigation UI (`PipingOverlayLayer.ts`, `EiPipingPanels.tsx`, `eiDemoNetworks.ts`, `eiReportExporter.ts`)**:
  - Renders scaled 3D pipes, valves, PSVs, cantilevered SBC stubs, dead legs, and High-LOF halos color-coded by EI band (Low `<0.3` green, Med `0.3–0.5` amber, High `>=0.5` red).
  - Click any 3D segment or node to edit support class, wall thickness, weld type, dead-leg length, or SBC bracing and watch LOF update in real time, then export HTML or CSV reports.

## Apply & Run Phase 0
1. Unzip over your monorepo root (after `Part1`, `Part2`, `PhaseA`–`PhaseD`).
2. Add `"packages/ei-aviff"` to your root `package.json` workspaces (and `@g3d/ei-aviff` path to `tsconfig.base.json`).
3. Run from Windows PowerShell:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/verify_phase0.ps1
   ```
