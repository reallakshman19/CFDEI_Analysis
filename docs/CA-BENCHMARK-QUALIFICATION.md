# CFDEI_Analysis adoption qualification register

Frozen candidate: 5cf76c6b663e9f158fac81bf693561c4f6dfabd3, draft PR #8. Keep BS08 cold cases separate. Implementations under qualification must never supply their own independent references.
No merge, deployment, solver-default changes or code-compliance claims are authorized by this register.

## Gates and work queue

| ID | Method / case | Independent expectation | Candidate evidence / disposition |
|---|---|---|---|
| CA-B01 | UXML import WT01_C2 | 36 components, 69 geometric anchors, 55 ports, 32 segments, 11 support objects, 12 laws (3 anchor, 4 unilateral rest, 3 guide, 1 line stop, 1 spring) | Exact run 52580797655: 12/12 parsed laws, 8 visual marker nodes, source HOLD. Missing S-06 spring rate and fitting mechanics must HOLD, not invent supports. |
| CA-B02 | UXML mutation | Remove only S-05 3 mm lateral GUIDE from both mirrored records. 11 objects, 11 laws, unchanged physical host/network topology. Distinct digest. | Exact run 52580797655: 11/11 parsed laws, removed S-05#2 only; stable topology and HOLD. Repeat source review in browser. |
| CA-B03 | Beam FEA gravity cantilever | 8 m, OD219.1 mm, t8.18 mm, rho7850 kg/m3, g9.80665. w=rho A g; M=wL²/2; M/Z=48.45676657 MPa. | Exact run 52580797655: TS 48.45676656949919 MPa; WASM 48.45676656949923 MPa; blank-UI creation pending. |
| CA-B04 | Beam FEA fixed-fixed | Same beam; end M=wL²/12; M/Z=8.07612776 MPa. 1 MPa test allowable must FAIL. | Exact run 52580797655: TS 8.076127761583201 MPa; WASM 8.076127761583205 MPa; false PASS rejected; blank-UI creation pending. |
| CA-B05 | Tee flexibility | Historical TS/WASM parity falsifier, k=4.8881591627 on bounded calculation input; not an independent published case. | Exact run 52580797655: k=4.888159162711177 both; TS 173.0328331203299 mm, WASM 173.03283312032985 mm. Independent EPRI/B31J or matched shell/solid flexibility reference pending. |
| CA-B06 | CAESAR neutral source | Exact raw slot identity, signed exponents, version, restraint rows and explicit provenance; no guessed material, stiffness, connectivity or anchor. | Raw preview not a mechanical projection. Synthetic browser HOLD verified in run 52580797655. Independent real .CII/source-output pairs required. |
| CA-B07 | Shell/Solid FEA tee | Conformal equal/unequal tee, signed equilibrium, positive Jacobians, matched CalculiX displacements and equivalent stresses across 3 mesh levels. | Exact run 52583314211: native and TS extended geometry 12 cases each, actual equal tee UI 473 nodes/448 quads, solver HOLD. Independent physical qualification pending. |
| CA-B08 | Nonlinear supports | Gap/contact positive and negative load reversal, springs, friction. Independent hand cases, accepted states and residuals. | Carry-forward BS08 native tests; same implementation parity distinct from independent physical accuracy. New source-specific controls pending. |
| CA-B09 | Buckling/modal | Euler limiting beam plus known spectra, clustered/repeated modes and singular inertia controls. | P3.2 Sturm and nonlinear adoption HOLD until verified; no fabricated eigenvalue counts. |
| CA-B10 | CFD/FVM straight pipe | Developed laminar 40 mm bore, nu=1e-5 m²/s, rho=1000 kg/m³, U=0.05 m/s, Re=200; Q=6.2831853e-5 m³/s; centerline 0.1 m/s, f=0.32, dp/dx=10 Pa/m, wall shear 0.1 Pa. Over 0.5 m: 5 Pa = 0.005 m²/s² kinematic p. | Prepared oracle only. Run real OpenFOAM after validating watertight geometry, units, developed profile and three mesh levels; uniform undeveloped inlet is not equivalent. |
| CA-B11 | CFD/FVM elbow/tee/restriction | Positive volume, paired opposing edges, no internal seam holes; independently run matched geometry, density/viscosity, BCs and reported pressure drop; signed flux balance. | Reconstructed common oriented conformal surface: 7 emitted STL cases, zero unpaired or misoriented edges, positive volume and inside witness, worst analytic volume error 0.697%; wired elbow and dead-leg geometry to existing exporter, physical FVM pending. |
| CA-B12 | Interactive 3D canvas | From blank UI author at least the two beam controls plus tee/support case. Record actions/time, actual geometry, save/reopen, signed results and absence of page errors. | Run 52580797655: actual 3.5 m blank routing, save/reopen and neutral HOLD passed; zero page errors. Tee test stopped before solve because AIV tab was default; now explicitly select Pressure + Band Modes. |

## Acceptance and evidence

- Pass only equivalent significant quantities with absolute relative error <= 5% using signed comparison, appropriate absolute near-zero tolerance documented per quantity and exact sign where material. For independent CFD, use physical and kinematic pressure separately. Record all failures and unevaluated quantities, never average away outliers.
- Record immutable source/edition/hash, candidate SHA, units, method (empirical, beam FEA, shell/solid FEA, FVM), explicit input assumptions, reference and actual values, signed error, mesh history, equilibrium and pass/hold/fail.
- Independent analytical results and matched external runs count separately from TS/WASM cross-engine parity and inherited reference replay. Missing source files, license or physical definition means NOT VERIFIED.
- Source import fidelity is not solve readiness. Visual anchors/fittings are not mechanical supports. Geometry projection can split 32 source segments into display spans; compare record IDs and laws separately.
- WT01 source fixture SHA256 1c0e054500db018a9daae0ae6b2bd31bb837131d436994ed80e4b70b1088d95c. Never alter it; derivative is generated in memory. S-05 in source has global Z REST and PIPE LATERAL GUIDE at 1832 mm. S-06 spring at 1000 mm is unresolved. Preserve all original records and do not authorize solve while incomplete.
- Every qualified case should be loadable via visible UI with a validated record; inspect actual UI from scratch before product qualification. Store raw industrial evidence in authorized private custody, not the repository.
- Rerun source/test typechecks, full Vitest, Vite build, static gate, native Rust and actual browser at each exact candidate head. Do not relax tests to hide engineering defects.
