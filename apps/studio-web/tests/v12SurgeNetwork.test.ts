import { solveBranchedSurgeNetworkTs, SurgeNetworkClient } from "@g3d/solver-fea";
import { describe, expect, it } from "vitest";

describe("Vertical 1 (V1.2) — Branched 3D Surge Network MOC, DVCM, Pump Trip & Surge Vessel", () => {
  it("matches exact analytical T = 2/3 wave transmission across a 3-way equal-diameter tee", () => {
    const client = new SurgeNetworkClient();
    const out = client.solveSurgeNetworkFastTs({
      fluidDensityKgM3: 1000,
      fluidBulkModulusPa: 2.15e9,
      pipeYoungsModulusPa: 200e9,
      vaporPressurePa: 2339,
      initialRefPressurePa: 10e5,
      simulationTimeS: 0.35,
      minReachesShortestPipe: 10,
      enableDvcm: false,
      nodes: [
        { id: "Res0", positionM: [0, 0, 0], kind: "reservoir", reservoirPressurePa: 10e5, reservoirStepPressurePa: 10e5 },
        { id: "Tee1", positionM: [200, 0, 0], kind: "junction" },
        { id: "Res2", positionM: [600, 0, 0], kind: "reservoir", reservoirPressurePa: 10e5 },
        { id: "Res3", positionM: [200, 0, 400], kind: "reservoir", reservoirPressurePa: 10e5 },
      ],
      pipes: [
        { id: "P0", startNode: 0, endNode: 1, innerDiameterMm: 250, wallThicknessMm: 10, lengthOverrideM: 200, darcyFriction: 0, initialFlowM3s: 0, waveSpeedOverrideMs: 1000 },
        { id: "P1", startNode: 1, endNode: 2, innerDiameterMm: 250, wallThicknessMm: 10, lengthOverrideM: 400, darcyFriction: 0, initialFlowM3s: 0, waveSpeedOverrideMs: 1000 },
        { id: "P2", startNode: 1, endNode: 3, innerDiameterMm: 250, wallThicknessMm: 10, lengthOverrideM: 400, darcyFriction: 0, initialFlowM3s: 0, waveSpeedOverrideMs: 1000 },
      ],
    });

    const sample = out.history.find((s) => s.timeS >= 0.27 && s.timeS <= 0.32)!;
    const pTeeBar = sample.nodePressuresPa[1] / 1e5;
    expect(pTeeBar).toBeCloseTo(10 + (2 / 3) * 10, 1);
  });

  it("captures DVCM vapor column separation and proves gas-charged surge vessel cuts peak spike >35%", () => {
    const bareCfg = {
      fluidDensityKgM3: 1000, fluidBulkModulusPa: 2.15e9, pipeYoungsModulusPa: 200e9,
      vaporPressurePa: 2339, initialRefPressurePa: 3e5, simulationTimeS: 3.0,
      minReachesShortestPipe: 8, enableDvcm: true,
      nodes: [
        { id: "Res", positionM: [0, 0, 0] as [number, number, number], kind: "reservoir" as const, reservoirPressurePa: 3e5 },
        { id: "Mid", positionM: [290, 0, 0] as [number, number, number], kind: "junction" as const },
        { id: "Val", positionM: [300, 0, 0] as [number, number, number], kind: "valve" as const, valve: { downstreamPressurePa: 0, closeStartS: 0, closeDurationS: 0.15 } },
      ],
      pipes: [
        { id: "P1", startNode: 0, endNode: 1, innerDiameterMm: 250, wallThicknessMm: 10, lengthOverrideM: 290, darcyFriction: 0.015, initialFlowM3s: 0.11, waveSpeedOverrideMs: 1100 },
        { id: "P2", startNode: 1, endNode: 2, innerDiameterMm: 250, wallThicknessMm: 10, lengthOverrideM: 10, darcyFriction: 0.015, initialFlowM3s: 0.11, waveSpeedOverrideMs: 1100 },
      ],
    };

    const bare = solveBranchedSurgeNetworkTs(bareCfg);
    expect(bare.cavitationOccurred).toBe(true);
    expect(bare.maxVaporCavityLiters).toBeGreaterThan(0.1);

    const protectedRes = solveBranchedSurgeNetworkTs({
      ...bareCfg,
      nodes: [
        bareCfg.nodes[0],
        { id: "Mid", positionM: [290, 0, 0], kind: "surge_vessel", surgeVessel: { initialGasVolumeM3: 1.2, polytropicExponent: 1.2, orificeLossCoeff: 25 } },
        bareCfg.nodes[2],
      ],
    });
    expect(protectedRes.peakPressurePa).toBeLessThan(bare.peakPressurePa * 0.65);
  });

  it("shows higher pump flywheel inertia softens pump-trip downsurge drop", () => {
    const runPump = (inertiaKgM2: number) =>
      solveBranchedSurgeNetworkTs({
        fluidDensityKgM3: 1000, fluidBulkModulusPa: 2.15e9, pipeYoungsModulusPa: 200e9,
        vaporPressurePa: 2339, initialRefPressurePa: 12e5, simulationTimeS: 3.5,
        minReachesShortestPipe: 10, enableDvcm: true,
        nodes: [
          {
            id: "P1", positionM: [0, 0, 0], kind: "pump_trip",
            pump: { suctionPressurePa: 2e5, ratedHeadM: 100, shutoffHeadM: 125, ratedFlowM3s: 0.12, ratedRpm: 1480, inertiaKgM2, tripTimeS: 0.05, hasCheckValve: true },
          },
          { id: "T1", positionM: [Math.sqrt(500**2-80**2), 80, 0], kind: "reservoir", reservoirPressurePa: 2e5 },
        ],
        pipes: [{ id: "Main", startNode: 0, endNode: 1, innerDiameterMm: 250, wallThicknessMm: 10, lengthOverrideM: 500, darcyFriction: 0.016, initialFlowM3s: 0.12, waveSpeedOverrideMs: 1100 }],
      });

    const lowI = runPump(1.5);
    const highI = runPump(18.0);
    expect(highI.nodeEnvelopes[0].minPressurePa).toBeGreaterThan(lowI.nodeEnvelopes[0].minPressurePa);
  });
});
