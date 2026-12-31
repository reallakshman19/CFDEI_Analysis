# BS05/BS06: bounded concentric taper and per-member material authority

This candidate adds zero-pressure concentric reducer mechanics to both TS and Rust WASM. It uses a complementary-flexibility straight member with continuously linearly varying OD/wall. The actual metal and fluid areas are quadratic in normalized station; gravity integrates the polynomial load, not a nominal straight annulus or concentrated approximation. The exact thermal eigenstrain and 129 varying-section signed wrench stations use the reviewed individual material and SIFs. The stress sampling is diagnostic, not certified continuous extrema. Pressure-thrust ownership, modal mass and nonzero seismic acceleration are explicitly HOLD; a reducer without explicit physical taper is refused. Original WT01 RED1 remains held: evidence has an inlet/outlet bore inconsistency and no source-validated pressure mechanism. No auto repair, no default changes.

Per-member E, Poisson ratio, metal density, thermal expansion, Sc and Sh are explicitly reviewed. Incomplete or extra maps fail closed in both engines, and mixed source grades or temperatures require the per-member review in the graphical source workflow. Global cyclic and liberal-allowable basis remains explicit. No database value or individual thermal history is inferred.

## Independent controls

- Two-metre 219.1 × 8.18 to 168.3 × 7.11 mm taper; steel 7850, fluid 1000 kg/m³, insulation 5 kg/m; polynomial q0 782.881939776932, q1 -304.930181882055, q2 31.105987546726 N/m. Exact force 1281.571022702959 N, anchor moment 1190.296291257849 Nm, 129-point recovered SUS peak 4.319647039544 MPa, free thermal expansion 2.4 mm. Both TS and actual compiled WASM match the independent polynomial integrals and paired signed node vectors. Pressure or missing exact taper geometry is refused.
- Two axial members 2 m and 3 m with distinct 200/100 GPa and 12/18 μ/K; 1000 N compliance and thermal expansion match closed-form series equations. Individual Sh 138/100 MPa retained; missing material map member refused.
- Frozen source arc coefficient and load parity retained (936 entries, error below 1e-13).
- Local typechecks and JS suite 160/160 passed. Native Rust 58/58 passed; actual browser WT01 projected geometry remains HOLD, axial beam per-member review transferred to real Rust worker, signed CSV checked and zero page errors. Candidate WASM SHA256 727c8d9ba6b5fb5cde6e02cb880385d6d50936466a828e57889854acee1ab5c6.

No private BM files run or included. Future: source-authoritative reducer/rigid/joint projection, pressure ownership, cases, full signed stress and dynamic mass, industrial convergence and qualification before the three original BM files.
