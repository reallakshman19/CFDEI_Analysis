import type { FeaResultPayload, VolumeMeshPayload } from "@g3d/core-contracts";
import {
  BcGlyphLayer,
  CadMeshLayer,
  extractFeaHotspots,
  FeaRenderLayer,
  getStandardViewVectors,
  projectFeaHotspots,
} from "@g3d/viewport-gpu";
import { describe, expect, it } from "vitest";

describe("Phase A Three.js CAD/CAE Viewport Modules", () => {
  it("provides exact orthonormal standard engineering view presets", () => {
    for (const preset of ["iso", "front", "back", "left", "right", "top", "bottom"] as const) {
      const { dir, up } = getStandardViewVectors(preset);
      expect(Math.hypot(dir[0], dir[1], dir[2])).toBeCloseTo(1.0, 6);
      expect(Math.hypot(up[0], up[1], up[2])).toBeCloseTo(1.0, 6);
      const crossLen = Math.hypot(
        dir[1] * up[2] - dir[2] * up[1],
        dir[2] * up[0] - dir[0] * up[2],
        dir[0] * up[1] - dir[1] * up[0]
      );
      expect(crossLen).toBeGreaterThan(0.5);
    }
  });

  it("extracts exact Min/Max FEA hotspots and projects deformed positions with clip culling", () => {
    const mesh: VolumeMeshPayload = {
      nodeCoordsF64: new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      elementConn: new Int32Array([0, 1, 2, 0]),
      elementType: "tet4",
      boundaryTriIndices: new Uint32Array([0, 1, 2]),
      boundaryTriToElement: new Uint32Array([0]),
      elementQuality: new Float32Array([0.9]),
      physicalGroups: [],
      qualityStats: { elementCount: 1, nodeCount: 3, minScaledJacobian: 0.9, maxAspectRatio: 1.1, invertedElementCount: 0 },
    };
    const result: FeaResultPayload = {
      studyId: "hs_test",
      solverUsed: "rust_faer_cholesky",
      dofCount: 9,
      solveTimeMs: 1,
      nodalDisplacementF32: new Float32Array([0, 0, 0, 0, 0.002, 0, 0, 0, 0]),
      nodalVonMisesPaF32: new Float32Array([15e6, 240e6, 80e6]),
      nodalSafetyFactorF32: new Float32Array([16.0, 1.04, 3.1]),
      maxDisplacementM: 0.002,
      maxVonMisesPa: 240e6,
      minSafetyFactor: 1.04,
      reactionForceN: [0, 0, 0],
      warnings: [],
    };

    const pair = extractFeaHotspots(mesh, result, "von_mises")!;
    expect(pair.max.nodeIndex).toBe(1);
    expect(pair.max.value).toBeCloseTo(240e6, -1);
    expect(pair.min.nodeIndex).toBe(0);
    expect(pair.min.value).toBeCloseTo(15e6, -1);

    const idVp = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const proj = projectFeaHotspots(pair, idVp, 1000, 600, 100, { enabled: false, normal: [0, 1, 0], offset: 0 });
    expect(proj[0].kind).toBe("max");
    expect(proj[0].visible).toBe(true);
    expect(proj[0].cssY).toBeCloseTo(240, 2);
  });

  it("builds face centroids/normals and populates 3D BC/load glyphs cleanly", () => {
    const cad = new CadMeshLayer();
    cad.upsertMesh(
      "box_1",
      {
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
        faceGroupIds: new Uint32Array([1, 1]),
      },
      { transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] } }
    );

    const lookup = cad.buildFaceLookup();
    const f1 = lookup.get("box_1:1");
    expect(f1).toBeDefined();
    expect(f1!.centroid[0]).toBeCloseTo(0.5, 5);
    expect(f1!.centroid[1]).toBeCloseTo(0.5, 5);
    expect(f1!.normal[2]).toBeCloseTo(1.0, 5);

    const glyphs = new BcGlyphLayer();
    glyphs.sync({
      constraints: [{ id: "c1", kind: "fixed", targets: [{ nodeId: "box_1", kind: "face", entityId: 1 }] }],
      loads: [{ id: "l1", kind: "force", targets: [{ nodeId: "box_1", kind: "face", entityId: 1 }], vectorN: [0, -100, 0] }],
      faceLookup: lookup,
      modelRadiusM: 1.0,
    });
    expect(glyphs.root.children.length).toBe(2);
    glyphs.dispose();
    cad.dispose();
  });

  it("mounts solid volumetric slice cap triangles and probes them accurately", () => {
    const fea = new FeaRenderLayer();
    const mesh: VolumeMeshPayload = {
      nodeCoordsF64: new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      elementConn: new Int32Array([0, 1, 2, 0]),
      elementType: "tet4",
      boundaryTriIndices: new Uint32Array([0, 1, 2]),
      boundaryTriToElement: new Uint32Array([0]),
      elementQuality: new Float32Array([0.92]),
      physicalGroups: [],
      qualityStats: { elementCount: 1, nodeCount: 3, minScaledJacobian: 0.92, maxAspectRatio: 1.1, invertedElementCount: 0 },
    };
    const result: FeaResultPayload = {
      studyId: "slice_test",
      solverUsed: "rust_faer_cholesky",
      dofCount: 9,
      solveTimeMs: 1,
      nodalDisplacementF32: new Float32Array(9),
      nodalVonMisesPaF32: new Float32Array([100e6, 100e6, 100e6]),
      nodalSafetyFactorF32: new Float32Array([2.5, 2.5, 2.5]),
      maxDisplacementM: 0,
      maxVonMisesPa: 100e6,
      minSafetyFactor: 2.5,
      reactionForceN: [0, 0, 0],
      warnings: [],
    };
    fea.setResult(mesh, result, {
      field: "von_mises", minVal: 0, maxVal: 100e6, deformScale: 1,
      isoBands: 10, yieldThresholdPa: 0, invertColormap: false, showUndeformedEdges: true,
    });
    fea.setClipPlane({ enabled: true, normal: [0, 0, 1], offset: 0.5 });
    fea.setVolumetricSliceCap({
      basePositionsF32: new Float32Array([0, 0, 0.5, 2, 0, 0.5, 0, 2, 0.5]),
      displacementsF32: new Float32Array(9),
      scalarsF32: new Float32Array([75e6, 75e6, 75e6]),
      triElementIds: new Uint32Array([7]),
      triangleCount: 1,
      cutAreaM2: 2.0,
      minScalar: 75e6,
      maxScalar: 75e6,
    });

    const hit = fea.probeRay([0.25, 0.25, 5], [0, 0, -1]);
    expect(hit).not.toBeNull();
    expect(hit!.elementId).toBe(7);
    expect(hit!.vonMisesPa).toBeCloseTo(75e6, -1);
    fea.dispose();
  });
});
