# CA-W09 - Advanced structural FE qualification

Scope: actual incremental J2 Tet10 plasticity, unilateral Coulomb contact, bolt pretension/gasket seating, MITC4 tee pressure and signed moment, and physical Tet10 stress classification. These are bounded numerical and modeling checks, not ASME code certification or qualification of a pressure-containing component.

| Independent physical check | Result | Qualification |
|---|---:|---|
| Elastic thick-cylinder sector, ri=.1 m, ro=.2 m, E=200 GPa, nu=.3, p=50 MPa; plane-strain Lame displacement .0476666667 mm | .0476816124 mm (+0.0314%) | Matched elastic displacement |
| Plane-strain elastic bore first yield with actual nu=.3 | 108.0732033 MPa analytical | Not confused with incompressible Lame approximation 108.253 MPa |
| Hill rigid-plastic reference, sy=250 MPa | 200.094 MPa | Reference only; numerical convergence loss is not physical collapse proof |
| Incremental applied pressure 150 MPa | PEEQ .0007902795, first yield step 125 MPa | Accumulated plasticity and incremental convergence; exact first-yield location not qualified |
| Shoe stick, Fx=15 kN, Fy=-100 kN, mu=.3 | X=-14.9999679 kN; transverse Z=-11.4312495 kN with side restraint; vector magnitude 18.8592816; gross 24.0120758 kN | Separate axial reaction, full vector and gross sum |
| Shoe slide, Fx=50 kN | X=-29.9998054 kN, normal 99.9993513 kN | Coulomb 30 kN limit; lift-off separately gives zero contact |
| 12-bolt flange, each 90 kN preload, gasket ri=.1, ro=.135 m | Retained 90 kN; gasket average 40.786 MPa | Seating equilibrium only |
| Flange 60 bar operating | Bolt 100.154534 kN; elastic VM 644.653 MPa | HELD: exceeds fixed 250 MPa elastic model yield, not leakage or code certification |
| MITC4 tee 508x9.53 header, 219.1x8.18 branch, +/-1 kNm | Both .462251196 mm max displacement | Signed load reversal response; pressure-normalized SCF undefined at zero pressure |
| SCL independently manufactured linear tensor | 40 MPa membrane, 120 MPa bending; endpoints -80/+160 MPa | Exact field, curved Tet10 physical inverse separately verified |
| Actual blank UI solid 1000 x 100 x 100 mm, 10 MPa pressure | -10 MPa signed membrane, practically zero bending; 41 inside samples | Outside path refused, exact rerun |

## Corrections
- Native advanced input validation refuses unsupported geometry/domain, nonfinite input, invalid J2 hardening, pressure, mesh divisions, flange/bolt/gasket parameters, shoe friction/stiffness, and invalid SCL paths instead of silently clamping. Valid operating load sign preserved. The 25 negative controls all refuse; 19 had been accepted before the correction.
- Preload convergence is required before locking bolt length. Physical shoe reaction in entered X is distinct from the signed vector and gross nodal sum. The transverse component is attributable to the explicitly present one-side transverse restraint; not an extra applied X force. This corrected the original apparent 24.012 kN gross report.
- SCL uses physical isoparametric curved Tet10 inverse mapping and conservative quadratic bounding controls. An outside sample withholds integration, rather than inserting fabricated zeros. The cold SCL harness had reversed two midside IDs; that error and corrected exact replay are retained in private evidence.
- Tee SCF is null with zero pressure rather than returning fabricated 1.0. Explicit mesh and load controls plus labelled output limits. Closed-form Hill calculation remains a separate reference.
- Editable modal forms expose source dimensions, actual mesh counts, signed loads and receipt reopening (only recognized finite input fields imported; historical results never adopted). Flange seating and plastic limit-load results are clearly screening, not leakage or code pass. SCL stale path hidden, signed result JSON exported.
- Existing large native contact/plasticity/shell files are legacy; new bounded input-validation and independent test modules are below 450 LOC. No whole-repository LOC claim, no solver-default change.

## Exact local gates
60 Rust release tests; fresh threaded WASM SHA256 206d7e554d7b4acfba3577f1430f1f46d6c0569ddf4447a454fde4b68f7d8f2c. Actual native replay: 31 numerical/physics PASS, 25 invalid REFUSED, 11 actual executed submodel receipts, one neutral SCL witness. No remaining failed numerical row within this bounded scope. Both TS, 224 Vitest in 49 suites, Vite production build, static 53-file gate /208.5 KB eager Brotli, and matching live asset byte hashes. 11 actual form-authored native solves plus four exact receipt reopens, two invalid form controls, separate solid GUI SCL solve and refusal/repeat. Zero recorded browser errors.

HELD: published independently matched full contact distribution, transverse restraint sensitivity, frictional history/cyclic wear, bolt preload/relaxation, gasket leakage/material plasticity, flange code checks, local tee hotspot convergence and engineering stress/SIF qualification, experimental J2 collapse and strain limits, general code-stress category assignment and full engineering release. No merge or deploy.
