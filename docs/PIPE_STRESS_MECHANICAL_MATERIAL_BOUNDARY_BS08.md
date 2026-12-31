# Mechanical-only named source reference material boundary — BS08
Status: candidate qualification. No source benchmark numerical replay, no default switch or engineering release.

## Exact cold material authority
A named, verified W/W+H Euler–Bernoulli exact-normal reference may supply an exhaustive per-member mechanical-only map of E, Poisson ratio and density, with no code material map or global thermal coefficient/Sc/Sh. TS validation and native Rust enforce the same named case and property completeness, refuse ambiguous mixed code material/allowables, and deny missing values in normal code cases. The source properties, not catalogue substitutes, drive elastic and gravity calculations. The cold thermal load is explicitly omitted, not a claim of an expansion coefficient of zero. `buildPriorColdMechanicalSpec` separately binds the source projection to an exact accepted paired schedule and source/input/result/receipt/precision-manifest identities in `reviewedSource.priorCanonical`. It is pure and does not solve.

All three private original source projections now pass solver-input validation with exactly 151 / 743 / 943 exhaustive mechanical property sets and genuinely absent α/Sc/Sh. No source solver call made. The actual source input review UI shows that a mechanical-only spec is ready once the original canonical preview and matching paired schedule are reconciled, while industrial precision/transfer remain HOLD.

## Correct not-evaluated outputs
All named cold references, including prior full-material named controls, return **null** for code allowables, code utilization ratios and expansion/occasional stress/ratios, including aggregate ratios; accepted nominal/mechanical reference stress is separate. `passesB313` stays null; code status is NOT_EVALUATED_REFERENCE_CASE. Existing non-reference code-candidate outputs remain numerical and default mechanics are unchanged. The WASM adapter preserves null rather than coercing it to zero.
- UI shows no code-utilization chart for the cold reference; reviewed mechanical-only material display has no α, Sc or Sh.
- Signed reference stress CSV identifies original parent member/chord stations; code fields do not appear.
- Deformed viewport reference colors are neutral, not a green code PASS.
- Dossier matrix marks material and B31.3 NOT_RUN, no code material grade is substituted, no overall COMPLIANT PASS, no expansion/occasional/code allowable table; named mechanical reference stress only.

## Independent controls
Two 2 m cantilever members with different original E and density: source exact gravity force and moment, independent piecewise Simpson integral (exact cubic) for tip displacement, actual TS and compiled Rust WASM; validates absence of all code-only fields. Invalid incomplete/mixed material inputs refuse before solver. Dossier no code PASS or substituted material. Prior projection rejects mismatched source schedule linkage. Full ordinary code candidate retains numerical ratios.

## Remaining qualification
Industrial invariant beam assembly and double-double sparse factor with physical residual/recovery; actual same-input signed benchmark comparison for the three original cold cases. No full OPE/pressure/thermal, licensed CAESAR or code qualification. No merge, deploy, release or solver default change.
