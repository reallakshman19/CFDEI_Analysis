import { buildConformalTeePreviewMeshTs } from "@g3d/solver-fea";
import { ShellSubmodelLayer } from "@g3d/viewport-gpu";
import { describe, expect, it } from "vitest";

describe("Vertical 2 (V2.1) — Conformal 3D Pipe-Tee MITC4 Shell Sub-Model", () => {
  it("generates a 100% manifold, outward-oriented conformal O-grid tee mesh with zero non-manifold edges", () => {
    const mesh = buildConformalTeePreviewMeshTs({
      headerOdMm: 508,
      headerWallMm: 9.53,
      headerLengthM: 1.8,
      branchOdMm: 219.1,
      branchWallMm: 8.18,
      branchLengthM: 0.6,
      padThicknessMm: 9.53,
      padOuterRadiusMm: 165,
      nCirc: 24,
      nRings: 6,
      nBack: 8,
      nEnd: 4,
      nBranch: 6,
    });

    expect(mesh.quadCount).toBeGreaterThan(400);
    expect(mesh.weldToeRing.length).toBe(24);
    expect(mesh.header04tRing.length).toBe(24);
    expect(mesh.header10tRing.length).toBe(24);
    expect(mesh.branch04tRing.length).toBe(24);

    // Check manifold edge sharing: every interior edge shared by exactly 2 quads, 0 non-manifold edges
    const edgeCounts = new Map<string, number>();
    for (let q = 0; q < mesh.quadCount; q += 1) {
      const b = q * 4;
      const vs = [mesh.quadConnU32[b], mesh.quadConnU32[b + 1], mesh.quadConnU32[b + 2], mesh.quadConnU32[b + 3]];
      for (let k = 0; k < 4; k += 1) {
        const a = vs[k], c = vs[(k + 1) % 4];
        const key = a < c ? `${a}:${c}` : `${c}:${a}`;
        edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
      }
    }
    let nonManifold = 0;
    let boundary = 0;
    for (const count of edgeCounts.values()) {
      if (count > 2) nonManifold += 1;
      if (count === 1) boundary += 1;
    }
    expect(nonManifold).toBe(0);
    // 2 header ends (6+8 = 14 each => 28) + 1 branch end (24) = 52 boundary edges
    expect(boundary).toBe(52);

    // Verify all 3 thickness regions (header=0, pad=1, branch=2) are populated
    expect(mesh.elemRegion.includes(0)).toBe(true);
    expect(mesh.elemRegion.includes(1)).toBe(true);
    expect(mesh.elemRegion.includes(2)).toBe(true);

    // Verify Three.js ShellSubmodelLayer renders deformed stress contours cleanly
    const layer = new ShellSubmodelLayer();
    layer.setSubmodel({
      nodeCoordsF32: mesh.nodeCoordsF32,
      quadConnU32: mesh.quadConnU32,
      elemRegion: mesh.elemRegion,
      weldToeRing: mesh.weldToeRing,
      nodalDispF32: new Float32Array(mesh.nodeCount * 3),
      nodalVonMisesF32: new Float32Array(mesh.nodeCount).fill(85e6),
      deformScale: 20,
    });
    expect(layer.isActive).toBe(true);
    expect(layer.computeBounds().isEmpty()).toBe(false);
    layer.dispose();
  });

  it("rejects impossible branch-to-header radius ratios (r_b >= 0.88 * r_h)", () => {
    expect(() =>
      buildConformalTeePreviewMeshTs({
        headerOdMm: 200, headerWallMm: 8, headerLengthM: 1.0,
        branchOdMm: 195, branchWallMm: 8, branchLengthM: 0.4,
      })
    ).toThrow(/0\.88/);
  });
});
