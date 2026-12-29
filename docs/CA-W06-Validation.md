# CA-W06 — Dynamics and fatigue benchmark validation

Scope: independent analytical and numerical qualification of exact native Rust/WASM, reduced-order TypeScript dynamic methods, and actual user-authored browser CAD studies. This is not a design-code or fatigue-life certification. Solver defaults were not changed.

## Independent comparisons

| Quantity | Reference | Result | Disposition |
|---|---|---|---|
| Solid cantilever first mode, E=200 GPa, steel 7850 kg/m³, L=1 m, square 100 mm section | Euler-Bernoulli 81.53807055 Hz | Tet10 three refinements +1.88%, +0.22%, -0.23%; actual browser 81.30350342 Hz (-0.288%) | PASS scoped frequencies; Tet4 +197.94%, +76.69%, +24.37% HELD |
| Solid harmonic actual CAD modal mesh, base acceleration Y 1 m/s², 2% damping, 1–160 Hz | Independent first-mode frequency 81.53807055 Hz | Peak 81.30350342 Hz (-0.288%), 0.149703 mm amplitude | Native modal-superposition route; local peak stress not code-qualified |
| MITC4 6-DOF plate strip, 1 m × 100 mm × 10 mm, nu=0, 32 quads | 8.15380705 Hz analytical beam strip | 8.15714254 Hz (+0.0409%); 306 physical DOFs, 4 iterations, 7.85 kg, first Z effective mass 61.375%, residual 3.83e-10 | PASS scoped |
| Actual browser closed CAD skin modal | Independent geometry area × thickness × density = 32.97 kg | 32.97 kg, 2508 solver DOFs vs 1254 translation display DOFs; 7 iterations, residual 1.75e-11; reopened identical | PASS mass/result authority; no equivalent physical plate frequency claim |
| Signed damped SDOF step, 5 Hz, 2 kg, zeta 0.05, -10 N, zero initial conditions | Exact damped step response | Newmark max history error relative to static response: 6.04%, 1.51%, 0.379% at dt 0.01/0.005/0.0025 s; actual manual browser 0.379% | PASS fine timestep; coarser convergence visible |
| Modal PSD, 5 Hz, 2 kg, zeta 0.05, constant excitation | Independent Simpson quadrature of one-sided transfer function squared | M0 errors +1.05%, -0.14%, -0.22%, -0.01% at 40/250/1000/2000 intervals; coherent opposite modal stresses cancel exactly | PASS scoped spectral moments |
| AIV shaped acoustic PSD | Integral must equal p_rms² from source power, gas density/sound speed, flow area | Actual browser 4.96337e8 Pa² displayed for integral and target; independent arithmetic unit control closes at 1e-12 | PASS acoustic normalization only; heuristic local fatigue HELD |
| SBC base-excitation SDOF | Independent cantilever stiffness, effective mass, RMS-to-peak velocity and resonance amplitude | Direct analytical comparison <0.1%; actual user-edited valid input and refusal checks | Screening only; brace factors and weld curve provenance not verified |
| Thermowell and weld hot spot | Physical input domain, signed extrapolation | Invalid bore refused; signed -104/-80 MPa samples yield -120.08 MPa | Screening/extrapolation only, not PTC 19.3 approval |

## Corrections and actual UI

- Native transient/PSD/fatigue previously silently accepted 10 invalid physical cases; all 10 now refuse as verified in actual WASM. Zero static probe response has undefined DAF, not fabricated 1. PSD preserves source breakpoints and full integration grid; zero exposure means zero damage. Source energy is normalized, not silently increased by spectral shape.
- Shell-modal mass participation from full element mass matrices replaces fabricated vectors, with actual physical DOFs, iterations, residuals and separate display translation stride. Band extraction reports retained eigenpair quality separately from all-shift convergence; no claim of complete frequency-band coverage.
- Solid harmonic current modal mesh is wired to the worker's actual native modal-superposition kernel. Base acceleration/velocity, direction, damping and frequency sweep are explicit, exportable. Current single-body mesh target must be resolved. Shell harmonic is explicitly unsupported, never substituted with solid.
- Modal transient editor allows user-specified frequency, mass, damping, signed step/pulse, time step and probe scales, calculation/export. MOC force handover retains full uniform timestamps rather than using chart-decimated samples.
- Analytical AIV, SBC and thermowell dialogs show screening method/assumed parameters, reject invalid physical values and withhold code authority. Schematic CAD generation is labelled geometry only and requires actual source geometry and support binding.
- Two independent physical CAD modal models built from blank through visible user controls and saved/reopened exactly; five actual solid/shell modal/harmonic solves including reopens, plus manually authored transient, PSD, SBC and thermowell controls. No hidden model creation. Faulty initial support/target selection and refusal evidence retained.

## Qualification gates and scope

58 native WSL2 Rust tests, 177 Vitest across 47 suites (including DAG and 450 LOC), both TypeScript checks, freshly built WASM, Vite and 52-file / 209.0 KB Brotli static distribution pass. WASM SHA-256 31eed1de2cfc82753c7e7ce6a59aa837c696bc9a5fdff19a57fce13e6c54d249. Independent source receipts retained separately.

HELD: Tet4 modal bending accuracy, shell harmonic, physical CAD skin versus true midsurface equivalence, complete shell frequency-band coverage, source-qualified BS 7608 and ASME PTC 19.3 fatigue/thermowell clauses, local stress-concentration and fatigue-life convergence; no engineering release.
