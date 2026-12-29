# CA-W07 - Complex acoustic network benchmark validation

## Scope and independent basis

The branched/looped network is a 1D lossy acoustic transmission-line nodal admittance solver, not 3D CFD, FEA, or an API 618 compliance check. Native complex pressure/volume-flow formulation and its dense TypeScript mirror use explicit 0-peak phasor convention exp(i wt). No default solver changed.

Reference case: rho=24 kg/m3, c=410 m/s, 200 mm ID, 10 m length, Q=0.01 m3/s, zero viscosity and loss coefficient 0.012. Z=rho*c/A; gamma=(0.012+i)*2*pi*f/c. Independently evaluated reference quantities:

- Matched impedance: P_in=Z*Q, P_out=P_in*exp(-gamma*L).
- Pressure-release and rigid terminations: P_in=Z*Q*tanh(gamma*L) and Z*Q*coth(gamma*L), respectively. First observed resonances 10.25 and 20.5 Hz, equal to c/(4L) and c/(2L).
- Series split preserves full response; two identical matched legs halve input pressure. A 13-node split exercises the actual sparse native system, not the dense path.
- Complex phase/sign at the same frequency, zero coherent cancellation, original nodal admittance residual and mean source power 0.5*Re(P*conj(Q)). Computed network absorption is an algebraic balance from the original assembled admittance, not independently measured physical damping.
- Bottle compliance i*omega*V/(rho*c^2), closed dead-leg tanh impedance and linear parallel orifice are checked against independent complex arithmetic in actual browser models.

## Corrections

- Fourteen previously accepted invalid network inputs (invalid dimensions, damping, BC, indices, source on fixed-pressure node, disconnected graph, orifice, zero frequency, self-loop, duplicate IDs, negative viscosity/bottle volume) are now rejected by the native and TS paths. No silent padding of a singular system; matched impedance is explicit or uniquely inferable. Finite domain and continuity residual above 1e-7 refuse.
- RPM sweep validates actual injection node, interval count, range and network, including zero-source topology. It no longer remaps an invalid source to the final node. Approximate compressor synthesis and screening remain unqualified for API 618.
- Signed per-frequency nodal pressure, original-system relative continuity residual, source and absorbed power are exposed/exported. A reach pressure-difference axial force is a diagnostic, not an elbow/tee physical force. Envelope vectors at different frequencies cannot be applied as one simultaneous structural load.
- Custom network editor starts from blank and supports actual user entry of nodes, pipe endpoints, boundaries, damping, shunts, orifice and real/imaginary flow sources; native solve/export and editable JSON reopen. Invalid JSON shape leaves the current model unchanged.
- Removed unsafe direct stress handover; native signed phased JSON can be exported without blocking. Pressure/force authority and screening warnings are visible. No code certification or full fitting-force mapping.
- Native acoustic monolith is separated into network assembly (325 lines), contracts (124), complex linear solve (85), compressor and RPM sweep (289), input validation (42). Existing public API reexports retained, no unrelated module refactor.

## Native and browser validation

| Evidence | Result |
|---|---|
| Actual native WASM numeric checks | 62 PASS, 17 explicit refusals; 2 exact resonance observations and 1 exact zero cancellation; 82 total records |
| Independent pressure comparisons | 29 scalar relative-error comparisons; maximum absolute error 5.51e-12 percent. Signed real/imaginary phasors, mean power and continuity also independently checked. |
| Native dense and sparse checks | 13-node exact series split, maximum tested continuity residual 5.66e-16 |
| Actual desktop UI | 10 native browser solve/export receipts: matched, open, closed, tee, cancellation, reopened matched, series split, bottle compliance, dead leg and parallel orifice; 53 logged visible actions, zero page/network errors. Negative ID refuses, malformed JSON preserves current draft. Maximum browser continuity residual 5.05e-16. |
| Layout | Independently scrollable author and result panes; actual coordinate-based isometric topology with BC, source, pipe and orifice symbols; all 10 result journeys verified both the schematic and solved result remain visible while authoring. |
| Local regression | 58 WSL2 Rust, 194 Vitest across 48 suites, both TS checks, Vite build, dist gate 52 files / 209.2 KB eager Brotli. All 52 served asset hashes exact. |
| Fresh WASM SHA-256 | decdc84cc61f99b3b23acdd63386f4ebd4eab479704a29472ffcd8e668ee6e95 |

HELD: full API 618 criteria, compressor valve/clearance actual experimental or manufacturer source, frequency-specific compressor operation outside the tested grid, physical fitting and local mechanical shaking-force mapping, phase-correlated structural load transfer, fatigue and high-order flow/CFD applicability. The user may still save or download the explicit screening results. No engineering release, merge, deploy or default change.
