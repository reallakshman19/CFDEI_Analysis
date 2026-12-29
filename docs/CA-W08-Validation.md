# CA-W08 — Liquid surge, water hammer and nonlinear pipe stress qualification

Scope: actual native Rust/WASM and matching TypeScript MOC transmission mechanics, DVCM screening and nonlinear beam/support model, with explicit authority for source geometry, pressure datum and load mapping. No code certification, no engineering release and no solver-default change.

## Independent results

| Case | Expected | Actual | Scope |
|---|---:|---:|---|
| Frictionless 500 m line, a=1200 m/s, rho=1000, V=2 m/s, reservoir 5 MPa gauge, instantaneous closure | +2.4/-2.4 MPa rise/reflection | 7.4/2.6 MPa gauge | Exact pressure and signed axial pressure-difference diagnostic +/-117809.7245 N |
| Courant-1, 200 reaches, 1.7 s | 817 uniform samples | 817 | Native and actual browser; no chart decimation in exported history |
| Water vapor 2339 Pa absolute at 101325 Pa atmosphere | -98986 Pa gauge | -98986 Pa gauge | Correct datum, flags vapor-floor use; simple MOC is not DVCM collapse |
| Equal-area tee, 1 MPa input step | +2/3 MPa at junction | 1.6666666667 MPa gauge | Actual 19 samples over 0.36 s, dt .02 s, no synchronized speed change |
| Closed-end 0.2 MPa incident step | 1.4 MPa gauge | 1.4 MPa gauge; 68722.3393 N pressure traction | Actual native and browser; diagnostic, not total fitting force |
| Propped 8 m pipe (OD 219.1, wall 8.18, water, E 200 GPa) | 2201.546 N upward support | 2202.404 N (+0.039%) | Independent propped Euler-Bernoulli reaction |
| Coulomb coefficient .30 | 660.464 N slip magnitude | 660.721 N (+0.039%) | Actual signed support vectors retained, magnitude separate |
| Thermal expansion 12e-6/K at 200 K on 8 m | 19.2 mm free | 19.1951 mm with friction (-0.0254%) | Actual from-blank native browser, support SLIDING |

## Corrections

- Cold actual WASM accepted 24 invalid inputs across MOC, network and pipe stress; two were already refused. Fresh actual native refused all 26. No invalid geometry, source indices, friction, pressure, timing, wall/corrosion, material, support or load is silently replaced. Explicit forward-flow and anchored-component domain limits are part of this qualified solver scope.
- Straight MOC uses gauge pressure relative to 101325 Pa atmosphere and absolute vapor pressure, with full uniform-time history, explicit actual rounded duration and resource refusal. Negative gauge above the absolute vapor pressure is physical, not automatically rejected. Every reach contributes to pressure envelope, not only valve and midpoint. Vapor-floor clipping is labeled a warning, no invented DVCM collapse.
- Branched MOC keeps the physical nominal wave speed and reports actual synchronized speed adjustment; no silent short-pipe reach cap/time truncation. Validate exact pressure datum, topology and device contracts; impossibly short chord overrides refused. Existing synthetic fixtures were corrected by retaining physical lengths and elevations and using their corresponding horizontal projections (no tolerance widened). Native and TS both preserve full pressure-only signed nodal traction history.
- Independent first-sample Darcy/hydrostatic and junction flow diagnostic exposed in receipt and UI; a mismatched initial condition is not a proven steady state. Generic Suter, pump valve/discrete cavity/surge vessel trends remain a provisional screening method, not manufacturer or experimental qualification.
- Removed fabricated automatic envelope-to-structural transfer, nearest-node guessing, invented anchor/material/temperature and 0.04 geometry scaling; direct API now explicitly holds without modifying the actual structural model. Signed time histories and phasor diagnostics remain exportable. Nonconverged beam cases cannot report a passing stress screen.
- Actual from-blank reservoir–pipe–valve, equal branch tee, closed end, propped pipe: explicit physical inputs, native solve/export and three exact input reopens. Custom material and allowables preserved rather than silently overwritten. Independently scrolling topology/result panels; pressure traction and approximate stress-screen labels are explicit. Pump graph keeps signed reverse speed.
- New modules are bounded below 450 LOC; extracted water-hammer native module from legacy fluid_1d. The existing large native surge and nonlinear stress implementations are legacy modules; full whole-repository Rust LOC qualification is not claimed.

## Local verification

Fresh actual WASM SHA256 1c8948e9450b99f8c3054d2eee405c9e0e504b52c727e2317c0091537273fe82; 24 native numerical/physics controls PASS plus one explicit independent input balance check, 26 REFUSED, two history/support observations (53 records). 58 release Rust tests, 224 Vitest /49 suites, both TS, Vite/static gate 53 files /208.5 KB eager Brotli, 53/53 actual served bytes. Eight actual native solve/export results including reopens, three invalid UI controls, 86 recorded visible actions, zero browser errors. Exact input reopens: three.

HELD: experimental/manufacturer pump and valve curves, complete DVCM mass and collapse qualification, physical total fitting-force and synchronized mechanical target mapping, code-edition and clause-by-clause B31.3/B31J material/fitting factors and stress allowables, local shell contact, long-term fatigue and full code release. Legacy simple TMM and pipe-span screening not newly qualified by these surge/beam controls. Download remains available.
