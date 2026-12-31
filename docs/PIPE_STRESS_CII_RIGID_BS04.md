# Original CII rigid source engineering review

The original CII element type RIGID is now a distinct candidate even when the UXML drawing class is UNKNOWN. Original rigid types 0 (general), 1 (valve), 2 (flange), 3 (flange pair), and 4 (flanged valve) are permitted only with matching original class and exact axial segment ownership, named physical EP1/EP2, exact source coordinate closure and reciprocal original ports. An original explicit ENDPOINT sentinel is allowed only at an actually unshared endpoint, never as a reason to silently join a drawn node. Original length in mm must agree with the exact endpoint distance within the source coordinate rounding bound 0.02 mm. Original explicit N weight divided by 9.80665 must agree with the original reported kg within 1e-6 kg. Zero is a valid explicit mass. Conflicting/missing data remain HOLD, and UNKNOWN is not modeled as pipe.

The original source body mass is not automatically total operating mass. The named, owner-defined cold reference UI offers an explicit staging action for only selected eligible bodies, with original N value, source component, explicitly reviewed known-weight-only basis, reviewed exact source COG if supplied, otherwise the documented source-reference midpoint convention, and reviewed zero thermal strain. This does not validate a vendor COG, unknown fluid volume or insulation OD, or operating/pressure mechanics. The frozen PipingTools source reference `src/iso3d/solvers/engine/frame/rigidLinks.js` uses configurable midpoint fraction 0.5 when no COG is supplied and explicitly warns when fluid mass is unavailable. All actual three archived models lack explicit rigid fluid volume and insulation OD; the owner benchmark basis must be explicit. Full operating mass remains to be reviewed. Returned signed global static body port/reaction receipts use the existing exact rigid transform, not artificial stiffness.

## Read-only original source inventory (no numerical solves)

All 159 original source bodies have exact length/weight custody within bounds; 23 source endpoint sentinels occur. After explicit eligible source identity/section projection, the private source graph preflight gives:
| Model | Original rigid bodies | Exact geometry eligible | HOLD |
| --- | ---: | ---: | ---: |
| BM_CII | 15 | 13 | 2 |
| BUD | 102 | 85 | 17 |
| SYS | 42 | 42 | 0 |

19 bodies are refused on original endpoint coordinate/role or linkage conflicts (17 exact closure, 2 unshared-endpoint failures); no private repair or solve. No source data committed. Fabricated type-4 source fixture has a 1m beam + 1m rigid known weight of 294.1995 N, explicit midpoint at 1.5m, source pressure 1 MPa preserved in the review and omitted solely by named W reference. Independent beam gravity force plus exact original source body N and moment each match reviewed TS static solution. Controls cover all five typed axes including zero masses, false source endpoint, ownership/length/weight discrepancy, and no implicit unknown-part conversion.

Actual packaged browser imported the fabricated source, explicitly selected a named W reference, selected eligible CII rigid body, staged known weight/COG/zero strain, reviewed original 1 MPa source pressure, transferred the model, executed the real Rust WASM worker and exported signed W-CONTROL support CSV. The signed vertical support reaction matched the independent pipe weight plus 294.1995 N body weight; zero page errors. The original input is unchanged.
