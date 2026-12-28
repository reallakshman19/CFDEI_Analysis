# CA-W05 — Static finite-element benchmark validation

Scope: CFDEI Analysis development qualification, not a code-compliance or engineering release. Methods: linear elasticity, 3D solid Tet4 and Tet10, 6-DOF MITC4 quadrilateral shell. No solver defaults changed. This is distinct from the separate 5-DOF CST/DKT shell application.

## Independent analytical reference and actual production path

Three models authored from blank in the served browser, with actual CAD face selection, explicit A36 material E=200 GPa, nu=0.26, and 1000 x 100 x 100 mm dimensions verified from meshed coordinates. The saved native project contains geometry, material, study, restraints, loads, mesh settings and physical CAD-face witnesses; the saved model was reopened and solved again. No hidden geometry authoring. Source-independent arithmetic:
- Cantilever: F_y=-1000 N, L=1 m, A=.01 m², I=.1(.1³)/12 m⁴, kappa=5/6. Timoshenko small displacement target -0.201512 mm.
- Uniaxial: p=10 MPa, three orthogonal sliding planes; signed u_x=-pL/E=-0.050 mm. Load face area 0.01 m²; applied X resultant -100000 N.
- Closed CAD skin: shell thickness 10 mm (explicit), fixed left face, +0.1 MPa pressure on right face. Independent force -1000 N, reaction +1000 N. Model centroid Y=0.25 m; applied moment Z=+250 Nm, reaction -250 Nm. No claim of equivalent solid/plate deflection: a closed CAD skin is not an automatically extracted midsurface.

| Control | Elements | Signed result | Error / disposition |
|---|---:|---:|---|
| Tet4 bending, max 80 mm | 568 | -0.123019855 mm | -38.9516%; FAIL bending accuracy, explicit warning |
| Tet10 bending, max 80 mm | 568 | -0.200033946 mm | -0.7335%; PASS within 10% |
| Tet10 bending, max 40 mm | 1577 | -0.200343488 mm | -0.5799%; PASS within 10%; reopened same result |
| Tet4 axial | 500 | -0.049999999 mm | <0.00001%; PASS |
| Tet10 axial | 500 | -0.049999999 mm | <0.00001%; PASS; reopened same result |
| MITC4 6DOF closed skin | 416 | applied -1000 N; reaction +1000 N | signed force/moment balance relative error below 1e-12; reopened exact results |

The separate actual-WASM analytical matrix contains 15 cases: three each for Tet4/Tet10 axial and bending, three MITC4 membrane extension meshes. Tet4 bending errors range -90.18% to -39.63%; Tet10 -5.66% to -1.14%. No spurious upgrade of the Tet4 result or adjustment of model properties. Shell membrane displacement 5 µm and independent signed force/moment equilibrium pass. Native shell pressure API has its own documented normal convention.

## Root causes corrected

- Display face IDs are not Gmsh entity tags. CAD physical point/normal witnesses are captured for supports, loads and local zones. Stale, ambiguous or missing mappings are refused, not silently discarded; cached meshes include face references.
- Standard view snapping and fit no longer select the opposite/unintended face during an incomplete camera animation. Independent checks of actual mesh group planes prove the selected physical surfaces.
- Shell quads are consistently oriented across shared edges and CAD normal witnesses; conflicting witnesses refuse. Positive CAD pressure now acts inward in the actual browser skin, including when initial Gmsh windings oppose the CAD normal.
- Shell reaction and signed moment audit is recovered from original loads and assembled internal forces, and no longer fabricated as zeros. Membrane and bending VM are separate, not mislabeled Tresca. Unsupported shell restraint types are refused, not silently fixed.
- Native study specifications are document-owned, undoable, saved and reopened. Results are regenerated rather than treated as current after study/geometry/material edits.

## Acceptance and limits

Actual browser: nine solves including three true native project reopens and re-solves; zero page errors in the authoring receipt. Both TypeScript checks, 172/172 Vitest across 46 files (including Layer DAG / 450 LOC), native WSL2 cargo 54/54, fresh wasm-pack, Vite build and distribution gate 51 files / 208.6 KB Brotli pass. Fresh WASM SHA-256: 21c0bb5a2e130292d93079c141e103ea5603e0d67ee8e6a808f8e409717d1f1c. Reference records and raw browser traces are retained separately.

HELD: general curved CAD face witness equivalence if unique geometry cannot be proved (refusal is intentional); automatic physical shell midsurface extraction, broader shell bending/contact/stress-concentration convergence and engineering-release qualification. Tet4 bending is expressly unqualified. Static verification here is not fatigue, nonlinear, or design code verification.

