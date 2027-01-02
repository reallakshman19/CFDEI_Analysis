import {isExplicitGeometryMethod,geometryFieldKeys,readMechanismGeometry} from "./mechanismAuthoringGeometry";
import {resolveAttachment} from "./empiricalTransferValidation";
import {
  evaluateAsmeMaterialAtTemp,
  type EmpiricalCalculatorPort,
  type EmpiricalFieldMap,
  type EmpiricalFieldProvenance,
  type EmpiricalResult,
  type EmpiricalWorkspaceTabId,
  type EngineeringUnitSystem,
  type PipingNetworkSpec,
} from "@g3d/core-contracts";
import { WORKSPACE_CATALOG } from "./empiricalWorkspaceCatalog";

export { INITIAL_MECHANISM_INPUTS, WORKSPACE_CATALOG, getWorkspaceMeta } from "./empiricalWorkspaceCatalog";
export type { DetailedToolLink, WorkspaceMeta } from "./empiricalWorkspaceCatalog";

export function computeInputDigest(
  method: Exclude<EmpiricalWorkspaceTabId, "benchmarks">,
  inputs: EmpiricalFieldMap,
  linkedModelId?: string | null,
  linkedModelRevision?: number | null,
  attachmentNodeId?: string
): string {
  const keys = Object.keys(inputs).sort();
  const normalized: Record<string, unknown> = {};
  for (const k of keys) {
    const v = inputs[k];
    if (v !== undefined && v !== "") normalized[k] = v;
  }
  return JSON.stringify({
    method,
    linkedModelId: linkedModelId ?? null,
    linkedModelRevision: linkedModelRevision ?? null,
    ...(attachmentNodeId?{attachmentNodeId}:{}),
    inputs: normalized,
  });
}

export function buildProvenanceMap(
  inputs: EmpiricalFieldMap,
  source: EmpiricalFieldProvenance["source"],
  detail?: string
): Record<string, EmpiricalFieldProvenance> {
  const out: Record<string, EmpiricalFieldProvenance> = {};
  for (const [k, v] of Object.entries(inputs)) {
    if (v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v))) {
      out[k] = { source: "missing", detail: "Missing parameter" };
    } else {
      out[k] = { source, detail };
    }
  }
  return out;
}

export function buildBlankInputsForMethod(method: Exclude<EmpiricalWorkspaceTabId, "benchmarks">): {
  inputs: EmpiricalFieldMap;
  provenance: Record<string, EmpiricalFieldProvenance>;
} {
  const enumDefaults: Record<string, EmpiricalFieldMap> = {
    fit: { units: "SI", phase: "gas", flow_basis: "mass_flow", support: "medium_stiff" },
    aiv_t27: { pressure_basis: "absolute", sonic_factor: "nonsonic", weldolet: false, duplex: false },
    fip_t26: {},
    cavitation: { device_kind: "valve" },
    transient: { event: "reservoir_ramp", phase: "liquid", pressure_basis: "absolute" },
    sbc: { sbc_mode: "ei_matrix", fitting_type: "Weldolet", branch_length_band: "400 to < 600 mm", location_on_parent: "Mid Span", gs09_partial_support: false },
    thermowell_ei_t4: { shape: "tapered", parent_schedule: "40–79", gussets: "no" },
    thermowell_ptc193: {},
    b313_elbow: { bend_plane: "XY" },
    bs7608_fatigue: { weld_class: "F2", weld_toe: "TOP" },
    mechanical: { boundary: "cantilever" },
    multiphase_slug: {},
  };
  const inputs: EmpiricalFieldMap = { ...(enumDefaults[method] ?? {}) };
  const prov: Record<string, EmpiricalFieldProvenance> = {};
  for (const [k] of Object.entries(inputs)) prov[k] = { source: "user", detail: "Mode selector" };
  for (const req of WORKSPACE_CATALOG[method].requiredKeys) {
    if (inputs[req] === undefined) prov[req] = { source: "missing", detail: "Required — draw in 2D, enter value, or link 3D model" };
  }
  return { inputs, provenance: prov };
}

function isMissingVal(v: unknown): boolean {
  return v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v));
}

export function evaluateWorkspaceMethod(
  tabId: Exclude<EmpiricalWorkspaceTabId, "benchmarks">,
  inputs: EmpiricalFieldMap,
  engine?: EmpiricalCalculatorPort
): EmpiricalResult {
  const meta = WORKSPACE_CATALOG[tabId];
  const missing = meta.requiredKeys.filter((k) => isMissingVal(inputs[k]));
  // The core calculator selects the required fields for its active flow / analysis mode.
  const numeric=Object.values(inputs).filter(v=>typeof v==="number");
  const invalid=numeric.some(v=>!Number.isFinite(v));
  if(!meta.isCoreEmpirical){
    for(const key of meta.requiredKeys){
      if(key!=="boundary"&&typeof inputs[key]!=="number"&&!missing.includes(key))missing.push(key);
    }
    if(Number(inputs.od_m)<=2*Number(inputs.wall_m)||Number(inputs.wall_m)<=0)missing.push("positive bore and wall");
    if(tabId==="mechanical"){
      if(!["cantilever","fixed_fixed","pinned_pinned"].includes(String(inputs.boundary)))missing.push("support condition");
      for(const key of ["span_m","young_pa","density_kg_m3","allowable_mpa"])if(Number(inputs[key])<=0)missing.push(key);
      for(const key of ["lagging_kg_m","contents_kg_m3"])if(Number(inputs[key])<0)missing.push(key);
    }else{
      if(Number(inputs.holdup)<0||Number(inputs.holdup)>1)missing.push("holdup [0, 1]");
      if(Number(inputs.bend_angle_deg)<=0||Number(inputs.bend_angle_deg)>180)missing.push("angle (0, 180]");
      for(const k of ["liquid_density_kg_m3","gas_density_kg_m3","slug_factor"])if(Number(inputs[k])<=0)missing.push(k);
      if(Number(inputs.v_sl_m_s)<0||Number(inputs.v_sg_m_s)<0)missing.push("co-current velocities");
    }
  }
  if (invalid||(!meta.isCoreEmpirical||!numeric.length)&&missing.length) {
    return {
      methodId: tabId,
      domainStatus: "review_required",
      lof: null,
      band: "UNASSESSED",
      values: { missing_fields: missing.join(", "), completeness: "INCOMPLETE" },
      warnings: [`Missing or invalid inputs (${missing.join(", ")}). Enter parameters, draw in 2D, or link a 3D piping model.`],
      basisNote: `${meta.standardRef} (${meta.edition}) — awaiting required inputs`,
    };
  }

  if (tabId === "mechanical") {
    const od = Number(inputs.od_m);
    const t = Number(inputs.wall_m);
    const id = od - 2 * t;
    const L = Number(inputs.span_m);
    const E = Number(inputs.young_pa);
    const rhoS = Number(inputs.density_kg_m3);
    const rhoF = Number(inputs.contents_kg_m3);
    const mLag = Number(inputs.lagging_kg_m);
    const boundary = String(inputs.boundary);
    const allowMpa = Number(inputs.allowable_mpa);
    const loadN = Number(inputs.load_n);
    const areaSteel = (Math.PI / 4) * (od * od - id * id);
    const areaFluid = (Math.PI / 4) * id * id;
    const I = (Math.PI / 64) * (Math.pow(od, 4) - Math.pow(id, 4));
    const Z = (2 * I) / od;
    const massPerM = rhoS * areaSteel + rhoF * areaFluid + mLag;
    const w = massPerM * 9.80665;
    const coeffFreq = boundary === "pinned_pinned" ? Math.PI ** 2 : boundary === "fixed_fixed" ? 22.373285 : 3.516015;
    const fnHz = (coeffFreq / (2 * Math.PI * L * L)) * Math.sqrt((E * I) / massPerM);
    const mUdl = boundary === "cantilever" ? 0.5 * w * L * L : boundary === "fixed_fixed" ? (w * L * L) / 12 : (w * L * L) / 8;
    const mPt = boundary === "cantilever" ? loadN * L : boundary === "fixed_fixed" ? (loadN * L) / 8 : (loadN * L) / 4;
    const sigmaBendingMpa = ((mUdl + mPt) / Z) / 1e6;
    const sigmaPressMpa = (Number(inputs.pressure_bar) * 1e5 * id) / (4 * t * 1e6);
    const util = Math.abs(sigmaBendingMpa + sigmaPressMpa) / allowMpa;
    return {
      methodId: tabId, domainStatus:"review_required", lof:null, band:"UNASSESSED",
      values: {
        moment_inertia_m4: I,
        section_modulus_m3: Z,
        mass_per_m_kg_m: massPerM,
        distributed_load_n_m: w,
        first_natural_freq_hz: fnHz,
        bending_stress_mpa: sigmaBendingMpa,
        longitudinal_pressure_mpa: sigmaPressMpa,
        allowable_stress_mpa: allowMpa,
        stress_utilization: util,
      },
      warnings: [
        "One bending face only. Positive force acts with gravity. No EI risk band. Run detailed 3D Pipe Stress / Modal / Surface Traction before qualification.",
        ...(util > 1 ? [`Sustained bending + pressure stress (${(sigmaBendingMpa + sigmaPressMpa).toFixed(2)} MPa) exceeds ${allowMpa} MPa allowable.`] : []),
      ],
      basisNote: "Euler-Bernoulli Beam Screening (CA-EI05 Tier 1 -> 3D B31.3 / Modal)",
    };
  }

  if (tabId === "multiphase_slug") {
    const od = Number(inputs.od_m);
    const t = Number(inputs.wall_m);
    const id = od - 2 * t;
    const area = (Math.PI / 4) * id * id;
    const rhoL = Number(inputs.liquid_density_kg_m3);
    const rhoG = Number(inputs.gas_density_kg_m3);
    const vsl = Number(inputs.v_sl_m_s);
    const vsg = Number(inputs.v_sg_m_s);
    const holdup = Number(inputs.holdup);
    const vm = vsl + vsg;
    const rhoMix = holdup * rhoL + (1 - holdup) * rhoG;
    const angleRad = (Number(inputs.bend_angle_deg) * Math.PI) / 180;
    const kBend = 2 * Math.sin(angleRad * 0.5);
    const fSlugN = rhoMix * area * vm * vm * kBend * Number(inputs.slug_factor);

    return {
      methodId: tabId, domainStatus:"review_required", lof:null, band:"UNASSESSED",
      values: {
        flow_area_m2: area,
        mixture_velocity_m_s: vm,
        mixture_density_kg_m3: rhoMix,
        elbow_slug_force_n: fSlugN,
        reaction_x_n: fSlugN*Math.sin(angleRad/2),
        reaction_transverse_n: -fSlugN*Math.cos(angleRad/2),
        momentum_flux_pa: rhoMix * vm * vm,
      },
      warnings: [
        "Screening only (steady momentum estimate, positive inlet X and positive outlet turn, no pressure thrust). Validate transient force-time history in Detailed Elbow Plug / OpenFOAM Slug CFD.",
      ],
      basisNote: "Multiphase Slug Momentum Screening (CA-EI07B / CA-G04 / CA-H02)",
    };
  }

  if (!engine) {
    return {
      methodId: tabId,
      domainStatus: "review_required",
      lof: null,
      band: "UNASSESSED",
      values: {},
      warnings: ["Engineering calculator port is initializing..."],
      basisNote: `${meta.standardRef} (${meta.edition})`,
    };
  }
  try{return engine.evaluate(tabId, inputs);}
  catch(e){return {methodId:tabId,domainStatus:"input_error",lof:null,band:"UNASSESSED",values:{},
    warnings:[String(e)],basisNote:meta.standardRef};}
}

export function applyLinkedModelToMethod(
  tabId: Exclude<EmpiricalWorkspaceTabId, "benchmarks">,
  prevInputs: EmpiricalFieldMap,
  overrides: Record<string, boolean>,
  net: PipingNetworkSpec | null | undefined,
  asmeMaterialId: string,
  designTempC: number,
  unitSystem: EngineeringUnitSystem,
  attachmentId?:string
): { inputs: EmpiricalFieldMap; provenance: Record<string, EmpiricalFieldProvenance>; summary: string } {
  const next: EmpiricalFieldMap = { ...prevInputs };
  const prov: Record<string, EmpiricalFieldProvenance> = {};
  if (!net || net.segments.length === 0) {
    for (const [k, v] of Object.entries(next)) {
      prov[k] = isMissingVal(v)
        ? { source: "missing", detail: "Linked model has no pipe segments" }
        : { source: overrides[k] ? "override" : "preset" };
    }
    return { inputs: next, provenance: prov, summary: "No active 3D segments found" };
  }

  const nodeMap = new Map(net.nodes.map((n) => [n.id, n]));
  const seg = net.segments[0];
  const n1 = nodeMap.get(seg.startNodeId);
  const n2 = nodeMap.get(seg.endNodeId);
  if(!n1||!n2||n1===n2)return {inputs:next,provenance:prov,summary:"Disconnected segment. No geometry read."};
  const dx=n2.positionM[0]-n1.positionM[0];
  const dy=n2.positionM[1]-n1.positionM[1];
  const dz=n2.positionM[2]-n1.positionM[2];
  const segLen = Math.hypot(dx, dy, dz);
  const segIdMm = seg.outerDiameterMm - 2 * seg.wallThicknessMm;
  const ends=[n1,n2];
  const deadNode=resolveAttachment(net,seg,"fip_t26",tabId==="fip_t26"?attachmentId:undefined).node;
  const deadSeg = deadNode?.deadLeg?.hostSegmentId ? net.segments.find((s) => s.id === deadNode.deadLeg?.hostSegmentId) ?? seg : seg;
  const sbcNode=resolveAttachment(net,seg,"sbc",tabId==="sbc"?attachmentId:undefined).node;
  const twNode=resolveAttachment(net,seg,"thermowell_ei_t4",tabId.startsWith("thermowell")?attachmentId:undefined).node;
  const mat = evaluateAsmeMaterialAtTemp(asmeMaterialId || "SA_106_B", designTempC ?? 20);
  const asm = net.assemblyInputs ?? {};

  const applyField = (k: string, val: number | string | boolean | undefined, source: EmpiricalFieldProvenance["source"], detail: string) => {
    if (overrides[k]) {
      prov[k] = { source: "override", detail: `Overridden (Model has ${String(val ?? "—")})` };
      return;
    }
    if (val === undefined || (typeof val === "number" && !Number.isFinite(val))) {
      next[k]="";prov[k] = { source: "missing", detail };
      return;
    }
    next[k] = val;
    prov[k] = { source, detail };
  };

  if(tabId==="sbc"&&!sbcNode||tabId==="fip_t26"&&!deadNode||tabId.startsWith("thermowell")&&!twNode){
    const fields=tabId==="sbc"?["length_m","od_m","id_m","tip_mass_kg"]:tabId==="fip_t26"?["length_m","diameter_m"]:
      tabId==="thermowell_ptc193"?["insertion_m","root_od_mm","tip_od_mm","bore_id_mm"]:["length_m","root_od_m","tip_od_m","bore_m"];
    for(const k of fields)applyField(k,undefined,"missing","No matching attachment on "+seg.label);
  }
  if(WORKSPACE_CATALOG[tabId].family==="route_branch"){
    applyField(tabId==="transient"?"reach_m":"span_m",segLen,"model",seg.label);
    applyField("route_z_m",dz,"model",seg.label);
    applyField("elev_y_m",dy,"model",seg.label);
    applyField("axis_x_sign",Math.sign(dx)||1,"model",seg.label);
  }
  if (tabId === "fit" || tabId === "mechanical" || tabId === "multiphase_slug") {
    applyField("od_m", seg.outerDiameterMm / 1000, "model", `${seg.label} (${seg.sectionSource ?? "Segment"})`);
    applyField("wall_m", seg.wallThicknessMm / 1000, "model", `${seg.label} wall`);
    applyField("id_m", segIdMm / 1000, "model", "Derived OD - 2t");
    applyField("span_m", segLen, "model", `Chord ${n1?.label ?? "N1"}->${n2?.label ?? "N2"}`);
    applyField("route_z_m", dz, "model", "Out-of-plane dZ");
    applyField("elev_y_m", dy, "model", "Elevation dY");
    if (tabId === "fit") {
      applyField("units", "SI", "model", `Unit ${unitSystem}`);
      applyField("phase", seg.fluidPhase, "model", seg.label);
      applyField("density_kg_m3", seg.fluidDensityKgM3, "model", seg.label);
      applyField("velocity_m_s", seg.fluidVelocityMs, "model", seg.label);
      applyField("flow_basis", "velocity", "model", "Linked model uses fluidVelocityMs");
      applyField("viscosity_pa_s",seg.fluidViscosityPaS,"model",seg.label);
      applyField("support", seg.supportClass, "model", seg.label);
    } else if (tabId === "mechanical") {
      applyField("contents_kg_m3",seg.fluidDensityKgM3,"model",seg.label);
      const youngGpa = Number(asm.young);
      applyField("young_pa", Number.isFinite(youngGpa) && youngGpa > 0 ? youngGpa * 1e9 : mat.youngsModulusPa, Number.isFinite(youngGpa) && youngGpa > 0 ? "model" : "database", Number.isFinite(youngGpa) && youngGpa > 0 ? "Model assemblyInputs.young" : `${mat.grade.specName} @ ${designTempC} C`);
      const rhoMetal = Number(asm.metal);
      applyField("density_kg_m3", Number.isFinite(rhoMetal) && rhoMetal > 0 ? rhoMetal : mat.grade.densityKgM3, Number.isFinite(rhoMetal) && rhoMetal > 0 ? "model" : "database", "Pipe metal density");
      const allowMpa = Number(asm.allowable);
      applyField("allowable_mpa", Number.isFinite(allowMpa) && allowMpa > 0 ? allowMpa : mat.b313HotShPa / 1e6, Number.isFinite(allowMpa) && allowMpa > 0 ? "model" : "database", "ASME B31.3 Sh");
    }
  } else if (tabId === "fip_t26") {
    applyField("main_id_m", segIdMm / 1000, "model", seg.label);
    applyField("density_kg_m3", deadSeg.fluidDensityKgM3, "model", deadSeg.label);
    applyField("velocity_m_s", deadSeg.fluidVelocityMs, "model", deadSeg.label);
    applyField("sound_m_s", deadSeg.speedOfSoundMs, "model", deadSeg.label);
    if (deadNode?.deadLeg) {
      applyField("length_m", deadNode.deadLeg.lengthM, "model", `Dead leg ${deadNode.label}`);
      applyField("diameter_m", deadNode.deadLeg.branchIdMm / 1000, "model", `Dead leg ${deadNode.label}`);
      applyField("end_correction_factor", deadNode.deadLeg.chamferedEntrance ? 0.45 : 0.4, "model", deadNode.label);
    }
  } else if (tabId === "aiv_t27") {
    applyField("main_od_mm", seg.outerDiameterMm, "model", seg.label);
    applyField("main_wall_mm", seg.wallThicknessMm, "model", seg.label);
    const branchNode = ends.find((n) => n.branchOdMm && n.branchOdMm < seg.outerDiameterMm);
    applyField("branch_od_mm",branchNode?.branchOdMm,"model",branchNode?.label??"No matching branch");
  } else if (tabId === "b313_elbow") {
    const tSeg = seg;
    applyField("od_mm", tSeg.outerDiameterMm, "model", tSeg.label);
    applyField("wall_mm", tSeg.wallThicknessMm, "model", tSeg.label);
  } else if (tabId === "bs7608_fatigue") {
    applyField("od_mm",seg.outerDiameterMm,"model",seg.label);
    applyField("wall_mm", seg.wallThicknessMm, "model", seg.label);
  } else if (tabId === "sbc" && sbcNode?.sbc) {
    applyField("length_m", sbcNode.sbc.overhangLengthM, "model", sbcNode.label);
    applyField("od_m", sbcNode.sbc.branchOdMm / 1000, "model", sbcNode.label);
    applyField("id_m", (sbcNode.sbc.branchOdMm - 2 * sbcNode.sbc.branchWallMm) / 1000, "model", sbcNode.label);
    applyField("tip_mass_kg", sbcNode.sbc.cantileverMassKg, "model", sbcNode.label);
    applyField("young_pa", mat.youngsModulusPa, "database", `${mat.grade.specName} @ ${designTempC} C`);
  } else if ((tabId === "thermowell_ei_t4" || tabId === "thermowell_ptc193") && twNode?.thermowell) {
    const tw = twNode.thermowell;
    if (tabId === "thermowell_ei_t4") {
      applyField("length_m", tw.lengthMm / 1000, "model", twNode.label);
      applyField("root_od_m", tw.rootOdMm / 1000, "model", twNode.label);
      applyField("tip_od_m", tw.tipOdMm / 1000, "model", twNode.label);
      applyField("bore_m", tw.boreMm / 1000, "model", twNode.label);
      applyField("velocity_m_s", tw.designVelocityMs ?? seg.fluidVelocityMs, "model", seg.label);
      applyField("density_kg_m3", seg.fluidDensityKgM3, "model", seg.label);
      applyField("young_pa", tw.youngPa ?? mat.youngsModulusPa, "database", `${mat.grade.specName}`);
    } else {
      applyField("insertion_m", tw.lengthMm / 1000, "model", twNode.label);
      applyField("root_od_mm", tw.rootOdMm, "model", twNode.label);
      applyField("tip_od_mm", tw.tipOdMm, "model", twNode.label);
      applyField("bore_id_mm", tw.boreMm, "model", twNode.label);
      applyField("fluid_velocity_ms", tw.designVelocityMs ?? seg.fluidVelocityMs, "model", seg.label);
      applyField("fluid_density_kg_m3", seg.fluidDensityKgM3, "model", seg.label);
      applyField("young_pa", tw.youngPa ?? mat.youngsModulusPa, "database", `${mat.grade.specName}`);
      applyField("metal_density_kg_m3", tw.solidDensityKgM3 ?? mat.grade.densityKgM3, "database", `${mat.grade.specName}`);
    }
  } else if (tabId === "transient" || tabId === "cavitation") {
    applyField("pipe_id_m",segIdMm/1000,"model",seg.label);
    if (tabId === "transient") {
      applyField("density_kg_m3", seg.fluidDensityKgM3, "model", seg.label);
      applyField("wave_speed_m_s", seg.speedOfSoundMs, "model", seg.label);
      applyField("reach_m", segLen, "model", seg.label);
    }
  }

  if(isExplicitGeometryMethod(tabId)){
    const binding=readMechanismGeometry(tabId,net,seg);
    const sectionFields=["main_od_mm","main_wall_mm","od_m","wall_m","od_mm","wall_mm","pipe_id_m"];
    for(const k of geometryFieldKeys(tabId))if(binding||!sectionFields.includes(k))applyField(k,binding?.inputs[k],"model",binding?"Explicit local geometry · "+seg.label:"No matching editable local geometry; source-owned fields not fabricated");
    if(binding)for(const k of ["route_z_m","elev_y_m","axis_x_sign"])if(binding.inputs[k]!==undefined)applyField(k,binding.inputs[k],"model","Bound route direction");
    if(binding?.inputs.device_kind)applyField("device_kind",binding.inputs.device_kind,"model","Bound valve");
    if(binding?.inputs.bend_plane)applyField("bend_plane",binding.inputs.bend_plane,"model","Bound elbow plane");
  }

  for (const [k, v] of Object.entries(next)) {
    if (!prov[k]) {
      prov[k] = isMissingVal(v) ? { source: "missing", detail: "Missing" } : { source: overrides[k] ? "override" : "preset" };
    }
  }
  return { inputs: next, provenance: prov, summary: `${net.name} (${seg.label}, L=${segLen.toFixed(2)} m)` };
}
