import {
  computeIec60534SpectrumTs,
  preumontSegalmanVmPsdUnitTs,
  TeeSubmodelClient,
} from "@g3d/solver-fea";
import { describe, expect, it } from "vitest";

describe("Vertical 2 (V2.2) — IEC 60534-8-3 Spectrum & Preumont/Segalman 3D AIV Tensor-PSD", () => {
  it("conserves exact 1/3-octave energetic sound power and computes Bessel duct cut-on frequencies", () => {
    const client = new TeeSubmodelClient();
    const out = client.computeIec60534Spectrum({
      p1Pa: 80e5,
      p2Pa: 4e5,
      massFlowKgS: 38,
      tempK: 315,
      molecularWeight: 19.5,
      gamma: 1.28,
      flFactor: 0.85,
      fdModifier: 0.45,
      pipeIdMm: 488.94,
      upstreamAttenuationDb: 0,
    });

    expect(out.regime).toBeGreaterThanOrEqual(4);
    expect(out.totalInternalPwlDb).toBeGreaterThan(155);
    expect(out.bands.length).toBe(14);

    // Exact energetic sum across the 14 1/3-octave bands must reconstruct total internal P_WL
    const sumW = out.bands.reduce((acc, b) => acc + Math.pow(10, b.bandPwlDb / 10), 0);
    expect(10 * Math.log10(sumW)).toBeCloseTo(out.totalInternalPwlDb, 1);

    // Exact cylindrical duct (1,0) cut-on frequency: 1.8412 * c / (2*pi*Ri)
    const rIn = 0.5 * 0.48894;
    const f10Exact = (1.8412 * out.speedOfSoundMs) / (2 * Math.PI * rIn);
    const m10 = out.cutOnModes.find((m) => m.circM === 1 && m.radialN === 0)!;
    expect(m10.cutOnFreqHz).toBeCloseTo(f10Exact, 2);

    // Upstream attenuation shifts total P_WL linearly in dB
    const atten = computeIec60534SpectrumTs({
      p1Pa: 80e5, p2Pa: 4e5, massFlowKgS: 38, tempK: 315, molecularWeight: 19.5,
      gamma: 1.28, flFactor: 0.85, fdModifier: 0.45, pipeIdMm: 488.94, upstreamAttenuationDb: 6.0,
    });
    expect(atten.totalInternalPwlDb).toBeCloseTo(out.totalInternalPwlDb - 6.0, 2);
  });

  it("matches exact Preumont / Segalman multiaxial Von Mises PSD identities", () => {
    // Uniaxial: S_eqv = s_xx^2
    expect(preumontSegalmanVmPsdUnitTs([10, 0, 0], [0, 0, 0])).toBeCloseTo(100, 9);
    // Pure shear: S_eqv = 3 * t_xy^2
    expect(preumontSegalmanVmPsdUnitTs([0, 0, 10], [0, 0, 0])).toBeCloseTo(300, 9);
    // In-phase equibiaxial: S_eqv = s^2 + s^2 - s^2 = s^2
    expect(preumontSegalmanVmPsdUnitTs([10, 10, 0], [0, 0, 0])).toBeCloseTo(100, 9);
    // Out-of-phase equibiaxial: S_eqv = s^2 + s^2 + s^2 = 3*s^2
    expect(preumontSegalmanVmPsdUnitTs([10, -10, 0], [0, 0, 0])).toBeCloseTo(300, 9);
    // 90-degree phase quadrature: Re(sxx * conj(syy)) = 0 -> S_eqv = 2*s^2
    expect(preumontSegalmanVmPsdUnitTs([10, 0, 0], [0, 10, 0])).toBeCloseTo(200, 9);
  });
});
