# BS08 – explicit high-precision cold pipe and contact reference
This is an opt-in numerical benchmark route for the reviewed cold W/W+H source, not an engineering release or solver-default change. It is not general nonlinear piping qualification, hot OPE, code allowable, fatigue, modal, pressure or licensed CAESAR comparison.

## Mechanism and custody
* `pipe_dd_reference.rs`: two-word values with error-free sum/product, sparse scaled deterministic minimum-degree LDL with original pivot refusal at 1e-13; reusable factor. Low words retained in stiffness storage, constraint projection, RHS/solve and physical residual. No diagonal perturbation or tolerance weakening.
* Euler–Bernoulli source straight/chord/taper assembly uses invariant relative end deformation B = [-I, rigid lever arm, I] and the original symmetric end-B stiffness block, forming Bᵀ KBB B in two-word arithmetic. This preserves common rigid translations and rotations before global sparse assembly. Physical native arcs and arbitrary junctions remain outside this explicit scope.
* `pipe_exact_constraints.rs`: exact affine projection, two-word projected matrix and forces, offset displacement and inverse recovery of signed original constraint multipliers. Existing f64 path retained for normal users. Closure ≤1e-10 m, original residual ≤1e-6 unchanged.
* `pipe_ideal_normal.rs`: retain two-word response displacement and recovered multipliers through coupled same-current-normal disk friction and exact/finite normal constraints, with accepted-only load path memory. Final physical residual computed independently against original low-word stiffness; signed friction cone and slip opposition verified, not clamped.
* Physical local member end force and rigid-body recovery use original invariant low-word member/global forces; no post-hoc adjustment of reactions. Original individual DOF masks and explicit coincident zero-mass CNode remain exact.
* Opt-in `DOUBLE_DOUBLE_SPARSE_REFERENCE` requires the named cold EB exact-normal profile. The fast JS path explicitly refuses this selection; actual Rust worker must be deliberately started and there is no lower-precision fallback.
* Prior canonical source UI: original CII/canonical/paired schedule reviewed, preview, explicit acceptance, separately transfer exact high precision reference through an undoable engineering patch (no piping network replacement). The user must press the Rust solve button. No automatic original benchmark solve. Mechanical E/ν/density exact original; code-only outputs null, neutral viewport, no false code PASS. Export accepted mechanical reference JSON locally with canonical receipt SHA256, source identifiers, signed input/results, prior load path, nonqualification and source release BLOCKED.

## Independent synthetic numerical controls
| Control | Actual result |
|---|---|
| Two-word cancellation and residual, 6,000-DOF tridiagonal ratio 1e12, same factor two RHS | Exact test displacement, original low-word residual 6.571e-20 |
| Native 1,000×0.01 m physical beam, 6006 DOFs, 10 m cantilever | Analytical tip relative error 6.426e-16; independent force/moment global closure 4.468e-15 / 1.744e-16; accepted original residual 4.141e-17; ~0.9 s local native debug |
| Actual compiled WASM same 6006-DOF beam | independent analytic displacement, strict residual and no code assessment passed |
| Actual compiled WASM inclined ideal friction | same signed stick/slide as bounded existing exact source EB, all normal closure/Coulomb/slip opposition gates passed |
| Actual compiled WASM 200-member, 1206-DOF, 100 positive-friction ideal contacts, 3 accepted load stages | all 300 receipts, 100 final stick; max original residual 5.625e-17, normal/cone/slip closure 0; global force 1.991e-16, moment 3.102e-17; ~3.13 s in direct actual WASM control |
| Canonical synthetic source with four physical types (arc mesh, taper, rigid, CNode) and original accepted fractions | actual Rust WASM 132 DOFs, 2 exact prior steps, one rigid body and one zero-mass tie signed recovery, receipt SHA and model identity |
| Actual browser | opt-in source high precision worker, exact analytical cantilever displacement CSV and canonical synthetic transfer/receipt; graphical source unchanged; no default substitution. |

## Original source qualification gate
After these synthetic and packaged workflow checks, explicitly perform original three benchmark comparisons on private previously reviewed canonical source values. Preserve exact original source CII byte/hash, same 5° source geometry, exact original mechanical properties/mass/rigids/contacts and prior W/W+H load increments; run both pinned source engine and high precision candidate, then compare signed displacements, stress and reactions. Treat any solver failure or material non-equivalence as HOLD, not a synthetic pass. Full operating and code qualification remain withheld; no merge/deploy/default switch.
