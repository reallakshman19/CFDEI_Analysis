# M1: Local 3D SBC & Thermowell Modal Harmonic Superposition + BS 7608 Weld Fatigue (`v0.8.0`)

Extends `crates/fea-kernel-rs` and `studio-web` with frequency-domain modal harmonic superposition (uniform base-velocity/base-acceleration excitation + direct nodal harmonic forces), BS 7608:2014 welded joint S-N fatigue evaluation, ASME PTC 19.3 TW thermowell vortex-shedding checks, and 1-click parametric 3D OCCT solid generators for SBC branches and tapered thermowells.

## What Is Included
- **Rust Kernel (`crates/fea-kernel-rs/src/`)**:
  - `dynamics.rs`: Modal harmonic superposition reusing `modal.rs` + `elements.rs` nodal modal stresses, exact analytical cyclic peak Von Mises envelope for complex 6-component stress tensors, automatic eigenfrequency insertion in FRF sweeps, and `run_modal_harmonic_wasm` export.
  - `fatigue.rs`: BS 7608 Classes `B, C, D, E, F, F2, G, W` with thickness correction $(t/16)^{0.25}$ and Haibach extension, plus ASME PTC 19.3 TW thermowell wake frequency, fluid added mass, Scranton number $N_s$, and steady drag stress (`evaluate_weld_fatigue_wasm`, `evaluate_thermowell_wasm`).
  - `tests.rs`: 3 new native Rust tests (now 13 total) verifying exact resonance amplification $Q = 1/(2\zeta)$, BS 7608 thickness knockdown, and ASME PTC 19.3 TW pass/fail bounds.
- **TypeScript Contracts, Engine & UI**:
  - `packages/core-contracts/src/dynamicsContracts.ts`: Layer 0 types and `DynamicsCheckPort`.
  - `packages/solver-fea/src/sbcFatigueEngine.ts`: Instant Stage 2 harmonic FRF + BS 7608 + ASME PTC 19.3 TW evaluator.
  - `apps/studio-web/src/ui/SbcThermowellModal.tsx` & `sbcPresets.ts`: Interactive FRF Bode SVG plot, BS 7608 fatigue life calculator, thermowell checker, and 1-click parametric 3D SBC / Thermowell OCCT solid builders.

## Apply & Verify
1. Unzip over your monorepo root (after `Part1`–`Part2`, `PhaseA`–`PhaseD`, and `Phase0_M2`).
2. Run `powershell -ExecutionPolicy Bypass -File scripts/verify_phase0.ps1` (recompiles the updated Rust WASM with all 13 native tests and runs `npm test` + `check_dist_gates.mjs`).
