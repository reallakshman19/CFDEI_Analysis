import type { FeaResultPayload, VolumeMeshPayload } from "@g3d/core-contracts";
import { evaluateFeaProbeAtTriangle, mat4Invert, packTriIdRgba, unpackTriIdRgba } from "@g3d/viewport-gpu";
import { describe, expect, it } from "vitest";

describe("GPU FEA Cursor Stress Probing", () => {
  it("packs and unpacks 32-bit triangle IDs losslessly", () => {
    expect(unpackTriIdRgba(0, 0, 0, 0)).toBeNull();
    for (const triIdx of [0, 1, 255, 65535, 1_000_000, 16_777_215]) {
      const [r, g, b, a] = packTriIdRgba(triIdx);
      expect(unpackTriIdRgba(r, g, b, a)).toBe(triIdx);
    }
  });

  it("inverts 4x4 matrices accurately and rejects singular matrices", () => {
    const m = new Float32Array([2,0,0,0, 0,3,0,0, 0,0,4,0, 5,-2,7,1]);
    const inv = mat4Invert(m)!;
    for (let c = 0; c < 4; c += 1) {
      for (let r = 0; r < 4; r += 1) {
        let dot = 0;
        for (let k = 0; k < 4; k += 1) dot += m[k * 4 + r] * inv[c * 4 + k];
        expect(dot).toBeCloseTo(r === c ? 1 : 0, 6);
      }
    }
    expect(mat4Invert(new Float32Array(16))).toBeNull();
  });

  it("interpolates exact MPa, mm, Safety Factor & deformed world coords at the hit point", () => {
    const mesh: VolumeMeshPayload = {
      nodeCoordsF64: new Float64Array([0, 0, 0, 2, 0, 0, 0, 2, 0]),
      elementConn: new Int32Array([0, 1, 2, 0]), elementType: "tet4",
      boundaryTriIndices: new Uint32Array([0, 1, 2]), boundaryTriToElement: new Uint32Array([42]),
      elementQuality: new Float32Array(43).fill(0.88), physicalGroups: [],
      qualityStats: { elementCount: 1, nodeCount: 3, minScaledJacobian: 0.88, maxAspectRatio: 1.2, invertedElementCount: 0 },
    };
    const result: FeaResultPayload = {
      studyId: "probe", solverUsed: "rust_faer_cholesky", dofCount: 9, solveTimeMs: 1,
      nodalDisplacementF32: new Float32Array([0, 0, 0.001, 0, 0, 0.003, 0, 0, 0.005]),
      nodalVonMisesPaF32: new Float32Array([100e6, 200e6, 400e6]),
      nodalSafetyFactorF32: new Float32Array([4.0, 2.0, 1.0]),
      maxDisplacementM: 0.005, maxVonMisesPa: 400e6, minSafetyFactor: 1.0, reactionForceN: [0, 0, 0], warnings: [],
    };
    const hit = evaluateFeaProbeAtTriangle(0, [0.5, 0.5, 10], [0, 0, -1], mesh, result, 100)!;
    expect(hit.elementId).toBe(42);
    expect(hit.vonMisesPa).toBeCloseTo(200e6, -1);
    expect(hit.displacementMagM).toBeCloseTo(0.0025, 6);
    expect(hit.worldPos[2]).toBeCloseTo(0.25, 5);
    expect(hit.safetyFactor).toBeCloseTo(2.75, 5);
    expect(evaluateFeaProbeAtTriangle(99, [0, 0, 1], [0, 0, -1], mesh, result, 1)).toBeNull();
  });
});
