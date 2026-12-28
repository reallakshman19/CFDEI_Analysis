import {
  createDefaultDocument,
  DEFAULT_MATERIAL_ID,
  IDENTITY_TRANSFORM,
  type FeaStudySpec,
  type VolumeMeshPayload,
} from "@g3d/core-contracts";
import { exportCalculixInp, exportParaViewVtu } from "@g3d/exporter-fea";
import { extractBoundarySkin } from "@g3d/mesher-gmsh";
import { describe, expect, it } from "vitest";
import { THIRD_PARTY_LICENCES } from "../src/ui/LicenceNoticeModal";
import { MATERIAL_PRESETS } from "../src/ui/materialLibrary";

describe("Licence Compliance, Material Library & Deck Exporters", () => {
  it("exposes mandatory GPL-3.0, OCCT LGPL-2.1+Exception, and Gmsh GPL-2.0+ notices", () => {
    const joined = THIRD_PARTY_LICENCES.map((e) => `${e.component} ${e.licence} ${e.notice}`).join(" ");
    expect(joined).toContain("GPL-3.0-or-later");
    expect(joined).toContain("LGPL-2.1");
    expect(joined).toContain("OCCT Exception 1.0");
    expect(joined).toContain("Gmsh");
    expect(joined).toContain("GPL-2.0-or-later");
  });

  it("provides physically valid engineering properties and FDM anisotropy knockdown factors", () => {
    expect(MATERIAL_PRESETS.length).toBeGreaterThanOrEqual(7);
    for (const mat of MATERIAL_PRESETS) {
      const e = mat.engineering!;
      expect(e.youngsModulusPa).toBeGreaterThan(0);
      expect(e.poissonsRatio).toBeGreaterThan(0);
      expect(e.poissonsRatio).toBeLessThan(0.49);
      expect(e.yieldStrengthPa).toBeGreaterThan(0);
      if (e.isAnisotropicFdm) {
        expect(e.zAxisStrengthFactor).toBeGreaterThan(0.4);
        expect(e.zAxisStrengthFactor).toBeLessThan(0.95);
      }
    }
  });

  it("exports valid CalculiX .inp (C3D10 with node 8/9 swap) and ParaView .vtu XML", () => {
    const doc = createDefaultDocument("Bracket");
    doc.nodes["b1"] = {
      id: "b1", type: "primitive", name: "Bracket", visible: true, transform: IDENTITY_TRANSFORM,
      materialId: DEFAULT_MATERIAL_ID, op: { kind: "box", size: [1, 1, 1], centered: false }, modifiers: [],
    };
    doc.rootNodeIds = ["b1"];
    const conn = new Int32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const { boundaryTriIndices, boundaryTriToElement } = extractBoundarySkin(conn, "tet10");
    const mesh: VolumeMeshPayload = {
      nodeCoordsF64: new Float64Array(30), elementConn: conn, elementType: "tet10",
      boundaryTriIndices, boundaryTriToElement, elementQuality: new Float32Array([0.9]),
      physicalGroups: [{ tag: 1, name: "face_1", dim: 2, nodeIndices: new Uint32Array([0, 1, 2]) }],
      qualityStats: { elementCount: 1, nodeCount: 10, minScaledJacobian: 0.9, maxAspectRatio: 1.1, invertedElementCount: 0 },
    };
    const study: FeaStudySpec = {
      id: "s1", name: "Static 1", analysisType: "linear_static", targetNodeIds: ["b1"],
      meshSettings: { preset: "standard", elementOrder: 2, curvatureRefinement: true }, constraints: [], loads: [],
    };
    const inp = exportCalculixInp(doc, study, mesh);
    expect(inp).toContain("*ELEMENT, TYPE=C3D10");
    expect(inp).toContain("1, 1, 2, 3, 4, 5, 6, 7, 8, 10, 9");
    const vtu = exportParaViewVtu(mesh);
    expect(vtu).toContain('<VTKFile type="UnstructuredGrid"');
    expect(vtu).toContain("0 1 2 3 4 5 6 7 9 8");
  });
});
