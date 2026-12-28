# Phase B: Modern Studio UI Shell & Full CAD/FEA Controls (`v0.4.0`)

Replaces the developer toolbar in `apps/studio-web` with a modern docked CAD/CAE studio interface and wires all OCCT primitives/booleans/modifiers plus all 4 Rust FEA physics modes (`Linear Static`, `Modal`, `Steady Thermal`, and `Coupled Thermal-Stress`).

## What Changed in Phase B
- **Docked Engineering Chrome (`StudioRibbon.tsx`, `FeatureBrowser.tsx`, `PropertiesInspector.tsx`, `App.tsx`)**:
  - Top workspace-aware Command Ribbon (`Model` creates Box/Cylinder/Sphere/Cone/Torus, Union/Subtract/Intersect Booleans, and Fillet/Chamfer/Shell/Mirror/Pattern modifiers; `Simulate` selects Study Type, Mesh & Solve, Cancel, and `.STEP`/`.INP`/`.VTU` exports).
  - Resizable Left Feature Tree / Study Tree (visibility toggles, delete, multi-select for Booleans, live natural-frequency mode switcher, and thermal/static summaries).
  - Resizable Right Context Inspector (live parametric dimension & position editing in `mm`/`cm`/`m`/`in`, material assignment, modifier stack editor, and full Structural/Thermal BC & Load authoring).
- **Full Multi-Physics Solver Wiring (`core-contracts`, `solver-fea`, `simulationBridge.ts`, `SimulateInspector.tsx`)**:
  - Exposes `Fixed`, `Sliding Plane (Local SO(3))`, `Cylindrical Bore/Pin`, `Elastic Foundation`, `Prescribed Displacement`, `Force XYZ`, `Pressure (MPa)`, `Gravity`, `Fixed Temp`, `Convection`, and `Heat Flux`.
  - Wires `solveModal`, `solveThermal`, and one-way `coupled_thermal_static` through `solverWorker.ts` and `FeaSolverClient`.
- **Productivity & Clean Diagnostics (`demoModels.ts`, `useStudioHotkeys.ts`, `DiagnosticsDrawer.tsx`, `units.ts`)**:
  - 3 one-click demo models (*Cantilever Beam*, *Bolted L-Bracket*, *Thermal Heatsink*).
  - CAD keyboard shortcuts (`F` fit, `1–7` standard views, `G`/`R`/`S` gizmo modes, `Ctrl+Z`/`Ctrl+Y`, `Delete`, `Esc`).
  - Moves `React renders`, `COI`, `1M-Tri Bench`, and `Spin` into a collapsible `Perf` drawer.

## Apply & Verify
1. Unzip over your monorepo root (after `Part1`, `Part2`, and `PhaseA`).
2. Run `npm test` (verifies `archBoundaries.test.ts` <= 450 LOC & Port Inversion + `phaseBStudio.test.ts`).
3. Run `npm run build && node scripts/check_dist_gates.mjs`.
