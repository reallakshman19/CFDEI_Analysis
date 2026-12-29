import { API_610_TABLE_5, evaluateEquipmentNozzleLoad } from "@g3d/core-contracts";
import {
  AcousticNetworkClient,
  computeB313FactorsTs,
  evalSuter4QuadrantTs,
  parseCaesarCiiText,
  solveBranchedSurgeNetworkTs,
  solveNonlinearPipeStressTs,
} from "@g3d/solver-fea";
import { describe, expect, it } from "vitest";

describe("Item 3 (P3.1) — Vertical 1 Industrial Solver Depth", () => {
  it("evaluates API 610 Table 5, NEMA SM23, and API 617 (1.85x NEMA) equipment nozzle qualifications", () => {
    expect(API_610_TABLE_5.length).toBeGreaterThanOrEqual(9);

    // 8" API 610 pump nozzle: F_R allow = 6910 N, M_R allow = 4710 N*m -> small loads pass, huge loads fail
    const pass610 = evaluateEquipmentNozzleLoad("API_610", "8\"", [1500, 1800, 1000], [800, 500, 600]);
    expect(pass610.passes).toBe(true);
    expect(pass610.utilizationRatio).toBeLessThan(1.0);

    const fail610 = evaluateEquipmentNozzleLoad("API_610", "8", [18000, 12000, 8000], [12000, 6000, 8000]);
    expect(fail610.passes).toBe(false);
    expect(fail610.utilizationRatio).toBeGreaterThan(1.5);

    // API 617 allows exactly 1.85x NEMA SM23 on the same nozzle loads
    const nema = evaluateEquipmentNozzleLoad("NEMA_SM23", "10", [5000, 4000, 3000], [4500, 3000, 2000]);
    const api617 = evaluateEquipmentNozzleLoad("API_617", "10", [5000, 4000, 3000], [4500, 3000, 2000]);
    expect(nema.utilizationRatio / api617.utilizationRatio).toBeCloseTo(1.85, 1);
  });

  it("executes API 618 Design Approach 3 variable-speed RPM sweep and detects resonance coincidence", () => {
    const client = new AcousticNetworkClient();
    const sweep = client.solveApi618SpeedSweepFastTs({
      network: {
        fluidDensityKgM3: 20, speedOfSoundMs: 400, linePressurePa: 30e5,
        nodes: [
          { id: "Comp", positionM: [0, 0, 0], bcKind: "internal" },
          { id: "Scrubber", positionM: [10, 0, 0], bcKind: "open" },
        ],
        pipes: [{ id: "Main", startNode: 0, endNode: 1, innerDiameterMm: 200, dampingFactor: 0.01 }],
        sources: [], freqMinHz: 5, freqMaxHz: 60, numFreqSteps: 20,
      },
      compressor: {
        rpm: 600, boreMm: 220, strokeMm: 160, rodDiameterMm: 55, conrodLengthMm: 480,
        doubleActing: false, clearanceFraction: 0.12, pressureRatio: 2.5, gamma: 1.3,
        throwPhasesDeg: [0], maxHarmonicOrder: 4,
      },
      injectionNodeIndex: 0,
      rpmMin: 480,
      rpmMax: 720,
      numRpmSteps: 24,
    });

    expect(sweep.sweep.length).toBe(25);
    expect(Math.abs(sweep.worstRpm - 600)).toBeLessThanOrEqual(20);
    expect(sweep.worstPulsationPct).toBeGreaterThan(2.0);
  });

  it("models 4-quadrant Suter unchecked pump reverse runaway, air vacuum breaker & PRV peak shaving", () => {
    const [h1, t1] = evalSuter4QuadrantTs(1.0, 1.0);
    expect(h1).toBeCloseTo(1.0, 6);
    expect(t1).toBeCloseTo(1.0, 6);

    const suterRun = solveBranchedSurgeNetworkTs({
      fluidDensityKgM3: 1000, fluidBulkModulusPa: 2.15e9, pipeYoungsModulusPa: 200e9,
      vaporPressurePa: 2339, initialRefPressurePa: 10e5, simulationTimeS: 3.5,
      minReachesShortestPipe: 6, enableDvcm: true,
      nodes: [
        {
          id: "Pump", positionM: [0, 0, 0], kind: "pump_trip",
          pump: {
            suctionPressurePa: 1.5e5, ratedHeadM: 90, shutoffHeadM: 115, ratedFlowM3s: 0.12,
            ratedRpm: 1480, inertiaKgM2: 1.2, tripTimeS: 0.05, hasCheckValve: false, useSuter4Quadrant: true,
          },
        },
        { id: "Tank", positionM: [Math.sqrt(300**2-80**2), 80, 0], kind: "reservoir", reservoirPressurePa: 2e5 },
      ],
      pipes: [{ id: "Main", startNode: 0, endNode: 1, innerDiameterMm: 250, wallThicknessMm: 10, lengthOverrideM: 300, darcyFriction: 0.015, initialFlowM3s: 0.12, waveSpeedOverrideMs: 1100 }],
    });
    const minRatio = Math.min(...suterRun.history.map((h) => h.pumpSpeedRatio));
    expect(minRatio).toBeLessThan(0);

    // PRV shaves positive valve-slam spike cleanly
    const runSlam = (usePrv: boolean) =>
      solveBranchedSurgeNetworkTs({
        fluidDensityKgM3: 1000, fluidBulkModulusPa: 2.15e9, pipeYoungsModulusPa: 200e9,
        vaporPressurePa: 2339, initialRefPressurePa: 6e5, simulationTimeS: 1.8,
        minReachesShortestPipe: 6, enableDvcm: true,
        nodes: [
          { id: "Res", positionM: [0, 0, 0], kind: "reservoir", reservoirPressurePa: 6e5 },
          {
            id: "Prot", positionM: [230, 0, 0], kind: usePrv ? "relief_valve" : "junction",
            reliefValve: usePrv ? { setPressurePa: 11e5, fullOpenPressurePa: 13e5, fullOpenFlowM3s: 0.12 } : undefined,
          },
          { id: "Val", positionM: [240, 0, 0], kind: "valve", valve: { downstreamPressurePa: 0, closeStartS: 0, closeDurationS: 0.15 } },
        ],
        pipes: [
          { id: "P1", startNode: 0, endNode: 1, innerDiameterMm: 250, wallThicknessMm: 10, lengthOverrideM: 230, darcyFriction: 0.015, initialFlowM3s: 0.11, waveSpeedOverrideMs: 1100 },
          { id: "P2", startNode: 1, endNode: 2, innerDiameterMm: 250, wallThicknessMm: 10, lengthOverrideM: 10, darcyFriction: 0.015, initialFlowM3s: 0.11, waveSpeedOverrideMs: 1100 },
        ],
      });
    expect(runSlam(true).peakPressurePa).toBeLessThan(runSlam(false).peakPressurePa * 0.8);
  });

  it("computes ASME B31J branch flexibility, 6-DOF anchor moments, and parses enhanced CAESAR II .cii cards", () => {
    const b31j = computeB313FactorsTs("unreinforced_tee", 508, 9.53, undefined, undefined, 0, 200e9, 219.1, 8.18);
    expect(b31j.b31jKOb).toBeGreaterThan(3.0);
    expect(b31j.flexibilityK).toBeGreaterThan(2.0);

    const richCii = `
#$ VERSION
  UNITS=SI
#$ ELEMENTS
  10  20  3000  0     0  219.1  8.18  180  25 T2=-60
  20  30  500   0     0  219.1  8.18  180  25 RIGID WT=120
  30  40  600   0     0  219.1  8.18  180  25 REDUCER OD2=168.3
  40  50  0    -2500  0  168.3  7.11  180  25 BEND
#$ RESTRAINT
  10  ANC
  30  +Y  0.0  0.25
  50  ANC
#$ NOZZLES
  10  PUMP_DISCH_N1
`;
    const parsed = parseCaesarCiiText(richCii, "Pump_Discharge.cii");
    expect(parsed.ciiMeta?.rigidElementCount).toBe(1);
    expect(parsed.ciiMeta?.reducerCount).toBe(1);
    expect(parsed.ciiMeta?.nozzleNodes.length).toBe(1);
    expect(parsed.extraThermalScaleCases?.length).toBeGreaterThan(0);

    const solved = solveNonlinearPipeStressTs(parsed);
    expect(solved.susConverged && solved.opeConverged).toBe(true);
    const ancMom = solved.supportReactions[0].opeMomentNm;
    expect(Math.hypot(ancMom[0], ancMom[1], ancMom[2])).toBeGreaterThan(100);
  });
});
