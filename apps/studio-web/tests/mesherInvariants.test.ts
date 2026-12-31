import {
  auditQuadShellQuality,
  auditTetrahedralQuality,
  compactQuadMeshAndBuildPayload,
  descendantBoundaryTags,
  extractBoundarySkin,
  extractQuadShellSkin,
  healCurvedTet10Elements,
  nativeFaceHistory,
  planLocalRefinementFields,
  regionHistoryCandidates,
  requireHistorySelection,
  resolveMeshSizesFromBounds,
} from "@g3d/mesher-gmsh";
import { describe, expect, it } from "vitest";

describe("Mesher Invariants & LAFEA Falsifiers", () => {
  it("tracks exact OCC fragment face descendants and rejects outside-boundary claims", () => {
    const history = nativeFaceHistory([1, 2], [[[2, 10], [2, 11]], [[2, 12]]]);
    expect(descendantBoundaryTags([1], history, new Set([10, 11, 12, 13]))).toEqual([10, 11]);
    expect(() => descendantBoundaryTags([1], history, new Set([10]))).toThrow(/outside original material boundary/i);
  });

  it("prevents geometric matching from overriding complete native fragment history", () => {
    const history = nativeFaceHistory([1], [[[2, 10], [2, 11]]]);
    const plan = regionHistoryCandidates([1], history, new Set([10, 11, 12]));
    expect(plan.mode).toBe("native-fragment-history");
    expect(requireHistorySelection(plan, [10, 11])).toEqual([10, 11]);
    expect(() => requireHistorySelection(plan, [10, 12])).toThrow(/omits known native descendants/i);
    expect(() => requireHistorySelection(plan, [10, 11, 12])).toThrow(/changes complete native history/i);
  });

  it("scores a regular tetrahedron at ~1.0 quality and detects inverted tetrahedra", () => {
    const coords = new Float64Array([1, 1, 1, 1, -1, -1, -1, 1, -1, -1, -1, 1]);
    const good = auditTetrahedralQuality(coords, new Int32Array([0, 2, 1, 3]), "tet4");
    expect(good.qualityStats.invertedElementCount).toBe(0);
    expect(good.qualityStats.minScaledJacobian).toBeCloseTo(1.0, 5);
    const inverted = auditTetrahedralQuality(coords, new Int32Array([0, 1, 2, 3]), "tet4");
    expect(inverted.qualityStats.invertedElementCount).toBe(1);
    expect(inverted.qualityStats.minScaledJacobian).toBeLessThan(0);
  });

  it("extracts only exterior skin faces", () => {
    const skin = extractBoundarySkin(new Int32Array([0, 1, 2, 3, 0, 2, 1, 4]), "tet4");
    expect(skin.boundaryTriIndices.length / 3).toBe(6);
  });

  it("scales mesh sizing monotonically from draft -> standard -> fine", () => {
    const b = [0, 0, 0, 1, 1, 1] as const;
    const d = resolveMeshSizesFromBounds(b, { preset: "draft", elementOrder: 1, curvatureRefinement: true });
    const s = resolveMeshSizesFromBounds(b, { preset: "standard", elementOrder: 1, curvatureRefinement: true });
    const f = resolveMeshSizesFromBounds(b, { preset: "fine", elementOrder: 1, curvatureRefinement: true });
    expect(d.maxSize).toBeGreaterThan(s.maxSize);
    expect(s.maxSize).toBeGreaterThan(f.maxSize);
  });

  it("enforces defeatureBelowM floor without exceeding custom maxSize and plans local refinement fields", () => {
    const b = [0, 0, 0, 1, 1, 1] as const;
    const custom = resolveMeshSizesFromBounds(b, {
      preset: "custom",
      elementOrder: 2,
      curvatureRefinement: true,
      maxElementSizeM: 0.08,
      minElementSizeM: 0.005,
      defeatureBelowM: 0.015,
    });
    expect(custom.maxSize).toBeCloseTo(0.08, 8);
    expect(custom.minSize).toBeCloseTo(0.015, 8);

    const fields = planLocalRefinementFields(
      [{ id: "z1", target: { nodeId: "n1", kind: "face", entityId: 4 }, sizeM: 0.006 }],
      new Map([["z1", [4]]]),
      0.08,
      Math.sqrt(3),
      1.25
    );
    expect(fields.length).toBe(1);
    expect(fields[0].sizeMin).toBeCloseTo(0.006, 6);
    expect(fields[0].distMax).toBeGreaterThan(fields[0].distMin);
  });

  it("detects curved TET10 Gauss-point inversion and progressively relaxes midside curvature", () => {
    // 10-node unit reference-like regular tet with midside nodes at linear midpoints first
    const corners = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    const edges: Array<[number, number]> = [[0, 1], [1, 2], [2, 0], [0, 3], [2, 3], [1, 3]];
    const flatCoords = new Float64Array(30);
    corners.forEach((c, idx) => { flatCoords[idx * 3] = c[0]; flatCoords[idx * 3 + 1] = c[1]; flatCoords[idx * 3 + 2] = c[2]; });
    edges.forEach(([a, b], idx) => {
      const m = (4 + idx) * 3;
      flatCoords[m] = 0.5 * (corners[a][0] + corners[b][0]);
      flatCoords[m + 1] = 0.5 * (corners[a][1] + corners[b][1]);
      flatCoords[m + 2] = 0.5 * (corners[a][2] + corners[b][2]);
    });
    const conn = new Int32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

    const cleanAudit = auditTetrahedralQuality(flatCoords, conn, "tet10");
    expect(cleanAudit.qualityStats.invertedElementCount).toBe(0);
    expect(cleanAudit.qualityStats.minScaledJacobian).toBeGreaterThan(0.5);

    // Push edge 0-1 midside node (#4) strongly inward into the tetrahedron to fold Gauss Jacobian <= 0
    const warpedCoords = new Float64Array(flatCoords);
    warpedCoords[4 * 3 + 0] = 0.5;
    warpedCoords[4 * 3 + 1] = 0.45;
    warpedCoords[4 * 3 + 2] = 0.45;

    const badAudit = auditTetrahedralQuality(warpedCoords, conn, "tet10");
    expect(badAudit.qualityStats.invertedElementCount).toBe(1);
    expect(badAudit.qualityStats.minScaledJacobian).toBeLessThan(0);

    const healStats = healCurvedTet10Elements(warpedCoords, conn);
    expect(healStats.healedElems).toBeGreaterThanOrEqual(1);
    expect(healStats.preservedCurveElems).toBeGreaterThanOrEqual(1);
    const healedAudit = auditTetrahedralQuality(warpedCoords, conn, "tet10");
    expect(healedAudit.qualityStats.invertedElementCount).toBe(0);
    expect(healedAudit.qualityStats.minScaledJacobian).toBeGreaterThan(0.02);
  });

  it("audits, extracts skin triangles, and compacts Quad4 MITC4 shell meshes", () => {
    // 5 raw points where node #4 is an unused orphan vertex
    const rawCoords = new Float64Array([
      0, 0, 0,
      1, 0, 0,
      1, 2, 0,
      0, 2, 0,
      9, 9, 9,
    ]);
    const payload = compactQuadMeshAndBuildPayload(
      rawCoords,
      [0, 1, 2, 3],
      [{ tag: 101, name: "face_1", quads: [0, 1, 2, 3] }],
      0.012
    );
    expect(payload.elementType).toBe("quad4");
    expect(payload.shellThicknessM).toBeCloseTo(0.012, 6);
    expect(payload.qualityStats.nodeCount).toBe(4);
    expect(payload.qualityStats.invertedElementCount).toBe(0);
    expect(payload.qualityStats.minScaledJacobian).toBeCloseTo(1.0, 5);
    expect(payload.qualityStats.maxAspectRatio).toBeCloseTo(2.0, 5);
    expect(payload.boundaryTriIndices.length).toBe(6);
    expect(extractQuadShellSkin(payload.elementConn).boundaryTriToElement).toEqual(new Uint32Array([0, 0]));

    const bowtie = auditQuadShellQuality(rawCoords, new Int32Array([0, 1, 3, 2]));
    expect(bowtie.qualityStats.invertedElementCount).toBe(1);
  });
});
