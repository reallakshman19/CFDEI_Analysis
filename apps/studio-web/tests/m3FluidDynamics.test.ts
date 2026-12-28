import {
  evaluatePipeSpanModalTs,
  FluidDynamicsEngine,
  solveAcousticTmmTs,
  solveModalTransientTs,
  solveWaterHammerMocTs,
} from "@g3d/solver-fea";
import { describe, expect, it } from "vitest";

describe("M3 — 1D Acoustic TMM, Water Hammer MOC, Timoshenko Pipe Beams & Newmark-Beta", () => {
  it("matches exact quarter-wave organ-pipe acoustic resonances (c/4L, 3c/4L) and shows snubber attenuation", () => {
    const bare = solveAcousticTmmTs({
      fluidDensityKgM3: 20,
      speedOfSoundMs: 400,
      linePressurePa: 30e5,
      sourceFlowAmplitudeM3S: 0.01,
      outletBc: "open",
      elements: [{ kind: "pipe", lengthM: 10, innerDiameterMm: 200, dampingFactor: 0.01 }],
      freqMinHz: 2,
      freqMaxHz: 60,
      numFreqSteps: 580,
    });
    expect(bare.acousticModesHz.length).toBeGreaterThanOrEqual(3);
    expect(bare.acousticModesHz[0]).toBeCloseTo(10.0, 0);
    expect(bare.acousticModesHz[1]).toBeCloseTo(30.0, 0);
    expect(bare.acousticModesHz[2]).toBeCloseTo(50.0, 0);

    // Adding an inlet snubber bottle + orifice plate dramatically lowers peak pulsation
    const damped = solveAcousticTmmTs({
      fluidDensityKgM3: 20,
      speedOfSoundMs: 400,
      linePressurePa: 30e5,
      sourceFlowAmplitudeM3S: 0.01,
      outletBc: "open",
      elements: [
        { kind: "volume_bottle", volumeM3: 0.5 },
        { kind: "orifice", resistancePaSM3: 2e5 },
        { kind: "pipe", lengthM: 10, innerDiameterMm: 200, dampingFactor: 0.01 },
      ],
      freqMinHz: 2,
      freqMaxHz: 60,
      numFreqSteps: 300,
    });
    expect(damped.peakPulsationPpPa).toBeLessThan(bare.peakPulsationPpPa * 0.5);
  });

  it("matches exact Joukowsky water hammer pressure rise and flags vapor cavitation on rapid slam", () => {
    const engine = new FluidDynamicsEngine();
    const res = engine.solveWaterHammerMoc({
      pipeLengthM: 500,
      innerDiameterMm: 250,
      wallThicknessMm: 10,
      pipeYoungsModulusPa: 200e9,
      fluidDensityKgM3: 1000,
      fluidBulkModulusPa: 2.15e9,
      waveSpeedOverrideMs: 1200,
      darcyFriction: 0,
      reservoirPressurePa: 5e5,
      initialVelocityMs: 2.0,
      valveClosureTimeS: 0.1, // < 2*500/1200 = 0.833 s
      simulationTimeS: 2.0,
      numReaches: 25,
      vaporPressurePa: 2339,
    });

    expect(res.joukowskySurgePa).toBeCloseTo(2.4e6, -2);
    expect(res.peakPressurePa).toBeCloseTo(2.9e6, -4);
    expect(res.cavitationOccurred).toBe(true); // Reflection drop 5 - 24 bar hits vapor floor

    // Slow closure (tc >> 2L/a) stays well below Joukowsky ceiling
    const slow = solveWaterHammerMocTs({
      pipeLengthM: 500, innerDiameterMm: 250, wallThicknessMm: 10,
      pipeYoungsModulusPa: 200e9, fluidDensityKgM3: 1000, fluidBulkModulusPa: 2.15e9,
      waveSpeedOverrideMs: 1200, darcyFriction: 0.015, reservoirPressurePa: 12e5,
      initialVelocityMs: 2.0, valveClosureTimeS: 4.0, simulationTimeS: 6.0, numReaches: 20,
    });
    expect(slow.peakPressurePa).toBeLessThan(12e5 + 0.5 * res.joukowskySurgePa);
  });

  it("integrates modal transient Newmark-beta to exact analytical step DAF = 2.0", () => {
    const out = solveModalTransientTs({
      modes: [{ frequencyHz: 10, dampingRatio: 0, modalMassKg: 1, forceParticipation: 1, dispScale: 1, stressScalePa: 1e8 }],
      dtS: 0.0005,
      forceHistoryN: new Array(400).fill(1000),
    });
    expect(out.dynamicAmplificationFactor).toBeCloseTo(2.0, 1);
  });

  it("computes fluid-filled Timoshenko pipe beam modes and ASME B31.3 elbow flexibility/SIFs", () => {
    const empty = evaluatePipeSpanModalTs({
      spanLengthM: 4.0, outerDiameterMm: 168.3, wallThicknessMm: 7.11, bendRadiusM: 0.2286,
      youngsModulusPa: 200e9, poissonsRatio: 0.3, metalDensityKgM3: 7850, fluidDensityKgM3: 0, boundaryType: "cantilever",
    });
    const filled = evaluatePipeSpanModalTs({
      spanLengthM: 4.0, outerDiameterMm: 168.3, wallThicknessMm: 7.11, bendRadiusM: 0.2286,
      youngsModulusPa: 200e9, poissonsRatio: 0.3, metalDensityKgM3: 7850, fluidDensityKgM3: 1000, boundaryType: "cantilever",
    });

    // Fluid added mass must lower natural frequency meaningfully
    expect(filled.mode1Hz).toBeLessThan(empty.mode1Hz * 0.85);
    expect(filled.fluidMassRatio).toBeGreaterThan(0.3);
    expect(filled.b313FlexibilityK).toBeGreaterThan(4.0);
    expect(filled.b313SifInPlane).toBeGreaterThan(1.5);
  });
});
