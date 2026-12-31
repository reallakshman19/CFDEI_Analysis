# M3: 1D Acoustic Pulsation (TMM) + Liquid Water Hammer (MOC) + 3D Timoshenko Pipe Beams + Modal Transient Newmark-Beta (`v0.9.0`)

Adds frequency-domain 1D acoustic pulsation analysis (API 618 / Centrifugal BPF / Dead-Leg HFAE), time-domain 1D liquid surge / water hammer (Method of Characteristics), 2-node 3D Timoshenko pipe beam modal analysis with fluid added mass & ASME B31.3 elbow SIFs, and unconditionally stable Modal Transient Newmark-beta integration across both `crates/fea-kernel-rs` and `apps/studio-web`.

## What Is Included
- **Rust Kernel (`crates/fea-kernel-rs/src/`)**:
  - `fluid_1d.rs`: Complex 2x2 Acoustic Transfer Matrix Method (`Pipe`, `Orifice`, `ClosedSideBranch`, `VolumeBottle`, `Open`/`Closed`/`Anechoic` terminations, API 618 limit curve, unbalanced shaking forces) + Courant-1 Water Hammer MOC (Korteweg wave speed, Darcy friction, vapor cavitation floor, thrust time-histories).
  - `beam_pipe.rs`: 12-DOF 2-node 3D Timoshenko pipe beam element with Cowper hollow-pipe shear correction, metal + internal fluid + insulation mass matrix, ASME B31.3 elbow flexibility $k$ & SIF $i$, and exact generalized Cholesky eigensolver (`solve_pipe_beam_modal`).
  - `modal_transient.rs`: Unconditionally stable average-acceleration Newmark-beta ($\gamma=0.5, \beta=0.25$) modal transient integrator computing time histories and Dynamic Amplification Factor (DAF).
  - `lib.rs` & `tests.rs`: 4 new WASM entry points and 4 new native Rust benchmarks (**17 total**).
- **TypeScript Contracts, Engine & Studio UI**:
  - `packages/core-contracts/src/fluidDynamicsContracts.ts` & `packages/solver-fea/src/fluidDynamicsEngine.ts` (Layer 0 Port + Layer 2 Engine injected from Layer 6 `StudioRoot.tsx`).
  - `apps/studio-web/src/ui/FluidDynamicsModal.tsx` & `FluidDynamicsCharts.tsx`: 3-tab interactive engineering analyzer (`Pulsation (TMM)`, `Water Hammer (MOC + Newmark-β)`, and `Pipe Beam Modal`) accessible via the `Piping (EI)` and `Simulate` ribbons.

## Apply & Verify
1. Unzip over your monorepo root (after `Part1`, `Part2`, `PhaseA`–`PhaseD`, `Phase0_M2`, and `M1`).
2. Run `powershell -ExecutionPolicy Bypass -File scripts/verify_phase0.ps1` (verifies all 17 native Rust tests, rebuilds WASM, runs `npm test`, and passes `check_dist_gates.mjs`).
