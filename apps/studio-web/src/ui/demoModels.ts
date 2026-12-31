import {
  createDefaultDocument,
  DEFAULT_MATERIAL_ID,
  IDENTITY_TRANSFORM,
  type FeaStudySpec,
  type Generic3dDocument,
} from "@g3d/core-contracts";
import { MATERIAL_PRESETS } from "./materialLibrary";

export type DemoPresetId = "cantilever_beam" | "l_bracket_bolted" | "thermal_heatsink";

export interface DemoPresetBundle {
  id: DemoPresetId;
  title: string;
  subtitle: string;
  document: Generic3dDocument;
  study: FeaStudySpec;
}

export const DEMO_PRESET_META: ReadonlyArray<{ id: DemoPresetId; title: string; subtitle: string }> = [
  { id: "cantilever_beam", title: "Cantilever Beam (Steel)", subtitle: "1.0m × 0.1m × 0.1m Tet10 static + modal benchmark" },
  { id: "l_bracket_bolted", title: "Bolted L-Bracket (Al 6061)", subtitle: "Boolean union + bore cut + fillet + cylindrical support" },
  { id: "thermal_heatsink", title: "Thermal Heatsink (Al 6061)", subtitle: "Base plate + linear-patterned fins + steady thermal" },
];

export function buildDemoPreset(id: DemoPresetId): DemoPresetBundle {
  const alMat = MATERIAL_PRESETS.find((m) => m.id === "mat_al_6061_t6")!;
  const steelMat = MATERIAL_PRESETS.find((m) => m.id === "mat_steel_a36")!;

  if (id === "cantilever_beam") {
    const doc = createDefaultDocument("Cantilever Beam Benchmark", "demo_cantilever");
    doc.displayUnit = "mm";
    doc.materials[DEFAULT_MATERIAL_ID] = { ...steelMat, id: DEFAULT_MATERIAL_ID };
    doc.nodes["beam_1"] = {
      id: "beam_1",
      type: "primitive",
      name: "Steel Beam",
      visible: true,
      transform: { ...IDENTITY_TRANSFORM, position: [0.5, 0.05, 0] },
      materialId: DEFAULT_MATERIAL_ID,
      op: { kind: "box", size: [1.0, 0.1, 0.1], centered: true },
      modifiers: [],
    };
    doc.rootNodeIds = ["beam_1"];
    doc.activeCamera = { position: [1.3, 0.75, 1.3], target: [0.5, 0.05, 0], projection: "perspective" };

    const study: FeaStudySpec = {
      id: "study_cantilever",
      name: "Cantilever Static",
      analysisType: "linear_static",
      targetNodeIds: ["beam_1"],
      meshSettings: { preset: "standard", elementOrder: 2, curvatureRefinement: true },
      constraints: [{ id: "c_root", kind: "fixed", targets: [{ nodeId: "beam_1", kind: "face", entityId: 4 }] }],
      loads: [{ id: "l_tip", kind: "force", targets: [{ nodeId: "beam_1", kind: "face", entityId: 3 }], vectorN: [0, -10000, 0] }],
      modalSettings: { numModes: 6, shiftOmegaSq: 0 },
      thermalSettings: { referenceTempC: 20, boundaries: [] },
    };
    return { id, title: DEMO_PRESET_META[0].title, subtitle: DEMO_PRESET_META[0].subtitle, document: doc, study };
  }

  if (id === "l_bracket_bolted") {
    const doc = createDefaultDocument("Bolted L-Bracket", "demo_lbracket");
    doc.displayUnit = "mm";
    doc.materials[DEFAULT_MATERIAL_ID] = { ...alMat, id: DEFAULT_MATERIAL_ID };
    doc.nodes["flange_base"] = {
      id: "flange_base", type: "primitive", name: "Base Flange", visible: true,
      transform: { ...IDENTITY_TRANSFORM, position: [0.1, 0.015, 0] },
      materialId: DEFAULT_MATERIAL_ID, op: { kind: "box", size: [0.2, 0.03, 0.12], centered: true }, modifiers: [],
    };
    doc.nodes["flange_wall"] = {
      id: "flange_wall", type: "primitive", name: "Vertical Wall", visible: true,
      transform: { ...IDENTITY_TRANSFORM, position: [0.015, 0.1, 0] },
      materialId: DEFAULT_MATERIAL_ID, op: { kind: "box", size: [0.03, 0.2, 0.12], centered: true }, modifiers: [],
    };
    doc.nodes["bracket_body"] = {
      id: "bracket_body", type: "boolean", name: "L-Body Union", visible: true,
      transform: IDENTITY_TRANSFORM, materialId: DEFAULT_MATERIAL_ID,
      booleanOp: "union", operandIds: ["flange_base", "flange_wall"], modifiers: [],
    };
    doc.nodes["bolt_cutter"] = {
      id: "bolt_cutter", type: "primitive", name: "Bolt Bore Cutter", visible: true,
      transform: { ...IDENTITY_TRANSFORM, position: [0.13, 0.015, 0] },
      materialId: DEFAULT_MATERIAL_ID,
      op: { kind: "cylinder", radiusTop: 0.018, radiusBottom: 0.018, height: 0.08, segments: 32 }, modifiers: [],
    };
    doc.nodes["bracket_final"] = {
      id: "bracket_final", type: "boolean", name: "Bolted L-Bracket", visible: true,
      transform: IDENTITY_TRANSFORM, materialId: DEFAULT_MATERIAL_ID,
      booleanOp: "subtract", operandIds: ["bracket_body", "bolt_cutter"],
      modifiers: [{ kind: "fillet", radius: 0.004 }],
    };
    doc.rootNodeIds = ["flange_base", "flange_wall", "bracket_body", "bolt_cutter", "bracket_final"];
    doc.activeCamera = { position: [0.38, 0.32, 0.38], target: [0.08, 0.08, 0], projection: "perspective" };

    const study: FeaStudySpec = {
      id: "study_bracket",
      name: "Bracket Load",
      analysisType: "linear_static",
      targetNodeIds: ["bracket_final"],
      meshSettings: { preset: "standard", elementOrder: 2, curvatureRefinement: true },
      constraints: [{ id: "c_back", kind: "fixed", targets: [{ nodeId: "bracket_final", kind: "face", entityId: 1 }] }],
      loads: [{ id: "l_press", kind: "pressure", targets: [{ nodeId: "bracket_final", kind: "face", entityId: 2 }], pressurePa: 2.5e6 }],
      modalSettings: { numModes: 6, shiftOmegaSq: 0 },
      thermalSettings: { referenceTempC: 20, boundaries: [] },
    };
    return { id, title: DEMO_PRESET_META[1].title, subtitle: DEMO_PRESET_META[1].subtitle, document: doc, study };
  }

  // thermal_heatsink
  const doc = createDefaultDocument("Thermal Heatsink", "demo_heatsink");
  doc.displayUnit = "mm";
  doc.materials[DEFAULT_MATERIAL_ID] = { ...alMat, id: DEFAULT_MATERIAL_ID };
  doc.nodes["hs_base"] = {
    id: "hs_base", type: "primitive", name: "Base Plate", visible: true,
    transform: { ...IDENTITY_TRANSFORM, position: [0, 0.008, 0] },
    materialId: DEFAULT_MATERIAL_ID, op: { kind: "box", size: [0.16, 0.016, 0.12], centered: true }, modifiers: [],
  };
  doc.nodes["hs_fins"] = {
    id: "hs_fins", type: "primitive", name: "Cooling Fins", visible: true,
    transform: { ...IDENTITY_TRANSFORM, position: [-0.06, 0.036, 0] },
    materialId: DEFAULT_MATERIAL_ID, op: { kind: "box", size: [0.008, 0.056, 0.12], centered: true },
    modifiers: [{ kind: "linearPattern", step: [0.03, 0, 0], count: 5 }],
  };
  doc.nodes["heatsink_asm"] = {
    id: "heatsink_asm", type: "boolean", name: "Heatsink Solid", visible: true,
    transform: IDENTITY_TRANSFORM, materialId: DEFAULT_MATERIAL_ID,
    booleanOp: "union", operandIds: ["hs_base", "hs_fins"], modifiers: [],
  };
  doc.rootNodeIds = ["hs_base", "hs_fins", "heatsink_asm"];
  doc.activeCamera = { position: [0.28, 0.22, 0.28], target: [0, 0.03, 0], projection: "perspective" };

  const study: FeaStudySpec = {
    id: "study_thermal",
    name: "Heatsink Steady Thermal",
    analysisType: "thermal_steady",
    targetNodeIds: ["heatsink_asm"],
    meshSettings: { preset: "standard", elementOrder: 2, curvatureRefinement: true },
    constraints: [{ id: "c_base", kind: "fixed", targets: [{ nodeId: "heatsink_asm", kind: "face", entityId: 6 }] }],
    loads: [],
    modalSettings: { numModes: 6, shiftOmegaSq: 0 },
    thermalSettings: {
      referenceTempC: 25,
      boundaries: [
        { id: "tb_hot", kind: "fixed_temp", targets: [{ nodeId: "heatsink_asm", kind: "face", entityId: 6 }], temperatureC: 95 },
        { id: "tb_conv", kind: "convection", targets: [{ nodeId: "heatsink_asm", kind: "face", entityId: 5 }], hWm2K: 35, ambientTempC: 25 },
      ],
    },
  };
  return { id, title: DEMO_PRESET_META[2].title, subtitle: DEMO_PRESET_META[2].subtitle, document: doc, study };
}
