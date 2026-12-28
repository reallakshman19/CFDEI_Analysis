import { validateDocument, type VolumeMeshPayload } from "@g3d/core-contracts";
import { buildRustModalConfig, buildRustShellModalConfig, buildRustShellStaticConfig, buildRustSolveConfig, buildRustThermalConfig, estimateStudyMemory } from "@g3d/solver-fea";
import { exportCalculixInp, exportParaViewVtu } from "@g3d/exporter-fea";
import { describe, expect, it } from "vitest";
import { buildDemoPreset, DEMO_PRESET_META } from "../src/ui/demoModels";
import { buildMeshPreviewOverlay, computeMeshInputSignature } from "../src/ui/studioHelpers";
import { displayToMeters, formatLength, metersToDisplay } from "../src/ui/units";

describe("Phase B Modern Studio UI, Demo Models & Multi-Physics Adapters", () => {
  it("converts display units accurately across mm, cm, m, and in", () => {
    expect(metersToDisplay(1.0, "mm")).toBeCloseTo(1000, 6);
    expect(displayToMeters(25.4, "mm")).toBeCloseTo(0.0254, 8);
    expect(metersToDisplay(0.0254, "in")).toBeCloseTo(1.0, 6);
    expect(formatLength(0.125, "mm", 1)).toBe("125.0 mm");
  });

  it("builds valid schema documents and pre-configured FEA studies for all 3 demo presets", () => {
    expect(DEMO_PRESET_META.length).toBe(3);
    for (const meta of DEMO_PRESET_META) {
      const bundle = buildDemoPreset(meta.id);
      const check = validateDocument(bundle.document);
      expect(check.ok).toBe(true);
      expect(bundle.study.targetNodeIds.length).toBeGreaterThan(0);
      expect(bundle.document.nodes[bundle.study.targetNodeIds[0]]).toBeDefined();
    }
  });

  it("translates Modal, Thermal, and Coupled Thermal-Static studies into exact Rust SolveConfigs", () => {
    const heatsink = buildDemoPreset("thermal_heatsink");
    const mockMesh: VolumeMeshPayload = {
      nodeCoordsF64: new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
      elementConn: new Int32Array([0, 1, 2, 3]),
      elementType: "tet4",
      boundaryTriIndices: new Uint32Array([0, 1, 2]),
      boundaryTriToElement: new Uint32Array([0]),
      elementQuality: new Float32Array([0.9]),
      physicalGroups: [
        { tag: 5, name: "face_5", dim: 2, nodeIndices: new Uint32Array([0, 1, 2]), surfaceTris: new Uint32Array([0, 1, 2]), nodesPerSurfaceTri: 3 },
        { tag: 6, name: "face_6", dim: 2, nodeIndices: new Uint32Array([0, 1, 3]), surfaceTris: new Uint32Array([0, 1, 3]), nodesPerSurfaceTri: 3 },
      ],
      qualityStats: { elementCount: 1, nodeCount: 4, minScaledJacobian: 0.9, maxAspectRatio: 1.2, invertedElementCount: 0 },
    };

    const thermCfg = buildRustThermalConfig(heatsink.document, heatsink.study, mockMesh);
    expect(thermCfg.conductivity_w_mk).toBeCloseTo(167, 2);
    expect(thermCfg.boundaries.length).toBe(2);

    const modalCfg = buildRustModalConfig(heatsink.document, heatsink.study, mockMesh);
    expect(modalCfg.num_modes).toBe(6);
    expect(modalCfg.constraints.length).toBe(1);

    const coupledCfg = buildRustSolveConfig(
      heatsink.document,
      { ...heatsink.study, analysisType: "coupled_thermal_static" },
      mockMesh,
      new Float64Array([95, 80, 75, 95])
    );
    expect(coupledCfg.thermal_field).not.toBeNull();
    expect(coupledCfg.thermal_field!.nodal_temperatures).toEqual([95, 80, 75, 95]);
  });

  it("caches mesh with unchanged face references and invalidates on changed face targets or mesh settings", () => {
    const beam = buildDemoPreset("cantilever_beam");
    const sig0 = computeMeshInputSignature(beam.document, beam.study);
    const sigChangedLoad = computeMeshInputSignature(beam.document, {
      ...beam.study,
      constraints: [],
      loads: [{ id: "g", kind: "gravity", accelerationMs2: [0, -9.81, 0] }],
    });
    expect(sigChangedLoad).not.toBe(sig0); // Physical groups depend on targeted faces.
    const sameFaces=computeMeshInputSignature(beam.document,{...beam.study,loads:beam.study.loads.map(l=>l.kind==="force"?{...l,vectorN:[100,200,300]}:l)});
    expect(sameFaces).toBe(sig0);

    const sigChangedMesh = computeMeshInputSignature(beam.document, {
      ...beam.study,
      meshSettings: { ...beam.study.meshSettings, preset: "fine" },
    });
    expect(sigChangedMesh).not.toBe(sig0);

    const previewMesh: VolumeMeshPayload = {
      nodeCoordsF64: new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
      elementConn: new Int32Array([0, 1, 2, 3]),
      elementType: "tet4",
      boundaryTriIndices: new Uint32Array([0, 1, 2]),
      boundaryTriToElement: new Uint32Array([0]),
      elementQuality: new Float32Array([0.9]),
      physicalGroups: [],
      qualityStats: { elementCount: 1, nodeCount: 4, minScaledJacobian: 0.9, maxAspectRatio: 1.2, invertedElementCount: 0 },
    };
    const preview = buildMeshPreviewOverlay("study_1", previewMesh);
    expect(preview.style.field).toBe("element_quality");
    expect(preview.style.showMeshWireframe).toBe(true);
    expect(preview.style.invertColormap).toBe(true);
  });

  it("builds 6-DOF MITC4 shell static/modal configs and exports S4 CalculiX / VTK_QUAD decks", () => {
    const beam = buildDemoPreset("cantilever_beam");
    const quadMesh: VolumeMeshPayload = {
      nodeCoordsF64: new Float64Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
      elementConn: new Int32Array([0, 1, 2, 3]),
      elementType: "quad4",
      shellThicknessM: 0.01,
      boundaryTriIndices: new Uint32Array([0, 1, 2, 0, 2, 3]),
      boundaryTriToElement: new Uint32Array([0, 0]),
      elementQuality: new Float32Array([1.0]),
      physicalGroups: [
        { tag: 100, name: "face_4", dim: 2, nodeIndices: new Uint32Array([0, 3]), surfaceTris: new Uint32Array([0, 1, 2]), nodesPerSurfaceTri: 3 },
        { tag: 101, name: "face_3", dim: 2, nodeIndices: new Uint32Array([1, 2]), surfaceTris: new Uint32Array([0, 2, 3]), nodesPerSurfaceTri: 3 },
      ],
      qualityStats: { elementCount: 1, nodeCount: 4, minScaledJacobian: 1.0, maxAspectRatio: 1.0, invertedElementCount: 0 },
    };

    const mem = estimateStudyMemory(quadMesh);
    expect(mem.dofCount).toBe(24);
    const sCfg = buildRustShellStaticConfig(beam.document, beam.study, quadMesh);
    expect(sCfg.thickness_m).toBeCloseTo(0.01, 6);
    expect(sCfg.quad_conn).toEqual([0, 1, 2, 3]);
    expect(sCfg.nodal_loads.length).toBeGreaterThan(0);

    const mCfg = buildRustShellModalConfig(beam.document, beam.study, quadMesh);
    expect(mCfg.num_modes).toBe(6);

    const inp = exportCalculixInp(beam.document, beam.study, quadMesh);
    expect(inp).toContain("*ELEMENT, TYPE=S4");
    expect(inp).toContain("*SHELL SECTION");
    const vtu = exportParaViewVtu(quadMesh);
    expect(vtu).toContain("9</DataArray>");
  });
});
