import type { FeaResultPayload, VolumeMeshPayload } from "@g3d/core-contracts";
import {
  computeDeformedPinPosition,
  createPinnedProbeFromHit,
  evaluateFeaProbeAtTriangle,
  exportPinnedProbesCsv,
  projectPinnedProbes,
  projectWorldToCss,
} from "@g3d/viewport-gpu";
import { describe, expect, it } from "vitest";

describe("Pinned FEA Probe Markers & CSV Export", () => {
  const mesh: VolumeMeshPayload = {
    nodeCoordsF64: new Float64Array([0, 0, 0, 2, 0, 0, 0, 2, 0]),
    elementConn: new Int32Array([0, 1, 2, 0]), elementType: "tet4",
    boundaryTriIndices: new Uint32Array([0, 1, 2]), boundaryTriToElement: new Uint32Array([17]),
    elementQuality: new Float32Array(18).fill(0.91), physicalGroups: [],
    qualityStats: { elementCount: 1, nodeCount: 3, minScaledJacobian: 0.91, maxAspectRatio: 1.15, invertedElementCount: 0 },
  };
  const result: FeaResultPayload = {
    studyId: "pin_test", solverUsed: "rust_faer_cholesky", dofCount: 9, solveTimeMs: 1,
    nodalDisplacementF32: new Float32Array([0, 0, 0.001, 0, 0, 0.003, 0, 0, 0.005]),
    nodalVonMisesPaF32: new Float32Array([100e6, 200e6, 400e6]),
    nodalSafetyFactorF32: new Float32Array([4.0, 2.0, 1.0]),
    maxDisplacementM: 0.005, maxVonMisesPa: 400e6, minSafetyFactor: 1.0, reactionForceN: [0, 0, 0], warnings: [],
  };
  const hit = evaluateFeaProbeAtTriangle(0, [0.5, 0.5, 10], [0, 0, -1], mesh, result, 100)!;

  it("tracks Deform Scale dynamically and culls clipped/behind-camera pins", () => {
    const pin = createPinnedProbeFromHit("pin_1", "P1", hit, mesh)!;
    expect(computeDeformedPinPosition(pin, 0)[2]).toBeCloseTo(0, 6);
    expect(computeDeformedPinPosition(pin, 100)[2]).toBeCloseTo(0.25, 5);
    const idVp = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
    const vis = projectPinnedProbes([pin], idVp, 1000, 600, true, 100, { enabled: false, normal: [0, 1, 0], offset: 0 });
    expect(vis[0].visible).toBe(true);
    expect(vis[0].cssX).toBeCloseTo(750, 3);
    const clip = projectPinnedProbes([pin], idVp, 1000, 600, true, 100, { enabled: true, normal: [0, 1, 0], offset: 0.8 });
    expect(clip[0].clipped).toBe(true);
    expect(projectWorldToCss([0.5, 0.5, 0.25], new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,-1]), 1000, 600, true).inFront).toBe(false);
  });

  it("exports RFC 4180 CSV with escaped labels", () => {
    const pin = createPinnedProbeFromHit("pin_1", 'Boss, "Hotspot"', hit, mesh)!;
    const csv = exportPinnedProbesCsv([pin], 100, "Bracket Static");
    expect(csv).toContain('"Boss, ""Hotspot"""');
    expect(csv).toContain(",200.0000,");
  });
});
