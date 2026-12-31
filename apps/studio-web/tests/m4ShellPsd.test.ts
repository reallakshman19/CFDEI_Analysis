import {
  evaluateAivJunctionPsdTs,
  evaluateCylinderShellModesTs,
  extrapolateHotspotStressTs,
  gammaFnTs,
  ShellPsdEngine,
  solveModalPsdFatigueTs,
} from "@g3d/solver-fea";
import { describe, expect, it } from "vitest";

describe("M4 — MITC4 Thin-Shell Modes, Modal PSD Random Vibration & Dirlik Fatigue", () => {
  it("computes Gamma(z) accurately for integer and half-integer BS 7608 exponents", () => {
    expect(gammaFnTs(1)).toBeCloseTo(1.0, 10);
    expect(gammaFnTs(4)).toBeCloseTo(6.0, 10); // 3! = 6
    expect(gammaFnTs(2.5)).toBeCloseTo(0.75 * Math.sqrt(Math.PI), 10); // Gamma(1 + 3/2)
  });

  it("matches exact closed-form white-noise SDOF RMS stress and Dirlik/Rayleigh convergence", () => {
    const fnHz = 100;
    const zeta = 0.02;
    const wn = 2 * Math.PI * fnHz;
    const kStiff = wn * wn;
    const res = solveModalPsdFatigueTs({
      modes: [{ frequencyHz: fnHz, dampingRatio: zeta, modalMassKg: 1, modalParticipation: 1, modalStressPa: kStiff }],
      inputPsd: [
        { frequencyHz: 1, psdValue: 1e12 },
        { frequencyHz: 300, psdValue: 1e12 },
      ],
      freqMinHz: 1,
      freqMaxHz: 300,
      numFreqSteps: 200,
      weldClass: "F",
      scf: 1.0,
      wallThicknessMm: 10,
      exposureHours: 10,
    });

    const expectedRmsMpa = Math.sqrt((Math.PI / (4 * zeta)) * fnHz * 1.0); // 62.666 MPa
    expect(Math.abs(res.rmsStressMpa - expectedRmsMpa) / expectedRmsMpa).toBeLessThan(0.03);
    expect(res.irregularityFactorGamma).toBeGreaterThan(0.9);
    expect(Math.abs(res.dirlikDamage - res.rayleighDamage) / res.rayleighDamage).toBeLessThan(0.15);
  });

  it("predicts AIV circumferential shell modes in 500-2500 Hz and proves thicker walls extend Dirlik life", () => {
    const engine = new ShellPsdEngine();
    const modes = evaluateCylinderShellModesTs({
      outerDiameterMm: 508, wallThicknessMm: 9.53, unsupportedLengthM: 2.2,
      youngsModulusPa: 200e9, poissonsRatio: 0.3, densityKgM3: 7850,
    });
    expect(modes.dOverT).toBeCloseTo(53.3, 1);
    expect(modes.aivBandModeCount).toBeGreaterThanOrEqual(4);

    const thin = engine.evaluateAivJunctionPsd({
      outerDiameterMm: 508, wallThicknessMm: 9.53, unsupportedLengthM: 2.2,
      soundPowerPwlDb: 164, gasDensityKgM3: 14, speedOfSoundMs: 420,
      dampingRatio: 0.015, weldClass: "F2", scf: 1.6, exposureHours: 24,
    });
    const thick = evaluateAivJunctionPsdTs({
      outerDiameterMm: 508, wallThicknessMm: 19.05, unsupportedLengthM: 2.2,
      soundPowerPwlDb: 164, gasDensityKgM3: 14, speedOfSoundMs: 420,
      dampingRatio: 0.015, weldClass: "F2", scf: 1.6, exposureHours: 24,
    });
    expect(thick.psdFatigue.rmsStressMpa).toBeLessThan(thin.psdFatigue.rmsStressMpa * 0.65);
    expect(thick.psdFatigue.dirlikLifeHours).toBeGreaterThan(thin.psdFatigue.dirlikLifeHours * 3);
  });

  it("extrapolates exact IIW / DNV-RP-C203 linear and quadratic weld-toe hot-spot stresses", () => {
    const lin = extrapolateHotspotStressTs({ sigma04tMpa: 104, sigma10tMpa: 80 });
    expect(lin.linearHotspotMpa).toBeCloseTo(120, 0);

    const quad = extrapolateHotspotStressTs({
      sigma04tMpa: 168, sigma10tMpa: 150, sigma09tMpa: 150.5, sigma14tMpa: 158,
    });
    expect(quad.quadraticHotspotMpa).toBeCloseTo(200, 0);
  });
});
