# BS08 — three original source cold benchmark numerical parity
**PASS: the three original reviewed cold mechanical cases matched the frozen prior precision engine; engineering qualification and release remain blocked.** Original source data, precise model/hashes and full signed results remain private and are not committed.

## Exact benchmark identity
Candidate draft engine commit 5c70b89a56756a31ea4c7b0b9e38eb07fe48872f, tree 89d68d79102c10af509f1b4a64316d03bd055c2d. Pinned source precision engine commit 1e4122d65755f6446551c4dcbc84941343d945fe. Actual previous source rerun and actual packaged candidate Rust WASM worker, using the exact same previously reviewed canonical mechanical inputs and prior accepted Auto load fractions. Every original CII byte digest and canonical input/paired reference receipt matched, original UXML graphical counts remained unchanged after the separate source transfer, and all new accepted reference JSON receipts were hash-verified. No default switch, merge, deploy or release.

| Model | Cold case | Previous / candidate accepted prior Auto fractions | Candidate DOFs | Mapped mesh nodes | Physical elastic stress members | Source/candidate mass kg |
|---|---|---:|---:|---:|---:|---:|
| BM_CII | W+H | 6/6 | 996 | 166 | 32 | 613.205192536 |
| BUD-16-SYS-009 | W | 10/10 | 5082 | 847 | 214 | 50139.479693536 / 50139.479693535 |
| SYS-001A-14-10-26 | W | 10/10 | 5904 | 984 | 254 | 61241.321760087 |

All 1997 mapped node vectors and 500 physical elastic source member nominal stress maxima were compared. Original +Z mm and output +Y m transformed properly; signed reaction moments in Nm. Source H preload 36 N is an applied source load (not included in support reaction comparison) and is included in candidate equilibrium. Source rigid body stress remains not evaluated.

## Signed differences: largest absolute discrepancy
| Model | Nominal stress MPa | Support force N | Support moment Nm | Translation mm |
|---|---:|---:|---:|---:|
| BM | 2.643e-11 | 1.456e-12 | 7.516e-13 | 4.278e-16 |
| BUD | 1.233e-7 | 2.178e-8 | 2.519e-13 | 2.709e-14 |
| SYS | 1.725e-9 | 1.157e-6 | 0 (both zero) | 1.095e-12 |

Peak-normalized percent error is 100 × largest signed-vector discrepancy magnitude / largest previous vector magnitude in that category, or scalar for nominal stress. Not code utilization or licensed CAESAR deviation; both-zero moment percentage undefined, not a fabricated percentage.

| Model | Nominal stress % | Support force % | Support moment % | Translation % |
|---|---:|---:|---:|---:|
| BM | 6.860e-11 | 4.877e-14 | 7.983e-14 | 5.299e-14 |
| BUD | 6.522e-7 | 9.294e-11 | 1.609e-14 | 6.431e-13 |
| SYS | 3.449e-9 | 7.480e-9 | N/A (both zero) | 1.854e-11 |

## Friction and bilinear history
- BUD: 490 positive-friction stage records; 0 stick/slip/open disagreements; final 46 stick / 3 slip. 740 original finite bilinear stage checks (600 elastic, 140 open), minimum yield margin 485.848 N; no post-yield claim. Max signed friction vector difference 2.433e-8 N. Strict closure 0, max cone residual 5.548e-11 N, slip opposition residual 4.223e-10 N.
- SYS: 1060 positive-friction stage records; 0 mode disagreements; final 100 stick / 5 slip / 1 open. Max signed friction vector difference 1.157e-6 N; closure 0, cone residual 4.635e-12 N, slip opposition residual 1.704e-8 N.
- Candidate free equilibrium relative residual BM 5.209e-17, BUD 5.495e-17, SYS 4.336e-17; independent global force/moment relative residuals all below 4e-15.

The accepted replay holds the previous source schedule exact; the new candidate may not change that schedule during the comparison. An independent candidate automatic stepping control is separate; it must not be relabeled as the source-identical schedule.

## Gate and remaining scope
Engine commit hosted CI 52443289155 success; 225/225 JS and 72/72 Rust, actual packaged browser, independently verified 6006 DOFs/100 positive-friction controls. Original material diagnostic values were retained (not verified as actual plant material). Only cold W/W+H nominal mechanical reference: no licensed CAESAR output comparison, no full OPE/thermal/pressure/expansion/occasional, no nonlinear post-yield law qualification, no B31.3 code stress/allowable. The owner may independently review the draft; production engineering release remains NO-GO.

## Independent candidate Auto stepping (separate actual compiled Rust WASM control)
On a private copy of the exact source-bound candidate input, only the explicit prior fraction list was omitted and case ID labeled CANDIDATE_AUTO; the actual compiled Rust WASM selected its own steps. No geometry, material, support, load, default or tolerance alteration. This supplementary direct worker-equivalent control is separate from the actual-browser exact prior-schedule benchmark above.

| Model | Independent Auto accepted / rejected | Max difference vs exact prior replay displacement mm | Reaction force N | Reaction moment Nm | Nominal child stress MPa |
|---|---:|---:|---:|---:|---:|
| BM | 1 / 0 | 0 | 0 | 0 | 0 |
| BUD | 8 / 0 | 2.124e-15 | 6.679e-9 | 2.274e-13 | 3.091e-13 |
| SYS | 8 / 0 | 3.113e-14 | 1.554e-8 | 0 | 4.264e-12 |

All three independent Auto controls reached full load; no rejected trial. Final original residuals 5.209e-17, 5.509e-17, 4.559e-17 respectively. The 8-step candidate positive-friction controls use fractions 0.125 to 1.0; the earlier source Auto schedule replay deliberately remains 10 steps. No licensed OPE or engineering code qualification.
