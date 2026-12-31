# Prior canonical benchmark projection — BS07
Read-only mechanical preview, not a numerical solve or engineering release.

## Source review path
Export Network → B31.3 Pipe Stress (V1.3) → Prior reviewed benchmark evidence. Select original CII and previously reviewed canonical input JSON, compute both digests locally, explicitly recognize the identity, and Preview prior mechanical projection. The original imported UXML graphical model is never edited/repaired. A separate source/paired accepted case receipt is optional during preview and mandatory before an exact comparison workflow. Any file change invalidates the preview and schedule, including asynchronous stale results. The preview does not enable the numerical solve.

The source and peer accepted case receipts must be exactly equal, bind the same original CII hash and canonical input/baseline hash, remain explicitly non-qualified/release-blocked, and have a strictly increasing accepted fraction schedule ending at 1. BM/BUD self-digest also verifies; SYS's field is an earlier raw-result digest rather than self-digest of its metadata, so the integrity basis explicitly says paired raw-result digest (does not claim raw results were independently rehashed). Original W-only/W+H flags, accepted terminal case and bilinear elastic/open success remain explicit.

## Mechanical projection
- Proper coordinate rotation from source mm +Z to candidate m +Y: (x,z,-y). No source station coordinate changed.
- Original material E, Poisson ratio and density from the exact prior canonical records. No material class substituted. Missing thermal expansion and code allowable are not invented. Unusual prior diagnostic E/density values are shown as warnings; not plant material qualification.
- 5° source chord children retain exact source IDs, physical lengths and station mapping. Taper source start/end diameters/walls, metal/fluid/insulation mass and exact developed load retained.
- Explicit source rigid OWNER/USER_OVERRIDE mass is dry plus recorded fluid volume and insulation annulus, exact source center fraction/global offsets. Physical rigid bodies and zero-mass coincident CNode links are distinct. Isolated or unrepresented properties, unknown mechanics keys, wrong direction, noncoincident CNode or stale digest are held.
- Source normal/bilateral/finite stiffness, original gap and friction, exact zero masks, anchors and W+H preload. Original bilinear direction cosines, K1, K2, yield force and identity checked against source law rather than deriving from graphical symbols.

## Actual original private inventory; no new numerical solve
All three original CII byte digests and canonical input digests verified. Only aggregate counts and mass are recorded here, no private original files or source identities committed.

| Source | Original physical members | Projected nodes | Elastic elements | Physical rigid bodies | Support laws/anchors/masks/H | Chord children | Kinematic-only CNODE | Total applied mass (kg) | Prior accepted fractions |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| BM | 47 | 166 | 151 | 15 | 12 | 126 | 0 | 613.205192536 | 6 |
| BUD | 316 | 847 | 743 | 102 | 161 | 567 | 4 | 50139.479693535 | 10 |
| SYS | 296 | 984 | 943 | 42 | 161 | 730 | 0 | 61241.321760087 | 10 |

An actual packaged browser imported each of the three original geometry-review UXML files and performed the source-byte, canonical JSON, projection and paired schedule review. The displayed original graph counts 42/42, 297/299, 254/255 (nodes/segments) were unchanged, numerical transfer remained disabled, and no page errors were observed. The preview is implemented in core contracts rather than importing a solver from the UI (architecture port inversion retained).

These are solely read-only mechanical input/mass reconciliation and preceding solver case receipts, not new result parity. The synthetic fixture additionally exercises exactly 18 bend chords, one variable reducer, one explicit body, a zero-mass CNode and source normal/zero-DOF ownership. Altered digest, added unrepresented rigid field, noncoincident tie, pressure and mismatched prior schedule are rejected.

## Remaining gates
Mechanical-only native solver input without fabricated allowables; hide non-evaluated code data in all outputs; industrial precision and physical force equilibrium; paired signed stress, reaction, displacement comparison against frozen prior exact source solver. Full operating/thermal/pressure and code assessment remain HOLD. No default change, merge or deploy.
