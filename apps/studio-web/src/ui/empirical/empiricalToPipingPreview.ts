import type {
  EmpiricalFieldMap,
  EmpiricalMethodId,
  EmpiricalResult,
  LofBand,
  PipingNetworkSpec,
  PipingNodeSpec,
  PipingScreeningReport,
  PipingSegmentSpec,
  PipingSupportClass,
} from "@g3d/core-contracts";

function asNum(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function lofToBand(lof: number | null): LofBand {
  if (lof !== null && lof >= 0.5) return "high";
  if (lof !== null && lof >= 0.3) return "medium";
  return lof === null ? "unassessed" : "low";
}

function makeBlankReport(spec: PipingNetworkSpec, lof: number | null, mech: "FIT" | "AIV" | "CAV" | "HFAE" | "SBC"): PipingScreeningReport {
  const band = lofToBand(lof);
  const val = lof ?? 0;
  const segRes: PipingScreeningReport["segmentResults"] = {};
  for (const s of spec.segments) {
    segRes[s.id] = {
      segmentId: s.id,
      lengthM: 2,
      innerDiameterMm: Math.max(10, s.outerDiameterMm - 2 * s.wallThicknessMm),
      dOverT: Number((s.outerDiameterMm / Math.max(1, s.wallThicknessMm)).toFixed(2)),
      kineticEnergyPa: 0,
      machNumber: 0.1,
      fvParameter: 1e5,
      fitLof: mech === "FIT" ? lof : null,
      fitStatus: mech === "FIT" && lof !== null ? "assessed" : "held",
      fitBand: mech === "FIT" ? band : "unassessed",
      notes: [],
    };
  }
  const nodeRes: PipingScreeningReport["nodeResults"] = {};
  for (const n of spec.nodes) {
    nodeRes[n.id] = {
      nodeId: n.id,
      aivPwlDb: n.acousticSource ? 160 : 120,
      aivLimitDb: 158,
      aivLof: mech === "AIV" ? val : 0.1,
      cavitationLof: mech === "CAV" ? val : 0,
      deadLegLof: mech === "HFAE" ? val : 0,
      sbcLof: mech === "SBC" ? val : 0,
      governingMechanism: mech,
      governingLof: val,
      governingBand: band,
      recommendations: [],
    };
  }
  return {
    networkId: spec.id,
    networkName: spec.name,
    evaluatedIso: new Date().toISOString(),
    maxLof: val,
    governingBand: band,
    governingMechanism: mech,
    highRiskCount: band === "high" ? 1 : 0,
    mediumRiskCount: band === "medium" ? 1 : 0,
    fitUnassessedCount: mech === "FIT" && lof !== null ? 0 : spec.segments.length,
    fitProvisionalCount: 0,
    segmentResults: segRes,
    nodeResults: nodeRes,
    summaryFindings: [],
  };
}

/**
 * Converts any active Empirical method's live parameters + LOF result into a
 * proportional 3D PipingNetworkSpec + PipingScreeningReport for live Three.js preview
 * or one-click handoff into the dedicated AIV/FIV Network Modeller.
 */
export function buildEmpirical3dPreview(
  method: EmpiricalMethodId,
  inputs: EmpiricalFieldMap,
  result?: EmpiricalResult
): { network: PipingNetworkSpec; report: PipingScreeningReport } {
  const lof = result?.lof ?? null;

  if (method === "fit") {
    const us = inputs.units === "US";
    const odMm = asNum(inputs.od_m, 0.1683) * (us ? 25.4 : 1000);
    const wallMm = asNum(inputs.wall_m, 0.00711) * (us ? 25.4 : 1000);
    const spanM = asNum(inputs.span_m, 6.4) * (us ? 0.3048 : 1);
    const sup = (typeof result?.values.support === "string" ? result.values.support : inputs.support ?? "medium_stiff") as PipingSupportClass;
    const net: PipingNetworkSpec = {
      id: "emp_fit_preview",
      name: "FIT Pipe Span Component",
      nodes: [
        { id: "n1", label: "Support A (Fixed)", positionM: [0, 0.8, 0], kind: "anchor", supportClass: sup },
        { id: "n2", label: "Support B", positionM: [spanM, 0.8, 0], kind: "guide", supportClass: sup },
      ],
      segments: [
        {
          id: "s1", label: "FIT Screening Run", startNodeId: "n1", endNodeId: "n2",
          npsLabel: `${Math.round(odMm / 25.4)}"`, schedule: "STD",
          outerDiameterMm: odMm, wallThicknessMm: wallMm,
          fluidPhase: inputs.phase === "liquid" ? "liquid" : inputs.phase === "multiphase" ? "two_phase" : "gas",
          fluidDensityKgM3: asNum(inputs.density_kg_m3, 18),
          fluidVelocityMs: asNum(result?.values.velocity_m_s ?? inputs.velocity_m_s, 12),
          speedOfSoundMs: 420, operatingPressurePa: 1e6, supportClass: sup,
        },
      ],
    };
    return { network: net, report: makeBlankReport(net, lof, "FIT") };
  }

  if (method === "aiv_t27") {
    const odMm = asNum(inputs.main_od_mm, 508);
    const wallMm = asNum(inputs.main_wall_mm, 9.53);
    const brMm = asNum(inputs.branch_od_mm, 168.3);
    const net: PipingNetworkSpec = {
      id: "emp_aiv_preview",
      name: "AIV Header & Welded Junction",
      nodes: [
        {
          id: "n1", label: "Upstream Valve / Source", positionM: [0, 0.8, 0], kind: "valve",
          acousticSource: {
            p1Pa: asNum(inputs.up_pa, 9900000), p2Pa: asNum(inputs.down_pa, 100000),
            massFlowKgS: asNum(inputs.mass_kg_s, 14.85), tempK: asNum(inputs.temperature_k, 410),
            molecularWeight: asNum(inputs.molar_mass_kg_kmol, 21.75), gamma: asNum(inputs.gamma, 1.4),
          },
        },
        { id: "n2", label: "Welded T2.7 Junction", positionM: [3.2, 0.8, 0], kind: "tee", weldType: inputs.weldolet ? "weldolet" : "unreinforced_stub", branchOdMm: brMm },
        { id: "n3", label: "Header Outlet", positionM: [6.4, 0.8, 0], kind: "anchor" },
        { id: "n4", label: "Branch Take-off", positionM: [3.2, 0.8, 2.2], kind: "anchor" },
      ],
      segments: [
        { id: "s1", label: "Source Tailpipe", startNodeId: "n1", endNodeId: "n2", npsLabel: "Main", schedule: "STD", outerDiameterMm: odMm, wallThicknessMm: wallMm, fluidPhase: "gas", fluidDensityKgM3: 18, fluidVelocityMs: 35, speedOfSoundMs: 420, operatingPressurePa: asNum(inputs.down_pa, 1e5), supportClass: "medium" },
        { id: "s2", label: "Header Downstream", startNodeId: "n2", endNodeId: "n3", npsLabel: "Main", schedule: "STD", outerDiameterMm: odMm, wallThicknessMm: wallMm, fluidPhase: "gas", fluidDensityKgM3: 18, fluidVelocityMs: 25, speedOfSoundMs: 420, operatingPressurePa: asNum(inputs.down_pa, 1e5), supportClass: "stiff" },
        { id: "s3", label: "T2.7 Branch", startNodeId: "n2", endNodeId: "n4", npsLabel: "Br", schedule: "40", outerDiameterMm: brMm, wallThicknessMm: Math.max(3, brMm * 0.045), fluidPhase: "gas", fluidDensityKgM3: 18, fluidVelocityMs: 20, speedOfSoundMs: 420, operatingPressurePa: asNum(inputs.down_pa, 1e5), supportClass: "medium_stiff" },
      ],
    };
    return { network: net, report: makeBlankReport(net, lof, "AIV") };
  }

  if (method === "fip_t26") {
    const mainMm = asNum(inputs.main_id_m, 0.154) * 1000 + 14;
    const brIdMm = asNum(inputs.diameter_m, 0.049) * 1000;
    const dlLen = asNum(inputs.length_m, 1.1);
    const net: PipingNetworkSpec = {
      id: "emp_fip_preview",
      name: "Closed Sidebranch Dead-Leg",
      nodes: [
        { id: "n1", label: "Main Upstream", positionM: [0, 0.7, 0], kind: "anchor" },
        { id: "n2", label: "Dead-Leg Tee", positionM: [1.8, 0.7, 0], kind: "dead_leg", deadLeg: { lengthM: dlLen, branchIdMm: brIdMm, chamferedEntrance: false } },
        { id: "n3", label: "Main Downstream", positionM: [3.6, 0.7, 0], kind: "anchor" },
      ],
      segments: [
        { id: "s1", label: "Main Upstream", startNodeId: "n1", endNodeId: "n2", npsLabel: "Main", schedule: "40", outerDiameterMm: mainMm, wallThicknessMm: 7, fluidPhase: "gas", fluidDensityKgM3: asNum(inputs.density_kg_m3, 62), fluidVelocityMs: asNum(inputs.velocity_m_s, 36), speedOfSoundMs: asNum(inputs.sound_m_s, 456), operatingPressurePa: 2e6, supportClass: "stiff" },
        { id: "s2", label: "Main Downstream", startNodeId: "n2", endNodeId: "n3", npsLabel: "Main", schedule: "40", outerDiameterMm: mainMm, wallThicknessMm: 7, fluidPhase: "gas", fluidDensityKgM3: asNum(inputs.density_kg_m3, 62), fluidVelocityMs: asNum(inputs.velocity_m_s, 36), speedOfSoundMs: asNum(inputs.sound_m_s, 456), operatingPressurePa: 2e6, supportClass: "stiff" },
      ],
    };
    return { network: net, report: makeBlankReport(net, lof, "HFAE") };
  }

  if (method === "sbc" || method === "thermowell_ei_t4" || method === "thermowell_ptc193") {
    const isPtc = method === "thermowell_ptc193";
    const odMm = method === "sbc" ? asNum(inputs.od_m, 0.06) * 1000 : isPtc ? asNum(inputs.root_od_mm, 26.5) : asNum(inputs.root_od_m, 0.0265) * 1000;
    const wallMm = method === "sbc" ? Math.max(2, (odMm - asNum(inputs.id_m, 0.049) * 1000) * 0.5) : 5;
    const lenM = method === "sbc" ? asNum(inputs.length_m, 0.35) : isPtc ? asNum(inputs.insertion_m, 0.225) : asNum(inputs.length_m, 0.225);
    const net: PipingNetworkSpec = {
      id: `emp_${method}_preview`,
      name: method === "sbc" ? "Small-Bore Branch Assembly" : "Thermowell Probe Assembly",
      nodes: [
        { id: "n1", label: "Header Left", positionM: [0, 0.6, 0], kind: "anchor" },
        { id: "n2", label: method === "sbc" ? "SBC Root Weld" : "Thermowell Boss", positionM: [1.0, 0.6, 0], kind: "sbc", sbc: { branchOdMm: odMm, branchWallMm: wallMm, overhangLengthM: lenM, cantileverMassKg: asNum(inputs.tip_mass_kg, 4), bracedTwoPlanes: false, socketWelded: true } },
        { id: "n3", label: "Header Right", positionM: [2.0, 0.6, 0], kind: "anchor" },
      ],
      segments: [
        { id: "s1", label: "Parent Header 1", startNodeId: "n1", endNodeId: "n2", npsLabel: "8\"", schedule: "40", outerDiameterMm: 219.1, wallThicknessMm: 8.18, fluidPhase: "gas", fluidDensityKgM3: 24, fluidVelocityMs: 18, speedOfSoundMs: 420, operatingPressurePa: 2e6, supportClass: "stiff" },
        { id: "s2", label: "Parent Header 2", startNodeId: "n2", endNodeId: "n3", npsLabel: "8\"", schedule: "40", outerDiameterMm: 219.1, wallThicknessMm: 8.18, fluidPhase: "gas", fluidDensityKgM3: 24, fluidVelocityMs: 18, speedOfSoundMs: 420, operatingPressurePa: 2e6, supportClass: "stiff" },
      ],
    };
    return { network: net, report: makeBlankReport(net, lof, "SBC") };
  }

  // b313_elbow / transient / cavitation / bs7608_fatigue / benchmarks default 3D bend/spool assembly
  const odMm = asNum(inputs.od_mm, asNum(inputs.pipe_id_m, 0.25) * 1000);
  const wallMm = asNum(inputs.wall_mm, 9.27);
  const reachM = method === "transient" ? Math.min(25, asNum(inputs.reach_m, 8)) : 2.4;
  const isCavOrValve = method === "cavitation" || method === "transient";
  const nodes: PipingNodeSpec[] = [
    { id: "n1", label: method === "transient" ? "Reservoir" : "Inlet", positionM: [0, 0.7, 0], kind: "anchor" },
    { id: "n2", label: isCavOrValve ? "Control Valve" : "Elbow / Weld", positionM: [reachM * 0.5, 0.7, 0], kind: isCavOrValve ? "valve" : "elbow" },
    { id: "n3", label: "Outlet Leg", positionM: [reachM * 0.5, 0.7, -reachM * 0.5], kind: "anchor" },
  ];
  const segments: PipingSegmentSpec[] = [
    { id: "s1", label: "Upstream Leg", startNodeId: "n1", endNodeId: "n2", npsLabel: "10\"", schedule: "40", outerDiameterMm: odMm, wallThicknessMm: wallMm, fluidPhase: "liquid", fluidDensityKgM3: 980, fluidVelocityMs: 4, speedOfSoundMs: 1200, operatingPressurePa: 1.5e6, supportClass: "medium_stiff" },
    { id: "s2", label: "Downstream Leg", startNodeId: "n2", endNodeId: "n3", npsLabel: "10\"", schedule: "40", outerDiameterMm: odMm, wallThicknessMm: wallMm, fluidPhase: "liquid", fluidDensityKgM3: 980, fluidVelocityMs: 4, speedOfSoundMs: 1200, operatingPressurePa: 1.5e6, supportClass: "medium_stiff" },
  ];
  const net: PipingNetworkSpec = { id: `emp_${method}_preview`, name: `3D Component (${method})`, nodes, segments };
  return { network: net, report: makeBlankReport(net, lof, isCavOrValve ? "CAV" : "FIT") };
}
