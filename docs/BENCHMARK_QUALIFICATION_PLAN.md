# CFDEI Analysis benchmark qualification

Baseline: b524b00cfaaae028329c4bc5bc5cf4e0e76c0315. This is a development qualification campaign and not an engineering-release approval.

For each case, record the source/edition, input and units, method (empirical, analytical, 1D network, FE, LBM or FVM), independent expected quantities, actual browser UI actions, raw signed results/errors, verification status, mesh/time-step convergence where applicable, original and reopened semantic model identities, candidate commit and test evidence. Do not treat a passing aggregate LOF or matching application handoffs as proof of component fidelity or engineering validity. Keep proprietary original sources, source receipts and actual engineering models out of public commits.

| Wave | Module | Acceptance / disposition |
|---|---|---|
| W00 | Baseline and governance | Pin source, CI, fresh WASM/native qualification, architecture and security triage. |
| W01 | CAD / interchange | UXML/PCF/EIT topology and provenance, fitting identities and supports, blank UI and actual re-import. |
| W02 | Empirical | All 35 frozen cases across 10 tools; independent applicable source/hand control, domain/refusal. |
| W03 | FIT/FIP | Distinct standard/advanced/network methods and same-input parity; invalid data refusal. |
| W04 | AIV/SBC/TW/cavitation | Source, propagation, fatigue/branch/thermowell, method basis and validity. |
| W05 | Static FE | Tet4/Tet10/shell, signed equilibrium/displacement/stress, comparable mesh convergence. |
| W06 | Dynamics and fatigue | Modal, harmonic, transient, PSD, fatigue; independent analytical / FE witnesses. |
| W07 | Acoustic | Branched network impedance, continuity, resonance and terminations. |
| W08 | Surge and pipe stress | Transient and nonlinear/beam equilibrium, independent signed references. |
| W09 | Advanced FE | Tee transition, J2, contact/MPC/bolt preload, SCL. |
| W10 | CFD | LBM and real FVM/OpenFOAM after daemon safety qualification; mass/force/pressure convergence. |
| W11 | Integrated | Realistic end-to-end models, coupling, signed receipts, scope-specific release recommendation. |

Statuses: PASS, FAIL, HELD, NOT RUN. No benchmark-specific tuning, hidden authoring, merge, deployment or solver-default changes. Use independent comparable methods; retain absolute error close to zero and explicitly state case-specific tolerance.
