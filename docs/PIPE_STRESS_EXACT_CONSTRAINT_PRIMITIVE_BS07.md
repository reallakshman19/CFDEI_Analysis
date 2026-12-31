# Exact affine constraint primitive (BS07)

The earlier original benchmark source uses ideal contact rows without normal stiffness, and two BUD source zero displacement masks. Finite penalty springs remain a different physical law. A new **standalone** exact sparse constraint elimination primitive supports arbitrary sparse affine rows Cu=d, constructs the exact free-coordinate mapping u=Tq+u0, and computes TᵀKT q=Tᵀ(f−Ku0). Native Rust uses compact sparse lower-triangle assembly, diagonal congruence and sparse Cholesky. Bounded TypeScript uses independently implemented dense Cholesky. Source row order and physical units retained; full physical K u−f is decomposed back into signed original reaction multipliers, independent unbalanced force residual and exact closure. Zero total free DOFs are valid; inconsistent constraints and singular remaining stiffness refuse rather than add artificial stiffness. Redundant rows are explicitly reported; no assertion of unique individual reaction sharing is made.

Candidate Rust WASM exposes the exact matrix-level control on the **separate sequential candidate** package. Existing nonlinear pipe stress solver path is **unchanged**; exact ideal active normal contact, ideal friction, individual displacement masks and CNode integration and industrial precision must still be connected and verified. This is not a claim that the three prior BM models can now run.

Independent checks:
- Ungrounded 3-node spring chain (singular elastic matrix), exact anchor and 0.02m affine offset. 7N end load gives u=[0,0.07,0.09] m and source row reactions −7N/−5N, no penalty. Both TS and actual compiled Rust WASM agree within 1e-12. No constraint mechanism accepted.
- Nonorthogonal affine 4-DOF rows, manufactured known displacement 0.01/0.04/0.01/0.04 and signed reactions 10/−11/2. Exact source constraint decomposition and virtual work verified in both implementations.
- Redundant overlap named explicitly, inconsistent duplicate refused, rather than selecting fake spring stiffness.

Hosted prior browser CI caught an actual strict selector collision when the new prior receipt JSON chooser was introduced. The existing hidden model JSON importer now has an explicit accessible label, and all existing model import test journeys use that exact label, not a broad file selector. No engineering acceptance test relaxed.

Local full validation: 198/198 JS tests, 64/64 Rust native tests, both TypeScript checks, separate candidate WASM SHA-256 098759893a3ab8297e0d673748b629cb1bb83544ab76993e144cafcbb77bbea0, packaged 55-file static gate. No benchmark model was solved.
