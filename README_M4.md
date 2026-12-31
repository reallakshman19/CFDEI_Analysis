# M4: 4-Node MITC4 Thin Shells + Shifted-Band Modal PSD & Dirlik/Rayleigh Weld Hot-Spot Fatigue (`v1.0.0`)

Completes the high-frequency AIV and broadband FIT random-vibration fatigue stack across `crates/fea-kernel-rs` and `apps/studio-web`.

## What Is Included
- **Rust Kernel (`crates/fea-kernel-rs/src/`)**:
  - `shell_mitc4.rs`: Shear-locking-free 4-node Bathe–Dvorkin **MITC4 Mindlin–Reissner thin-shell element** (24 DOFs/elem, drilling stabilization, consistent rotational+translational mass), parametric closed pipe-cylinder shell mesher (`generate_pipe_cylinder_shell_mesh`), shifted-band `faer` sparse Cholesky subspace modal solver (`solve_shell_modal`), and IIW/DNV weld-toe hot-spot stress extrapolation (`extrapolate_weld_hotspot_stress`).
  - `psd.rs`: Adaptive resonance-clustered **Modal PSD Random Vibration** integrator (`solve_modal_psd_fatigue`) computing exact spectral moments ($m_0, m_1, m_2, m_4$), RMS & $3\sigma$ stress, zero-crossing rate $E[0]$, peak rate $E[P]$, irregularity factor $\gamma$, **Narrow-Band Rayleigh** damage, and **Dirlik (1985)** broadband rainflow fatigue life against BS 7608 weld classes with thickness correction.
  - `lib.rs` & `tests.rs`: 3 new WASM exports (`run_shell_modal_wasm`, `run_psd_fatigue_wasm`, `extrapolate_hotspot_wasm`) and 4 new native Rust benchmarks (**21 total**).
- **TypeScript Contracts, Engine & Studio UI**:
  - `packages/core-contracts/src/shellPsdContracts.ts` & `packages/solver-fea/src/shellPsdEngine.ts` (Layer 0 `ShellPsdPort` + Layer 2 `ShellPsdEngine` injected from Layer 6 `StudioRoot.tsx`).
  - `apps/studio-web/src/ui/ShellPsdModal.tsx` & `ShellPsdCharts.tsx`: 3-tab interactive studio modal (**Modal PSD & Dirlik**, **Shell Modes (n,m)**, and **Weld Hot-Spot IIW**) accessible from both `Piping (EI)` and `Simulate` ribbons.

## Apply & Verify
1. Unzip over your monorepo root (after `Part1`–`Part2`, `PhaseA`–`PhaseD`, `Phase0_M2`, `M1`, and `M3`).
2. Run `powershell -ExecutionPolicy Bypass -File scripts/verify_phase0.ps1` (verifies all 21 native Rust benchmarks, compiles WASM, runs `npm test`, and verifies `check_dist_gates.mjs`).
