# Mechanism benchmark pilot (MF-B)
## Physical scope
The existing model-first navigation retains **ISO Draw**. A Benchmarks tab exposes 35 empirical references and the existing CA-EI04 uniform-cylinder harmonic control. Selection, checks and an isolated shared-canvas shell overlay do not replace or persist the authored model. The other mechanism-specific physical adapters remain distinct work items.

The two Appendix D AIV valve-source power cases have source-power values but no complete geometry, pressure field or structural boundary conditions. Only empirical replay is admitted. A source-power value in dB is not a coherent pressure field/PSD. CFD and CFD→FEA are explicitly unavailable for these input sets. The separate smooth cylinder case has a prescribed, spatially uniform harmonic pressure rather than a fluid calculation; CFD is not applicable to this case. The exact case is not a fabricated same-case extension of either valve-source example. No general AIV, junction, weld fatigue, FSI or compliance approval follows from the numerical control.

## Implemented
- Shared benchmark registry enumerates all 35 frozen empirical records before execution. Individual checks retain all expected metrics (including expected null status), published values, source inputs and tolerance accounting.
- AIV physical cylinder: OD 505 mm, 5 mm wall, 0.5 m length, E 200 GPa, nu 0.3, density 7850 kg/m³, 100 kPa real harmonic pressure, loss factor 0.02; plane strain, frequency half independently calculated breathing frequency. Existing direct MITC4 Rust/WASM port only, no solver change.
- Three successive 24/48/96 circumferential by 4 axial meshes; signed complex radial displacement compared with independent plane-strain breathing formula, 5% relative complex-vector tolerance, residual <= 1e-6. Runtime identity/source/mesh verified; engineering HOLD retained. Export reference/requests/actual signed metrics.
- Preview/results render in the common canvas as an isolated, uncommitted local shell. Enter/leave cancels further levels and clears the overlay, keeps the original editable model and ISO Draw; editing gestures are hidden/ignored in benchmark mode. Phase-zero stress colour uses relative maximum, not an acceptance classification.
- Browser regression exercises actual packaged UI and workers, source-only gates, model/ISO protection and independent signed comparison. Full CFD/FEA adapters for source-complete cases require exact fluid/structural geometry, boundaries and transfer receipts and will follow the current control registry.

## Next scope (not implemented or qualified)
1. Expand 2D/3D physical case mapping by eligibility and preserve immutable references.
2. Introduce a source-complete CFD physical benchmark (existing venturi/FVM source candidates) and actual same-case pressure/traction-to-structural transfer, no invented data.
3. Extend common registry to additional physical mechanism controls and compare matching metrics independently.
4. Integrate mechanism-specific Study navigation and report; preserve legacy routes and ISO Draw unchanged.
