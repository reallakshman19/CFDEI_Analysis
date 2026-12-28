import {
  AcousticNetworkClient,
  solveBranchedAcousticNetworkTs,
  synthesizeCompressorHarmonicsTs,
} from "@g3d/solver-fea";
import { describe, expect, it } from "vitest";

describe("Vertical 1 (V1.1) — Branched/Looped 3D Acoustic Network Y(w)P = Q & Compressor Harmonics", () => {
  it("matches exact API 618 Helmholtz bottle-choke-bottle cutoff frequency and >25 dB stopband attenuation", () => {
    const rho = 20, c = 400, v1 = 0.25, v2 = 0.25, lc = 1.0, dcMm = 100;
    const ac = 0.25 * Math.PI * Math.pow(dcMm * 0.001, 2);
    const fHExact = (c / (2 * Math.PI)) * Math.sqrt((ac / lc) * (1 / v1 + 1 / v2));

    const client = new AcousticNetworkClient();
    const res = client.solveNetworkFastTs({
      fluidDensityKgM3: rho,
      speedOfSoundMs: c,
      kinematicViscosityM2s: 0,
      linePressurePa: 40e5,
      nodes: [
        { id: "v1", positionM: [0, 0, 0], bcKind: "internal", bottleVolumeM3: v1 },
        { id: "v2", positionM: [lc, 0, 0], bcKind: "closed", bottleVolumeM3: v2 },
      ],
      pipes: [{ id: "choke", startNode: 0, endNode: 1, innerDiameterMm: dcMm, dampingFactor: 0.005 }],
      sources: [{ nodeIndex: 0, qReM3s: 0.01, qImM3s: 0 }],
      freqMinHz: 2,
      freqMaxHz: 60,
      numFreqSteps: 580,
      discreteFreqsHz: [fHExact, 2.5 * fHExact],
    });

    let bestF = 0, bestWp = 0, pAtFh = 0, pAtStop = 0;
    for (const pt of res.spectrum) {
      const p2 = pt.nodePpPa[1];
      if (pt.frequencyHz * p2 > bestWp) { bestWp = pt.frequencyHz * p2; bestF = pt.frequencyHz; }
      if (Math.abs(pt.frequencyHz - fHExact) < 0.08) pAtFh = p2;
      if (Math.abs(pt.frequencyHz - 2.5 * fHExact) < 0.08) pAtStop = p2;
    }

    expect(Math.abs(bestF - fHExact) / fHExact).toBeLessThan(0.03);
    const tlDb = 20 * Math.log10(pAtFh / Math.max(1e-6, pAtStop));
    expect(tlDb).toBeGreaterThan(25);
  });

  it("preserves exact looped parallel-branch symmetry and dead-leg quarter-wave notch cancellation", () => {
    const res = solveBranchedAcousticNetworkTs({
      fluidDensityKgM3: 20,
      speedOfSoundMs: 400,
      linePressurePa: 35e5,
      nodes: [
        { id: "src", positionM: [0, 0, 0], bcKind: "internal" },
        { id: "split", positionM: [2, 0, 0], bcKind: "internal" },
        { id: "brA", positionM: [4, 1, 0], bcKind: "internal" },
        { id: "brB", positionM: [4, -1, 0], bcKind: "internal" },
        { id: "merge", positionM: [6, 0, 0], bcKind: "internal", deadLeg: [2.0, 150] },
        { id: "exit", positionM: [9, 0, 0], bcKind: "anechoic", anechoicIdMm: 200 },
      ],
      pipes: [
        { id: "p01", startNode: 0, endNode: 1, innerDiameterMm: 200, dampingFactor: 0.008 },
        { id: "p12", startNode: 1, endNode: 2, innerDiameterMm: 150, dampingFactor: 0.008 },
        { id: "p24", startNode: 2, endNode: 4, innerDiameterMm: 150, dampingFactor: 0.008 },
        { id: "p13", startNode: 1, endNode: 3, innerDiameterMm: 150, dampingFactor: 0.008 },
        { id: "p34", startNode: 3, endNode: 4, innerDiameterMm: 150, dampingFactor: 0.008 },
        { id: "p45", startNode: 4, endNode: 5, innerDiameterMm: 200, dampingFactor: 0.008 },
      ],
      sources: [{ nodeIndex: 0, qReM3s: 0.015, qImM3s: 0 }],
      freqMinHz: 10,
      freqMaxHz: 70,
      numFreqSteps: 240,
      discreteFreqsHz: [30, 50],
    });

    let maxSymDiff = 0, p30 = 0, p50 = 0;
    for (const pt of res.spectrum) {
      maxSymDiff = Math.max(maxSymDiff, Math.abs(pt.nodePpPa[2] - pt.nodePpPa[3]));
      if (Math.abs(pt.frequencyHz - 30) < 0.05) p30 = pt.nodePpPa[4];
      if (Math.abs(pt.frequencyHz - 50) < 0.05) p50 = pt.nodePpPa[4];
    }
    expect(maxSymDiff).toBeLessThan(1e-8);
    expect(p50).toBeLessThan(p30 * 0.15); // Quarter-wave dead leg L=2m @ c=400 m/s notches 50 Hz
    expect(res.reachPeakForces.length).toBe(6);
  });

  it("cancels odd compressor harmonics (1x, 3x) for 180-degree opposed double-acting throws", () => {
    const base = {
      rpm: 600, boreMm: 220, strokeMm: 160, rodDiameterMm: 55, conrodLengthMm: 480,
      doubleActing: true, clearanceFraction: 0.12, pressureRatio: 2.8, gamma: 1.3, maxHarmonicOrder: 6,
    };
    const single = synthesizeCompressorHarmonicsTs({ ...base, throwPhasesDeg: [0] });
    const opposed = synthesizeCompressorHarmonicsTs({ ...base, throwPhasesDeg: [0, 180] });

    expect(opposed.fundamentalHz).toBeCloseTo(10, 6);
    expect(opposed.harmonics[0].amplitudeM3s).toBeLessThan(single.harmonics[0].amplitudeM3s * 1e-6);
    expect(opposed.harmonics[1].amplitudeM3s).toBeCloseTo(2 * single.harmonics[1].amplitudeM3s, 5);
    expect(opposed.harmonics[2].amplitudeM3s).toBeLessThan(single.harmonics[2].amplitudeM3s * 1e-6);
  });
});
