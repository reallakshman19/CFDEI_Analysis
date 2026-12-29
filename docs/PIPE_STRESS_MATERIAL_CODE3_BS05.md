# Exact cold material source review (BS05)

The authorized public derived material shard is copied byte-for-byte from frozen PipingTools `pipetools/data/iso-materials/v1/code-3.json` (documented in its `docs/iso3d-material-library.md`). Source revision 933ea2d95cd03e6a7f6ad4e3854e2a787e5d542953b37aa0373868683089f77e; SHA-256 3aa6f2f3a4f04e45620f3ae7176e7ea39cc807e46b6beb1da7c328d61ac9b78b; numeric source code 3, 201 derived records. No original proprietary raw material archive is published. The shard is a local static asset fetched only on explicit user action; Web Crypto verifies bytes, schema, row order, source revision and units before preview. No external material API, no eager data request.

Source CII material number is retained directly from the original component, even if material name is blank. Exact number or name (common grade designation punctuation normalized), ambiguous/mismatched rows and missing/extrapolated values are held. Explicit user choice of code 3 and reference temperature is mandatory; the original CII source code/edition is not present and is never inferred. Only explicit named cold W/W+H owner or verified case references can stage this material basis. Preview lists actual match and held rows. Selection stages per-member SI E, Poisson, density, thermal alpha and cold Sc/Sh from source; global fallback fields copied explicitly, code factors still require input and reference remains NOT_EVALUATED. Per-member receipt includes exact source number, grade, ordinal, revision, temperature and properties. Stale changes, mismatched original identity, and non-reference use are rejected. No production solver or default changes.

## Read-only authorized archive material census

At explicitly chosen reference 21 °C, original **non-rigid CII component records** from each archive have unique source code-3 matches: BM 44 grade 106; BUD 275 grade 393 + 24 grade 213; SYS 367 grade 106 + 1 grade 177. These counts are source components, not solved physical member counts. This is not a claim of original installation temperature or code edition.
| Source number | Source designation | E (GPa) | Density kg/m³ | ν | Cold Sc MPa |
| ---: | --- | ---: | ---: | ---: | ---: |
| 106 | A106 Grade B | 202.710 | 7800 | .292 | 137.895 |
| 177 | A333 6 | 202.710 | 7800 | .292 | 137.895 |
| 213 | A358 316 | 195.120 | 8000 | .292 | 137.895 |
| 393 | B423 N08825 | 196.500 | 8100 | .3 | 160.648 |

Fabricated two 1m welded pipe members with grades 106 and 213, independent area and gravity per density, demonstrate signed vertical support load and moment. TS source authority test verifies exact weight, rejects stale receipt and mixed numeric source grades without per-member review. Real packaged browser explicitly selects named W reference, source code 3 and 21 °C, verifies no eager material request and one requested hash-verified shard, stages two source rows, transfers model and exports actual Rust WASM signed CSV, with the same independently calculated support reaction. 194/194 JS and both typechecks; native 63 prior unchanged; 55 file static gate and 236.8 KB eager Brotli. No private original benchmark solved. Full operating-temperature material / allowable source, pressure ownership, topology/fitting and industrial qualification remain held.
