import { validateDocument } from "@g3d/core-contracts";
import {
  DynamicsCheckEngine,
  evaluateSbcHarmonicTs,
  evaluateThermowellTs,
  evaluateWeldFatigueTs,
} from "@g3d/solver-fea";
import { describe, expect, it } from "vitest";
import { buildParametricSbcDocument, buildParametricThermowellDocument } from "../src/ui/sbcPresets";

describe("M1 — Local 3D SBC Harmonic Superposition, BS 7608 Fatigue & ASME PTC 19.3 TW", () => {
  it("computes exact BS 7608 Class F / F2 weld S-N cycles and thickness knockdown", () => {
    const resF = evaluateWeldFatigueTs({
      weldClass: "F",
      cyclicStressAmplitudePa: 20e6, // 40 MPa range
      scf: 1.0,
      frequencyHz: 50,
      wallThicknessMm: 12,
      designLifeYears: 20,
    });
    expect(resF.stressRangeMpa).toBeCloseTo(40, 3);
    expect(resF.thicknessFactor).toBe(1);
    expect(resF.allowableCycles).toBeGreaterThan(9.5e6);
    expect(resF.allowableCycles).toBeLessThan(1.05e7);

    // Thicker plate (32 mm > 16 mm) increases effective stress range by (32/16)^0.25 = 1.1892
    const thick = evaluateWeldFatigueTs({
      weldClass: "F",
      cyclicStressAmplitudePa: 20e6,
      scf: 1.0,
      frequencyHz: 50,
      wallThicknessMm: 32,
      designLifeYears: 20,
    });
    expect(thick.thicknessFactor).toBeCloseTo(Math.pow(2, 0.25), 4);
    expect(thick.allowableCycles).toBeLessThan(resF.allowableCycles * 0.65);

    // Very low stress stays infinite life
    const low = evaluateWeldFatigueTs({
      weldClass: "D",
      cyclicStressAmplitudePa: 5e6,
      scf: 1.0,
      frequencyHz: 40,
      wallThicknessMm: 10,
      designLifeYears: 20,
    });
    expect(low.infiniteLife).toBe(true);
    expect(low.passes).toBe(true);
  });

  it("captures SBC harmonic base-excitation resonance peak and proves 2-plane bracing mitigation", () => {
    const engine = new DynamicsCheckEngine();
    const unbraced = engine.evaluateSbcHarmonic({
      branchOdMm: 60.3,
      branchWallMm: 3.91,
      overhangLengthM: 0.42,
      cantileverMassKg: 14,
      bracedTwoPlanes: false,
      weldClass: "F2",
      scf: 1.5,
      mainlineVelocityRmsMmS: 14,
      dampingRatio: 0.02,
      freqMinHz: 5,
      freqMaxHz: 150,
      designLifeYears: 20,
    });
    const braced = evaluateSbcHarmonicTs({
      branchOdMm: 60.3,
      branchWallMm: 3.91,
      overhangLengthM: 0.42,
      cantileverMassKg: 14,
      bracedTwoPlanes: true,
      weldClass: "F2",
      scf: 1.5,
      mainlineVelocityRmsMmS: 14,
      dampingRatio: 0.02,
      freqMinHz: 5,
      freqMaxHz: 150,
      designLifeYears: 20,
    });

    expect(unbraced.frf.length).toBeGreaterThan(80);
    expect(Math.abs(unbraced.peakFrequencyHz - unbraced.naturalFreqHz)).toBeLessThan(2.0);
    expect(braced.naturalFreqHz).toBeGreaterThan(unbraced.naturalFreqHz * 2.5);
    expect(braced.peakRootStressAmpMpa).toBeLessThan(unbraced.peakRootStressAmpMpa * 0.3);
  });

  it("evaluates ASME PTC 19.3 TW thermowell vortex shedding and builds valid 3D OCCT documents", () => {
    const safeTw = evaluateThermowellTs({
      insertionLengthM: 0.14, rootOdMm: 28, tipOdMm: 20, boreIdMm: 6.6,
      youngsModulusPa: 193e9, metalDensityKgM3: 8000, fluidVelocityMs: 12, fluidDensityKgM3: 25, fluidViscosityPaS: 1.5e-5,
    });
    expect(safeTw.passesFrequencyLimit).toBe(true);

    const failTw = evaluateThermowellTs({
      insertionLengthM: 0.38, rootOdMm: 20, tipOdMm: 16, boreIdMm: 6.6,
      youngsModulusPa: 193e9, metalDensityKgM3: 8000, fluidVelocityMs: 18, fluidDensityKgM3: 850, fluidViscosityPaS: 1e-3,
    });
    expect(failTw.passesFrequencyLimit).toBe(false);

    const sbcCad = buildParametricSbcDocument({ branchOdMm: 60.3, overhangLengthM: 0.35 });
    expect(validateDocument(sbcCad.document).ok).toBe(true);
    expect(sbcCad.study.analysisType).toBe("modal");

    const twCad = buildParametricThermowellDocument(0.22, 26, 18);
    expect(validateDocument(twCad.document).ok).toBe(true);
  });
});
