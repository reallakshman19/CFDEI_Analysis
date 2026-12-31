# CA-G02 — Compressible cave-in / condensation-front control

**Engineering status:** independently acquired venturi alpha dataset and published
pressure-summary values; planar compressible finite-volume numerical control;
spherical compressible cavity implosion exploratory only. No matched 3D
experimental venturi solve or calibrated collapse peak. No wall-force or
fatigue qualification.

## Physical source

Gawandalkar & Poelma (2024),
[paper](https://doi.org/10.1017/jfm.2024.435), and
[4TU source v1](https://doi.org/10.4121/1975408c-b7ef-4119-8aac-0d3ea2abff8f.v1),
CC BY 4.0. The actual deposited files are a 6×9 summary MAT, README, and
491×908×69 spanwise-integrated (line-averaged) vapor field MAT sampled at
3.6 kHz. Synchronized 100 kHz local dynamic pressure traces used in the paper
are not deposited. The first sigma is .46 in MAT, .47 in README and labelled
cycle; retained separately. Pressure rise numbers are interpreted as Pa from
the paper (§3.7 p2 ≈10.38 kPa at sigma .47), contrary to the README's kPa
label. These are the weaker upstream condensation-front pressure increases,
not the larger downstream implosion pressure peaks.

The source audit script checks publisher MD5 before parsing, and separately
SHA256 records the original. Independent Rankine–Hugoniot pressure
reconstruction from rounded source pre/post void fractions and measured
shock speed, with explicit rho_l=998 kg/m³, gives 9861.66 vs 10400 Pa
(-5.18%) at MAT sigma .46 (README .47) and 10367.70 vs 8100 Pa (+28.00%)
at held-out .78. The equation is not used to fit the solver closure. The
holdout does not pass a 10% gate. Raw projected fields have out-of-physical-
range values; no clipping is performed or unexplained geometric exclusion
claimed as physically corrected. Keep raw source/evidence outside the repo.

## Executed symmetry FV controls

The actual browser-native algorithm advances conservative mass and radial
or axial momentum with cell-integrated geometric source, Rusanov numerical
flux, nonuniform minmod-limited reconstruction and SSP-RK2. Explicit
piecewise monotone barotropic pressure law uses user-supplied liquid and
regularized mixture sound speeds; it has no energy/latent heat equation.
Density is not silently clipped; non-positive states are rejected. For
spherical geometry the source volume is exact per radial shell, which is a
3D symmetry reduction, not arbitrary 3D CAD CFD. Local absolute pressure
histories must not become signed structural force without actual oriented
surface integration.

The planar front control prescribes two analytical states, neither fitted
nor scored against the measured venturi. For 320 cells, CFL .3, independent
Rankine–Hugoniot shock arrival errors at two probes are -0.353% and -0.214%;
post-front pressure jump error -0.00034%. Halving CFL gives -0.343%,
-0.208%, -0.00032%. 320→640 common-time signed pressure-change RMS 2.438%/3.181%; 640-cell CFL .3 RH errors 0.111% and 0.127% arrival, 0.000010% pressure jump. It is a discontinuity propagation control only; not
natural cloud formation or phase-change validation.

Spherical implosion from a pure-vapor initial sphere and pressurized
surrounding liquid actually advances pressure, momentum, density-descended
void fraction and equivalent vapor volume. Independent inviscid Rayleigh
radius-time integral is a different-physics comparison. Highest run 32
cells per initial radius and graded far domain (142 radial cells) gave
0.023%, 0.220%, 0.963%, 3.628% errors at 20/40/60/80% of Rayleigh collapse
time with CFL .15. However final radius 24→32 refinement change 14.286%;
local signed pressure RMS changes 23.98/14.21% on mesh refinement and
19.76/16.60% on timestep refinement. Peak disturbances not converged.
Every radial receipt is therefore explicitly
`EXPLORATORY_COLLAPSE_HOLD`, even when a radius subquantity agrees.
No further tuning of source parameters is authorized by this result.

## Reproduction

```sh
CA_G02_OUTPUT="$PWD/ca-g02-evidence" npm test -- apps/studio-web/tests/caGCompressibleCavity.test.ts
python scripts/verify_ca_g02_controls.py ca-g02-evidence
python scripts/verify_ca_g02_sources.py consolidated_data.mat time_series_sigma_0_47.mat readme_BSW.txt source-receipt.json
```

Browser: Piping (EI) → Surge / TMM → Cavitation / flash → Compressible
cavitation collapse. Load each synthetic control, explicitly review,
execute asynchronous finite-volume worker and download the receipt.
Unreviewed runs and stale download after input changes are tested by
`scripts/ca-g02-compressible-browser.mjs`. The pre-existing diagnostic
remains unchanged.

Hosted integration should use the combined CA-G workflow; run these tests
and independent comparison first, then the actual Vite browser script after
build. Raw experimental files need no public workflow artifact.
