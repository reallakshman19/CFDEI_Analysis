# Cold source Euler–Bernoulli/chord reference — BS07
Status: candidate qualification, not an engineering release; no change to the existing default beam/arc solver.

## Authority and exact source basis
The previous reviewed cold reference used Euler–Bernoulli straight elastic beam stiffness and 5° maximum arc chord mesh. A named W or W+H reference may explicitly request `EULER_BERNOULLI_SOURCE_REFERENCE`. Existing Timoshenko, native circular path and code-screening routes are unchanged by default. A native arc is refused on this explicitly selected reference; it must be represented by the reviewed chord mesh rather than silently changing formulation.

* `pipeStressChordReference.ts` recreates stable arc child IDs and stations, verifies original endpoints, plane and sweep and preserves the source geometry. Physical length = R|θ|; elastic length = chord length. Each child uses physical/chord length ratio for distributed gravity and mass; its elastic stiffness uses the chord length. Source chord metadata must be explicitly supplied in the named reference; mismatched stations/length or unsupported formulation is rejected.
* `pipeStressClient.ts` and `pipe_stress_nl.rs` use zero shear correction only for this named basis, plus physical/chord mass scaling and the signed equivalent nodal gravity. No hidden source correction.
* Concentric source taper: exact section OD/wall interpolation, variable fluid and metal area, linear interpolation of insulation kg/m between reviewed endpoints; same force-based integration as legacy physical taper. The optional end insulation value is refused outside the source reference.
* `pipeStressNominalReference.ts` and `pipe_nominal_reference.rs` recover the original diagnostic nominal extreme-fiber von Mises, sqrt((|N|/A + hypot(My,Mz)/Z)^2 + 3(T/(2Z))^2), in MPa, without pressure, SIF code intensification or code assessment. Uniform beams evaluate endpoints, axial/bending roots and stationary polynomial roots; taper uses 64 intervals and local peak refinement. This is not full B31.3 design stress or shell analysis.
* The review UI exposes the source theory choice; actual Rust result retains the exact beam theory and reports `SOURCE_NOMINAL_EXTREME_FIBER_NOT_CODE_CHECK`. The separate sequential WASM candidate is rebuilt, not the existing general FEA artifact.
 
## Independent controls
1. 8 m steel cantilever: exact Euler–Bernoulli gravity displacement qL⁴/(8EI), exact root stress qL²/(2Z), legacy shear deflection remains different.
2. Quarter circle R=1 m and 18 ×5° children: source identity, total developed length π/2 m, exact summed physical gravity and independently summed chord-centroid moment in both TS and compiled Rust WASM.
3. Simply supported uniform load section: interior maximum 0.125 MPa at 5 m (station float rounded to within 10^-12 m), independent torsion sqrt(3) multiplier.
4. Variable 219.1×8.18 →168.3×7.11 mm reducer: additive metal, fluid, endpoint insulation 4→6 kg/m; independent Simpson weight and first moment exact for polynomial mass.
5. Packaged UI synthetic cantilever: explicit source profile and exported signed tip displacement checked directly against analytical qL⁴/(8EI), actual Rust WASM receipt. Original default journey retained.

## Private original evidence inventory (read-only; no new engine solve)
Original prior canonical references contain 7, 38, 41 source physical arcs; source 5° rule yields exactly 126, 567, 730 children respectively. Physical/chord ratio range is 1.000257067–1.000317381. BUD/SYS contain 6/4 source reducers. These are geometry/formulation calculations only, not new benchmark results. No private geometry or raw CII is included in repository evidence.

## Remaining HOLD
Explicit source-bound canonical transfer and original source material/mass/support authority; industrial high-precision stiffness assembly and free residual; all three actual cold numerical comparisons, signed source member stress mapping, topology and source case review; licensed OPE/pressure/thermal cases and B31.3 code qualification. Do not treat synthetic controls as actual BM convergence. No solver-default change, merge, deployment or engineering release.
