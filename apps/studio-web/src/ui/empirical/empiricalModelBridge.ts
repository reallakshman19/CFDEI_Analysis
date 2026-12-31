import {
  evaluateAsmeMaterialAtTemp,
  type EmpiricalCalculatorPort,
  type EmpiricalCoreMethodId,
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
  linkedModelRevision?: number | null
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
    transient: { event: "valve_closure", phase: "liquid", pressure_basis: "absolute" },
    sbc: { sbc_mode: "ei_matrix", fitting_type: "Weldolet", branch_length_band: "400 to < 600 mm", location_on_parent: "Mid Span", gs09_partial_support: false },
    thermowell_ei_t4: { shape: "tapered", parent_schedule: "40-79", gussets: "no" },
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
  if (missing.length > 0) {
    return {
      methodId: (meta.isCoreEmpirical ? tabId : "fit") as EmpiricalCoreMethodId,
      domainStatus: "review_required",
      lof: null,
      band: "UNASSESSED",
      values: { missing_fields: missing.join(", "), completeness: "INCOMPLETE" },
      warnings: [`Missing required inputs (${missing.join(", ")}). Enter parameters, draw in 2D, or link a 3D piping model.`],
      basisNote: `${meta.standardRef} (${meta.edition}) — awaiting required inputs`,
    };
  }

  if (tabId === "mechanical") {
    const od = Number(inputs.od_m);
    const t = Number(inputs.wall_m);
    const id = Math.max(0.002, od - 2 * t);
    const L = Math.max(0.1, Number(inputs.span_m));
    const E = Math.max(1e9, Number(inputs.young_pa));
    const rhoS = Math.max(100, Number(inputs.density_kg_m3));
    const rhoF = Math.max(0, Number(inputs.contents_kg_m3 ?? 0));
    const mLag = Math.max(0, Number(inputs.lagging_kg_m ?? 0));
    const boundary = String(inputs.boundary ?? "cantilever");
    const allowMpa = Math.max(1, Number(inputs.allowable_mpa ?? 138));
    const loadN = Math.max(0, Number(inputs.load_n ?? 0));
    const areaSteel = (Math.PI / 4) * (od * od - id * id);
    const areaFluid = (Math.PI / 4) * id * id;
    const I = (Math.PI / 64) * (Math.pow(od, 4) - Math.pow(id, 4));
    const Z = (2 * I) / od;
    const massPerM = rhoS * areaSteel + rhoF * areaFluid + mLag;
    const w = massPerM * 9.80665;
    const coeffFreq = boundary === "pinned_pinned" ? Math.PI ** 2 : boundary === "fixed_fixed" ? 22.373285 : 3.516015;
    const fnHz = (coeffFreq / (2 * Math.PI * L * L)) * Math.sqrt((E * I) / Math.max(0.01, massPerM));
    const mUdl = boundary === "cantilever" ? 0.5 * w * L * L : boundary === "fixed_fixed" ? (w * L * L) / 12 : (w * L * L) / 8;
    const mPt = boundary === "cantilever" ? loadN * L : boundary === "fixed_fixed" ? (loadN * L) / 8 : (loadN * L) / 4;
    const sigmaBendingMpa = ((mUdl + mPt) / Math.max(1e-9, Z)) / 1e6;
    const sigmaPressMpa = (Number(inputs.pressure_bar ?? 0) * 1e5 * id) / (4 * Math.max(1e-4, t) * 1e6);
    const util = (sigmaBendingMpa + sigmaPressMpa) / allowMpa;
    return {
      methodId: "fit",
      domainStatus: util > 1 ? "review_required" : "in_domain",
      lof: Number(util.toFixed(4)),
      band: util >= 1 ? "VERY_HIGH" : util >= 0.7 ? "HIGH" : util >= 0.35 ? "MEDIUM" : "LOW",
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
        "Screening only (Euler-Bernoulli beam). Run detailed 3D Pipe Stress / Modal / Surface Traction before qualification.",
        ...(util > 1 ? [`Sustained bending + pressure stress (${(sigmaBendingMpa + sigmaPressMpa).toFixed(2)} MPa) exceeds ${allowMpa} MPa allowable.`] : []),
      ],
      basisNote: "Euler-Bernoulli Beam Screening (CA-EI05 Tier 1 -> 3D B31.3 / Modal)",
    };
  }

  if (tabId === "multiphase_slug") {
    const od = Number(inputs.od_m);
    const t = Number(inputs.wall_m);
    const id = Math.max(0.005, od - 2 * t);
    const area = (Math.PI / 4) * id * id;
    const rhoL = Math.max(100, Number(inputs.liquid_density_kg_m3));
    const rhoG = Math.max(0.1, Number(inputs.gas_density_kg_m3 ?? 20));
    const vsl = Math.max(0, Number(inputs.v_sl_m_s));
    const vsg = Math.max(0, Number(inputs.v_sg_m_s));
    const holdup = Math.max(0.05, Math.min(1, Number(inputs.holdup ?? vsl / Math.max(1e-6, vsl + vsg))));
    const vm = vsl + vsg;
    const rhoMix = holdup * rhoL + (1 - holdup) * rhoG;
    const angleRad = (Number(inputs.bend_angle_deg ?? 90) * Math.PI) / 180;
    const kBend = 2 * Math.sin(angleRad * 0.5);
    const fSlugN = rhoMix * area * vm * vm * kBend * Math.max(0.1, Number(inputs.slug_factor ?? 1));
    const fSlugHz = 0.0226 * (vsl / (9.80665 * id)) * Math.pow(19.75 / Math.max(0.2, vm) + vm, 1.2);
    const lofProxy = Math.min(2, fSlugN / 25000);
    return {
      methodId: "fit",
      domainStatus: fSlugN > 15000 ? "review_required" : "in_domain",
      lof: Number(lofProxy.toFixed(4)),
      band: lofProxy >= 0.7 ? "HIGH" : lofProxy >= 0.3 ? "MEDIUM" : "LOW",
      values: {
        flow_area_m2: area,
        mixture_velocity_m_s: vm,
        mixture_density_kg_m3: rhoMix,
        elbow_slug_force_n: fSlugN,
        slug_frequency_hz: fSlugHz,
        momentum_flux_pa: rhoMix * vm * vm,
      },
      warnings: [
        "Screening only (1D momentum slug + Gregory-Scott frequency). Validate transient force-time history in Detailed Elbow Plug / OpenFOAM Slug CFD.",
      ],
      basisNote: "Multiphase Slug Momentum Screening (CA-EI07B / CA-G04 / CA-H02)",
    };
  }

  if (!engine) {
    return {
      methodId: (meta.isCoreEmpirical ? tabId : "fit") as EmpiricalCoreMethodId,
      domainStatus: "review_required",
      lof: null,
      band: "UNASSESSED",
      values: {},
      warnings: ["Engineering calculator port is initializing..."],
      basisNote: `${meta.standardRef} (${meta.edition})`,
    };
  }
  return engine.evaluate(tabId, inputs);
}

export function applyLinkedModelToMethod(
  tabId: Exclude<EmpiricalWorkspaceTabId, "benchmarks">,
  prevInputs: EmpiricalFieldMap,
  overrides: Record<string, boolean>,
  net: PipingNetworkSpec | null | undefined,
  asmeMaterialId: string,
  designTempC: number,
  unitSystem: EngineeringUnitSystem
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
  const dx = n1 && n2 ? n2.positionM[0] - n1.positionM[0] : 6.0;
  const dy = n1 && n2 ? n2.positionM[1] - n1.positionM[1] : 0;
  const dz = n1 && n2 ? n2.positionM[2] - n1.positionM[2] : 0;
  const segLen = Math.hypot(dx, dy, dz);
  const segIdMm = seg.outerDiameterMm - 2 * seg.wallThicknessMm;
  const deadNode = net.nodes.find((n) => n.deadLeg);
  const deadSeg = deadNode?.deadLeg?.hostSegmentId ? net.segments.find((s) => s.id === deadNode.deadLeg?.hostSegmentId) ?? seg : seg;
  const elbowNode = net.nodes.find((n) => n.kind === "elbow");
  const sbcNode = net.nodes.find((n) => n.sbc);
  const twNode = net.nodes.find((n) => n.thermowell);
  const mat = evaluateAsmeMaterialAtTemp(asmeMaterialId || "SA_106_B", designTempC ?? 20);
  const asm = net.assemblyInputs ?? {};

  const applyField = (k: string, val: number | string | boolean | undefined, source: EmpiricalFieldProvenance["source"], detail: string) => {
    if (overrides[k]) {
      prov[k] = { source: "override", detail: `Overridden (Model has ${String(val ?? "—")})` };
      return;
    }
    if (val === undefined || (typeof val === "number" && !Number.isFinite(val))) {
      prov[k] = { source: "missing", detail };
      return;
    }
    next[k] = typeof val === "number" ? Number(val.toFixed(6)) : val;
    prov[k] = { source, detail };
  };

  if (tabId === "fit" || tabId === "mechanical" || tabId === "multiphase_slug") {
    applyField("od_m", seg.outerDiameterMm / 1000, "model", `${seg.label} (${seg.sectionSource ?? "Segment"})`);
    applyField("wall_m", seg.wallThicknessMm / 1000, "model", `${seg.label} wall`);
    applyField("id_m", segIdMm / 1000, "model", "Derived OD - 2t");
    applyField("span_m", segLen, "model", `Chord ${n1?.label ?? "N1"}->${n2?.label ?? "N2"}`);
    applyField("route_z_m", dz, "model", "Out-of-plane dZ");
    applyField("elev_y_m", dy, "model", "Elevation dY");
    if (tabId === "fit") {
      applyField("units", unitSystem === "US_CUSTOMARY" ? "US" : "SI", "model", `Unit ${unitSystem}`);
      applyField("phase", seg.fluidPhase ?? "gas", "model", seg.label);
      applyField("density_kg_m3", seg.fluidDensityKgM3, "model", seg.label);
      applyField("velocity_m_s", seg.fluidVelocityMs, "model", seg.label);
      applyField("flow_basis", "velocity", "model", "Linked model uses fluidVelocityMs");
      applyField("viscosity_pa_s", seg.fluidViscosityPaS ?? (seg.fluidPhase === "liquid" ? 0.001 : 1.5e-5), seg.fluidViscosityPaS ? "model" : "preset", seg.fluidViscosityPaS ? seg.label : "Typical viscosity");
      applyField("support", seg.supportClass ?? "medium_stiff", "model", seg.label);
      if (seg.operatingPressurePa !== undefined) applyField("pressure_barg", seg.operatingPressurePa / 1e5, "model", seg.label);
    } else if (tabId === "mechanical") {
      const youngGpa = Number(asm.young);
      applyField("young_pa", Number.isFinite(youngGpa) && youngGpa > 0 ? youngGpa * 1e9 : mat.youngsModulusPa, Number.isFinite(youngGpa) && youngGpa > 0 ? "model" : "database", Number.isFinite(youngGpa) && youngGpa > 0 ? "Model assemblyInputs.young" : `${mat.grade.specName} @ ${designTempC} C`);
      const rhoMetal = Number(asm.metal);
      applyField("density_kg_m3", Number.isFinite(rhoMetal) && rhoMetal > 0 ? rhoMetal : mat.grade.densityKgM3, Number.isFinite(rhoMetal) && rhoMetal > 0 ? "model" : "database", "Pipe metal density");
      const allowMpa = Number(asm.allowable);
      applyField("allowable_mpa", Number.isFinite(allowMpa) && allowMpa > 0 ? allowMpa : mat.b313HotShPa / 1e6, Number.isFinite(allowMpa) && allowMpa > 0 ? "model" : "database", "ASME B31.3 Sh");
      if (seg.operatingPressurePa !== undefined) applyField("pressure_bar", seg.operatingPressurePa / 1e5, "model", seg.label);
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
    const branchNode = net.nodes.find((n) => n.branchOdMm && n.branchOdMm < seg.outerDiameterMm);
    if (branchNode?.branchOdMm) applyField("branch_od_mm", branchNode.branchOdMm, "model", `Node ${branchNode.label}`);
    if (seg.operatingPressurePa !== undefined) applyField("up_pa", seg.operatingPressurePa, "model", `${seg.label} op pressure`);
  } else if (tabId === "b313_elbow") {
    const tSeg = elbowNode ? net.segments.find((s) => s.startNodeId === elbowNode.id || s.endNodeId === elbowNode.id) ?? seg : seg;
    applyField("od_mm", tSeg.outerDiameterMm, "model", tSeg.label);
    applyField("wall_mm", tSeg.wallThicknessMm, "model", tSeg.label);
    applyField("bend_radius_m", (tSeg.outerDiameterMm / 1000) * 1.5, "database", "1.5D LR elbow rule");
    if (tSeg.operatingPressurePa !== undefined) applyField("pressure_bar", tSeg.operatingPressurePa / 1e5, "model", tSeg.label);
  } else if (tabId === "bs7608_fatigue") {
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
    applyField(tabId === "transient" ? "pipe_id_m" : "p_up_abs_pa", tabId === "transient" ? segIdMm / 1000 : seg.operatingPressurePa, "model", seg.label);
    if (tabId === "transient") {
      applyField("density_kg_m3", seg.fluidDensityKgM3, "model", seg.label);
      applyField("wave_speed_m_s", seg.speedOfSoundMs, "model", seg.label);
      applyField("reach_m", Math.max(2, segLen), "model", seg.label);
      if (seg.operatingPressurePa !== undefined) applyField("initial_p_abs_pa", seg.operatingPressurePa, "model", seg.label);
    }
  }

  for (const [k, v] of Object.entries(next)) {
    if (!prov[k]) {
      prov[k] = isMissingVal(v) ? { source: "missing", detail: "Missing" } : { source: overrides[k] ? "override" : "preset" };
    }
  }
  return { inputs: next, provenance: prov, summary: `${net.name} (${seg.label}, L=${segLen.toFixed(2)} m)` };
}
