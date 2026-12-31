import {
  createDefaultDocument,
  DEFAULT_MATERIAL_ID,
  IDENTITY_TRANSFORM,
  type FeaStudySpec,
  type Generic3dDocument,
} from "@g3d/core-contracts";
import { MATERIAL_PRESETS } from "./materialLibrary";

export interface SbcCadBuildParams {
  branchOdMm: number;
  overhangLengthM: number;
  headerOdMm?: number;
}

/**
 * Generates a real parametric 3D OCCT solid assembly for an SBC branch stub + valve body mass
 * on a mainline header segment so engineers can immediately run 3D Tet10 Modal / Harmonic FEA.
 */
export function buildParametricSbcDocument(params: SbcCadBuildParams): {
  document: Generic3dDocument;
  study: FeaStudySpec;
} {
  const steel = MATERIAL_PRESETS.find((m) => m.id === "mat_steel_a36")!;
  const doc = createDefaultDocument(`SBC ${params.branchOdMm.toFixed(0)}mm Branch Assembly`, `sbc_${Date.now().toString(36)}`);
  doc.displayUnit = "mm";
  doc.materials[DEFAULT_MATERIAL_ID] = { ...steel, id: DEFAULT_MATERIAL_ID };

  const headerR = ((params.headerOdMm ?? 219.1) * 0.001) * 0.5;
  const branchR = (params.branchOdMm * 0.001) * 0.5;
  const overhang = Math.max(0.08, params.overhangLengthM);

  // Base flange / header pad
  doc.nodes["sbc_pad"] = {
    id: "sbc_pad", type: "primitive", name: "Header Weld Pad", visible: true,
    transform: { ...IDENTITY_TRANSFORM, position: [0, 0.015, 0] },
    materialId: DEFAULT_MATERIAL_ID,
    op: { kind: "box", size: [headerR * 2, 0.03, headerR * 2], centered: true },
    modifiers: [],
  };

  // Vertical branch nipple
  doc.nodes["sbc_nipple"] = {
    id: "sbc_nipple", type: "primitive", name: "SBC Branch Nipple", visible: true,
    transform: { ...IDENTITY_TRANSFORM, position: [0, 0.03 + overhang * 0.5, 0] },
    materialId: DEFAULT_MATERIAL_ID,
    op: { kind: "cylinder", radiusTop: branchR, radiusBottom: branchR, height: overhang, segments: 32 },
    modifiers: [],
  };

  // Lumped cantilevered valve body block at top
  const valveW = Math.max(branchR * 3.2, 0.09);
  doc.nodes["sbc_valve"] = {
    id: "sbc_valve", type: "primitive", name: "Cantilever Valve Mass", visible: true,
    transform: { ...IDENTITY_TRANSFORM, position: [0, 0.03 + overhang + valveW * 0.35, 0] },
    materialId: DEFAULT_MATERIAL_ID,
    op: { kind: "box", size: [valveW * 1.35, valveW * 0.7, valveW], centered: true },
    modifiers: [],
  };

  doc.nodes["sbc_assembly"] = {
    id: "sbc_assembly", type: "boolean", name: "SBC Header-Branch Solid", visible: true,
    transform: IDENTITY_TRANSFORM, materialId: DEFAULT_MATERIAL_ID,
    booleanOp: "union", operandIds: ["sbc_pad", "sbc_nipple", "sbc_valve"],
    modifiers: [{ kind: "fillet", radius: Math.min(0.006, branchR * 0.25) }],
  };

  doc.rootNodeIds = ["sbc_pad", "sbc_nipple", "sbc_valve", "sbc_assembly"];
  doc.activeCamera = { position: [0.65, 0.55, 0.65], target: [0, overhang * 0.5, 0], projection: "perspective" };

  const study: FeaStudySpec = {
    id: "study_sbc_modal",
    name: "SBC Modal / Harmonic",
    analysisType: "modal",
    targetNodeIds: ["sbc_assembly"],
    meshSettings: { preset: "standard", elementOrder: 2, curvatureRefinement: true },
    constraints: [{ id: "c_pad", kind: "fixed", targets: [{ nodeId: "sbc_assembly", kind: "face", entityId: 6 }] }],
    loads: [],
    modalSettings: { numModes: 6, shiftOmegaSq: 0 },
    thermalSettings: { referenceTempC: 20, boundaries: [] },
  };
  return { document: doc, study };
}

/**
 * Generates a real 3D OCCT tapered thermowell stem solid ready for Tet10 modal validation.
 */
export function buildParametricThermowellDocument(
  insertionLengthM: number,
  rootOdMm: number,
  tipOdMm: number
): { document: Generic3dDocument; study: FeaStudySpec } {
  const ss304 = MATERIAL_PRESETS.find((m) => m.id === "mat_ss_304")!;
  const doc = createDefaultDocument("Tapered Thermowell Stem", `tw_${Date.now().toString(36)}`);
  doc.displayUnit = "mm";
  doc.materials[DEFAULT_MATERIAL_ID] = { ...ss304, id: DEFAULT_MATERIAL_ID };

  const L = Math.max(0.05, insertionLengthM);
  doc.nodes["tw_stem"] = {
    id: "tw_stem", type: "primitive", name: "Thermowell Tapered Stem", visible: true,
    transform: { ...IDENTITY_TRANSFORM, position: [0, L * 0.5, 0] },
    materialId: DEFAULT_MATERIAL_ID,
    op: {
      kind: "cylinder",
      radiusBottom: (rootOdMm * 0.001) * 0.5,
      radiusTop: (tipOdMm * 0.001) * 0.5,
      height: L,
      segments: 32,
    },
    modifiers: [],
  };
  doc.rootNodeIds = ["tw_stem"];
  doc.activeCamera = { position: [L * 1.4, L * 0.8, L * 1.4], target: [0, L * 0.5, 0], projection: "perspective" };

  const study: FeaStudySpec = {
    id: "study_tw_modal",
    name: "Thermowell Modal Check",
    analysisType: "modal",
    targetNodeIds: ["tw_stem"],
    meshSettings: { preset: "fine", elementOrder: 2, curvatureRefinement: true },
    constraints: [{ id: "c_tw_root", kind: "fixed", targets: [{ nodeId: "tw_stem", kind: "face", entityId: 2 }] }],
    loads: [],
    modalSettings: { numModes: 6, shiftOmegaSq: 0 },
    thermalSettings: { referenceTempC: 20, boundaries: [] },
  };
  return { document: doc, study };
}
