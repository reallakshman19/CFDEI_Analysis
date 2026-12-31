# CA-G04: stratified-to-slug 3D finite-volume candidate

**Status: not qualified for engineering design.** Source case parameters are traceable; actual pinned solver and browser receipts are emitted by the dedicated hosted workflow. No prescribed slug is initialized. No empirical slug or force correlation is used as a numerical reference for formation.

## Published independent source
Min Lu, *Experimental and computational study of two-phase slug flow*, Imperial College London, 2015, DOI [10.25560/25748](https://doi.org/10.25560/25748). The repository PDF (14,600,200 B, SHA256 `a7de6f17fe0d75c1ad75324401f6ddd6205aa0a8c58d0f564de7c293a7cac19c`) was inspected, not redistributed. Stable institutional URL: [publication record](https://spiral.imperial.ac.uk/entities/publication/a29a5121-4413-495c-ac38-a2de24b126ad).

Chapter 3, §3.2, pp. 95–96, Table 3.1, §3.3.1.2 pp. 100–101 and Table 3.4 p.108 establish the following *same-case* observations. This is the WASP six-solver benchmark. Do not conflate it with the other published flow-rate cases.

| Quantity | Value |
|---|---:|
| Inside diameter | 0.078 m |
| Experimental length | 37 m |
| Superficial liquid velocity | 0.611 m/s |
| Superficial gas velocity | 4.64 m/s |
| Inlet stratified liquid fraction | 0.5 |
| Water density | 997.1 kg/m³ |
| Air density | 1.18 kg/m³ |
| Water dynamic viscosity | 0.00098 Pa·s |
| Air dynamic viscosity | 0.0000183 Pa·s |
| Surface tension (literal reported Table 3.1) | 0.037 N/m |
| Twin-wire recording | 500 Hz, 300 s |
| Probe positions (m) | 0.76, 1.46, 2.86, 3.56, 5.01, 5.695, 6.995, 13.319, 14.392, 20.574, 26.62, 27.22, 34.548, 35.105 |
| First detected slugs | approximately 2.86 m |
| Peak frequency region | approximately 5 m |
| Nearly distance-independent frequency | beyond approximately 20 m |
| Approximate observed frequency, at 2.86 / 3.56 m | 0.4 / 0.55 Hz |

The earlier reported .22 / 2.27 m/s reference does **not** match this tabulated benchmark. Published prior FVM predictions at these locations used a threshold of 0.7; the report explains sensitivity to threshold, inlet treatment, and full pipe length. The experiments distinguish slug fronts from waves by travel velocity exceeding the sum of superficial velocities. The source's full pipe 3D calculations comprised roughly 0.57–1.99 million cells; an 8 m model with short observation time cannot establish comparable frequency statistics. No raw 300 s conductivity recordings have been acquired.

[Ujang et al. (2006)](https://doi.org/10.1016/j.ijmultiphaseflow.2005.11.005) is the primary experimental publication cited by the thesis. The table above is transcribed from the identifiable institutional thesis rather than digitized from plotted curves.

## Candidate solver and model
- OpenFOAM v2512 `interFoam`, full cross-section body-fitted 3D hex O-grid, transient Euler/RANS k-omega SST with VOF, gravity and surface tension. Incompressible gas; no calibrated turbulence/inlet perturbation or resolved bubbles.
- Two fixed inlet patches physically separate water and air, each exactly half the ideal cross-sectional area. Uniform phase velocities are twice their superficial values. No axial plug, periodic slug or injected slug train; initial liquid occupies the lower half along the test length. Optional small localized initial transverse velocity is a disclosed disturbance sensitivity, not a slug.
- Pressure outlet uses fixed zero `p_rgh` gauge (simplified); no inlet stratification plate, upstream geometry or compressible pressure-wave qualification. Nominal 5% turbulence intensity. Editable parameters are explicit; changes are not deemed experimental matches.
- Candidate export uses `Allrun` with actual `blockMesh`, strict `checkMesh`, `setFields`, `interFoam`. Live daemon remains blocked until it supports the initialization stage. No solver-default change.

## Actual hosted matrix and adjudication
| Case | Nominal axial, section, radial | Maximum step | Initial seed |
|---|---|---|---|
| coarse | 120, 4, 3 | 2 ms | none |
| fine | 160, 6, 4 | 2 ms | none |
| fine_time | 160, 6, 4 | 1 ms | none |
| fine_seed | 160, 6, 4 | 2 ms | 0.02 m/s transverse velocity in lower layer near inlet |

Every case is 8 m and 8 s. Exact block counts are output in case receipts (station slabs require adjusted counts). Seven measured-position slab zones have volume-averaged liquid fraction on every time step; these are not equal to twin-wire height measurements. Discard at least 2 s/one mixture transit. Threshold crossings use hysteresis (0.7/0.5; sensitivity 0.8/0.9). A candidate is counted as a velocity-discriminated front only with a unique downstream match, time uncertainty and speed lower bound above 5.251 m/s. Reject ambiguous pairs and late incomplete events. Report raw count, mean/peak holdup, actual sample times, apparent frequency and difference from the approximate observations. Distinguish no detected fast fronts from unavailable data, an unfinished solve, and an actual statistically qualified experiment. All statuses in this bounded matrix remain physical HOLD.

Actual integrated inlet/outlet volumetric flow and ideal geometric inlet flow are recorded. Finite mesh area error and flux residual are distinct from phase-mass conservation, which is not claimed here. Full source-station development, ≥300s or demonstrably statistically equivalent acquisition, probe-method matching, inlet plate geometry, dense wall/interface mesh convergence and independent measured-force comparisons remain pending. If no naturally generated fronts are detected, report that failure. Neither inlet speed increase nor seed tuning to match a published frequency is allowed.

## Independent bend-force comparator
[Tay and Thorpe, *Hydrodynamic forces acting on pipe bends in gas-liquid slug flow*, 2014](https://doi.org/10.1016/j.cherd.2013.08.012) and [*Statistical analysis of the hydrodynamic forces acting on pipe bends…*, 2015](https://doi.org/10.1016/j.cherd.2015.07.028) are relevant primary experimental publications, separate from the WASP straight pipe. The [Surrey research repository](https://openresearch.surrey.ac.uk/esploro/outputs/journalArticle/Statistical-analysis-of-the-hydrodynamic-forces/99515504402346) confirms the statistical study. Section 2 and Figure 2 describe a 70 mm ID 90° bend, 105 mm radius, a 9 m upstream pipe fed by an air/water T mixer and 2.57 m downstream pipe; the isolated bend sensor recorded two horizontal signed components every 10 ms. This is a different geometry, excitation and force scope. An actual raw signed two-component bend-force history synchronized with holdup was not acquired from these sources. The bench here measures holdup, not wall force. Hence no measured force, fatigue or bend qualification may be inferred from a passing synthetic load-transfer check in CA-G05.

## Browser gate
The dedicated browser test uses a blank Piping (EI) project, selects the separate 3D stratified slug-generation option, inspects the exact source defaults, modifies/reverts time-step value, downloads the user-facing .tar and compares its 11 important files byte-for-byte against the generated fine FVM case. It also checks daemon submission remains held and archives screenshots and receipts. The older prescribed periodic plug mode remains a separate transport control; it cannot satisfy the natural-generation gate.
