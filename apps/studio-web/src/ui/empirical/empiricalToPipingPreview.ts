import type {
  EiFailureMechanism,
  EmpiricalFieldMap,
  EmpiricalResult,
  EmpiricalWorkspaceTabId,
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

function asSigned(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function lofToBand(lof: number | null): LofBand {
  if (lof !== null && lof >= 0.5) return "high";
  if (lof !== null && lof >= 0.3) return "medium";
  return "low";
}

function inferNpsLabel(odMm: number): string {
  const inApprox = Math.max(1, Math.round(odMm / 25.4));
  return `${inApprox}"`;
}

function makeSeg(
  id: string,
  label: string,
  startNodeId: string,
  endNodeId: string,
  outerDiameterMm: number,
  wallThicknessMm: number,
  opts?: Partial<Pick<PipingSegmentSpec, "fluidPhase" | "fluidDensityKgM3" | "fluidVelocityMs" | "speedOfSoundMs" | "operatingPressurePa" | "supportClass">>
): PipingSegmentSpec {
  return {
    id,
    label,
    startNodeId,
    endNodeId,
    npsLabel: inferNpsLabel(outerDiameterMm),
    schedule: "Std",
    outerDiameterMm,
    wallThicknessMm,
    fluidPhase: opts?.fluidPhase ?? "gas",
    fluidDensityKgM3: opts?.fluidDensityKgM3 ?? 18,
    fluidVelocityMs: opts?.fluidVelocityMs ?? 15,
    speedOfSoundMs: opts?.speedOfSoundMs ?? 420,
    operatingPressurePa: opts?.operatingPressurePa ?? 1e6,
    supportClass: opts?.supportClass ?? "medium_stiff",
  };
}

function makePreviewReport(
  spec: PipingNetworkSpec,
  result: EmpiricalResult | null | undefined,
  mech: EiFailureMechanism
): PipingScreeningReport {
  const rawLof = result && typeof result.lof === "number" && Number.isFinite(result.lof) ? result.lof : 0;
  const band = lofToBand(result?.lof ?? null);
  const segRes: PipingScreeningReport["segmentResults"] = {};
  for (const s of spec.segments) {
    segRes[s.id] = {
      segmentId: s.id,
      lengthM: 2,
      innerDiameterMm: Math.max(10, s.outerDiameterMm - 2 * s.wallThicknessMm),
      dOverT: Number((s.outerDiameterMm / Math.max(1, s.wallThicknessMm)).toFixed(2)),
      kineticEnergyPa: 0,
      machNumber: 0.1,
      fvParameter: 0,
      fitLof: rawLof,
      fitBand: band,
      notes: result?.warnings ?? ["Not evaluated yet — click Run Calculation."],
    };
  }
  const nodeRes: PipingScreeningReport["nodeResults"] = {};
  const pwl = typeof result?.values?.pwl_db === "number" ? result.values.pwl_db : 0;
  for (const n of spec.nodes) {
    nodeRes[n.id] = {
      nodeId: n.id,
      aivPwlDb: n.acousticSource ? pwl : 0,
      aivLimitDb: 158,
      aivLof: mech === "AIV" ? rawLof : 0,
      cavitationLof: mech === "CAV" ? rawLof : 0,
      deadLegLof: mech === "HFAE" ? rawLof : 0,
      sbcLof: mech === "SBC" ? rawLof : 0,
      governingMechanism: mech,
      governingLof: rawLof,
      governingBand: band,
      recommendations: result?.warnings ?? [],
    };
  }
  return {
    networkId: spec.id,
    networkName: spec.name,
    evaluatedIso: new Date().toISOString(),
    maxLof: rawLof,
    governingBand: band,
    governingMechanism: mech,
    highRiskCount: band === "high" ? 1 : 0,
    mediumRiskCount: band === "medium" ? 1 : 0,
    segmentResults: segRes,
    nodeResults: nodeRes,
    summaryFindings: result?.warnings ?? ["Preview synchronized with 2D parameters — click Run Calculation."],
  };
}

/** Build a true geometrically scaled 3D PipingNetworkSpec directly from 2D parametric inputs. */
export function buildEmpirical3dPreview(
  method: Exclude<EmpiricalWorkspaceTabId, "benchmarks">,
  inputs: EmpiricalFieldMap,
  result?: EmpiricalResult | null
): { network: PipingNetworkSpec; report: PipingScreeningReport } {
  const dz = asSigned(inputs.route_z_m, 0);
  const dy = asSigned(inputs.elev_y_m, 0);

  if (method === "fit" || method === "mechanical" || method === "multiphase_slug") {
    const odMm = asNum(inputs.od_m, 0.1683) * 1000;
    const wallMm = Math.min(odMm * 0.42, asNum(inputs.wall_m, 0.00711) * 1000);
    const spanM = Math.max(0.5, asNum(inputs.span_m, method === "mechanical" ? 8.0 : 6.4));
    const sup = String(inputs.support ?? "medium_stiff") as PipingSupportClass;
    const isSlug = method === "multiphase_slug";
    const angleRad = (asNum(inputs.bend_angle_deg, 90) * Math.PI) / 180;
    const leg2 = isSlug ? Math.max(1.2, spanM * 0.45) : 0;
    const p2: [number, number, number] = [spanM + leg2 * Math.cos(angleRad), 0.8 + dy, dz + leg2 * Math.sin(angleRad)];
    const nodes: PipingNodeSpec[] = isSlug
      ? [
          { id: "n1", label: "Inlet Anchor", positionM: [0, 0.8, 0], kind: "anchor", supportClass: sup },
          { id: "n2", label: "Slug Elbow", positionM: [spanM, 0.8 + dy, dz], kind: "elbow" },
          { id: "n3", label: "Outlet Guide", positionM: p2, kind: "guide", supportClass: sup },
        ]
      : [
          { id: "n1", label: method === "mechanical" ? "Fixed End" : "Support A", positionM: [0, 0.8, 0], kind: "anchor", supportClass: sup },
          { id: "n2", label: method === "mechanical" && inputs.boundary === "cantilever" ? "Free Tip" : "Support B", positionM: [spanM, 0.8 + dy, dz], kind: method === "mechanical" && inputs.boundary === "cantilever" ? "free" : "guide", supportClass: sup },
        ];
    const segments: PipingSegmentSpec[] = isSlug
      ? [
          makeSeg("s1", "Approach Leg", "n1", "n2", odMm, wallMm, { fluidPhase: "two_phase", fluidDensityKgM3: asNum(inputs.liquid_density_kg_m3, 850), fluidVelocityMs: asNum(inputs.v_sl_m_s, 1.8) + asNum(inputs.v_sg_m_s, 6.5), supportClass: sup }),
          makeSeg("s2", "Turn Leg", "n2", "n3", odMm, wallMm, { fluidPhase: "two_phase", fluidDensityKgM3: asNum(inputs.liquid_density_kg_m3, 850), fluidVelocityMs: asNum(inputs.v_sl_m_s, 1.8) + asNum(inputs.v_sg_m_s, 6.5), supportClass: sup }),
        ]
      : [
          makeSeg("s1", `${method.toUpperCase()} Run`, "n1", "n2", odMm, wallMm, {
            fluidPhase: inputs.phase === "liquid" ? "liquid" : inputs.phase === "multiphase" || inputs.phase === "two_phase" ? "two_phase" : "gas",
            fluidDensityKgM3: asNum(inputs.density_kg_m3, 18),
            fluidVelocityMs: asNum(inputs.velocity_m_s, 15),
            operatingPressurePa: asSigned(inputs.pressure_barg, asSigned(inputs.pressure_bar, 0)) * 1e5,
            supportClass: sup,
          }),
        ];
    const net: PipingNetworkSpec = { id: `emp_${method}_preview`, name: `${method.toUpperCase()} 3D Parametric Pipe`, nodes, segments };
    return { network: net, report: makePreviewReport(net, result, "FIT") };
  }

  if (method === "aiv_t27") {
    const odMm = asNum(inputs.main_od_mm, 508);
    const wallMm = Math.min(odMm * 0.42, asNum(inputs.main_wall_mm, 9.53));
    const branchOd = asNum(inputs.branch_od_mm, 168.3);
    const span = Math.max(2.0, asNum(inputs.span_m, 6.0));
    const st = Math.max(0.15, Math.min(0.85, asNum(inputs.station_frac, 0.45)));
    const p1Pa = asNum(inputs.up_pa, 1e6);
    const p2Pa = asNum(inputs.down_pa, 1e5);
    const net: PipingNetworkSpec = {
      id: "emp_aiv_preview",
      name: "AIV T2.7 Header + Valve Branch",
      nodes: [
        { id: "n1", label: "Header In", positionM: [0, 0.8, 0], kind: "anchor" },
        {
          id: "n2",
          label: "AIV Relief Tee",
          positionM: [span * st, 0.8 + dy * st, dz * st],
          kind: "tee",
          branchOdMm: branchOd,
          acousticSource: { p1Pa, p2Pa, massFlowKgS: asNum(inputs.mass_kg_s, 10), tempK: asNum(inputs.temperature_k, 350), molecularWeight: asNum(inputs.molar_mass_kg_kmol, 20), lowNoiseTrimDb: asSigned(inputs.low_noise_trim_db, 0) },
        },
        { id: "n3", label: "Header Out", positionM: [span, 0.8 + dy, dz], kind: "guide" },
        { id: "n4", label: "Relief Branch", positionM: [span * st, 2.3 + dy * st, dz * st], kind: "valve", branchOdMm: branchOd },
      ],
      segments: [
        makeSeg("s1", "Header Up", "n1", "n2", odMm, wallMm, { operatingPressurePa: p1Pa }),
        makeSeg("s2", "Header Down", "n2", "n3", odMm, wallMm, { operatingPressurePa: p2Pa }),
        makeSeg("s3", "Branch Stem", "n2", "n4", branchOd, Math.max(3, wallMm * 0.75), { operatingPressurePa: p2Pa }),
      ],
    };
    return { network: net, report: makePreviewReport(net, result, "AIV") };
  }

  if (method === "fip_t26") {
    const mainMm = asNum(inputs.main_id_m, 0.154) * 1000 + 14;
    const brMm = asNum(inputs.diameter_m, 0.06) * 1000 + 8;
    const brLen = Math.max(0.15, asNum(inputs.length_m, 1.2));
    const span = Math.max(2.0, asNum(inputs.span_m, 5.0));
    const rho = asNum(inputs.density_kg_m3, 62), vel = asNum(inputs.velocity_m_s, 36), c = asNum(inputs.sound_m_s, 450);
    const net: PipingNetworkSpec = {
      id: "emp_fip_preview",
      name: "FIP T2.6 Header & Closed Dead-Leg",
      nodes: [
        { id: "n1", label: "Main In", positionM: [0, 0.8, 0], kind: "anchor" },
        { id: "n2", label: "Dead-Leg Tee", positionM: [span * 0.5, 0.8 + dy * 0.5, dz * 0.5], kind: "tee", branchOdMm: brMm },
        { id: "n3", label: "Main Out", positionM: [span, 0.8 + dy, dz], kind: "guide" },
        { id: "n4", label: "Dead-Leg Cap", positionM: [span * 0.5, 0.8 + dy * 0.5, dz * 0.5 + brLen], kind: "dead_leg", deadLeg: { lengthM: brLen, branchIdMm: asNum(inputs.diameter_m, 0.06) * 1000, chamferedEntrance: Number(inputs.end_correction_factor ?? 0.4) > 0.42, hostSegmentId: "s1" } },
      ],
      segments: [
        makeSeg("s1", "Header Run 1", "n1", "n2", mainMm, 7.11, { fluidDensityKgM3: rho, fluidVelocityMs: vel, speedOfSoundMs: c }),
        makeSeg("s2", "Header Run 2", "n2", "n3", mainMm, 7.11, { fluidDensityKgM3: rho, fluidVelocityMs: vel, speedOfSoundMs: c }),
        makeSeg("s3", "Closed Stub", "n2", "n4", brMm, 5.5, { fluidDensityKgM3: rho, fluidVelocityMs: 0, speedOfSoundMs: c }),
      ],
    };
    return { network: net, report: makePreviewReport(net, result, "HFAE") };
  }

  if (method === "sbc" || method === "thermowell_ei_t4" || method === "thermowell_ptc193") {
    const isPtc = method === "thermowell_ptc193";
    const len = method === "sbc" ? asNum(inputs.length_m, 0.35) : isPtc ? asNum(inputs.insertion_m, 0.225) : asNum(inputs.length_m, 0.225);
    const rootMm = method === "sbc" ? asNum(inputs.od_m, 0.0603) * 1000 : isPtc ? asNum(inputs.root_od_mm, 26.5) : asNum(inputs.root_od_m, 0.0265) * 1000;
    const tipMm = isPtc ? asNum(inputs.tip_od_mm, 18) : asNum(inputs.tip_od_m, 0.018) * 1000;
    const boreMm = isPtc ? asNum(inputs.bore_id_mm, 8) : asNum(inputs.bore_m, 0.008) * 1000;
    const isSbc = method === "sbc";
    const net: PipingNetworkSpec = {
      id: `emp_${method}_preview`,
      name: isSbc ? "Small Bore Connection Assembly" : "Thermowell Process Nozzle Assembly",
      nodes: [
        { id: "n1", label: "Header Left", positionM: [0, 0.8, 0], kind: "anchor" },
        {
          id: "n2",
          label: isSbc ? "SBC Tap" : "TW Boss",
          positionM: [1.5, 0.8, 0],
          kind: isSbc ? "sbc" : "tee",
          sbc: isSbc ? { hostSegmentId: "s1", overhangLengthM: len, branchOdMm: rootMm, branchWallMm: Math.max(2, (rootMm - asNum(inputs.id_m, 0.0492) * 1000) * 0.5), cantileverMassKg: asNum(inputs.tip_mass_kg, 0), bracedTwoPlanes: Boolean(inputs.gs09_partial_support), socketWelded: true } : undefined,
          thermowell: !isSbc ? { hostSegmentId: "s1", shape: (String(inputs.shape ?? "tapered") as "straight" | "tapered" | "stepped"), rootOdMm: rootMm, tipOdMm: tipMm, boreMm, lengthMm: len * 1000 } : undefined,
        },
        { id: "n3", label: "Header Right", positionM: [3.0, 0.8, 0], kind: "guide" },
        { id: "n4", label: isSbc ? "SBC Tip/Valve" : "TW Tip", positionM: [1.5, 0.8 + (isSbc ? len : -Math.min(0.24, len)), 0], kind: isSbc ? "valve" : "dead_leg", branchOdMm: rootMm },
      ],
      segments: [
        makeSeg("s1", "Parent Header 1", "n1", "n2", 273.1, 9.27, { fluidVelocityMs: asNum(inputs.fluid_velocity_ms ?? inputs.velocity_m_s, 12), fluidDensityKgM3: asNum(inputs.fluid_density_kg_m3 ?? inputs.density_kg_m3, 20) }),
        makeSeg("s2", "Parent Header 2", "n2", "n3", 273.1, 9.27),
        makeSeg("s3", isSbc ? "SBC Branch" : "Thermowell Shank", "n2", "n4", rootMm, isSbc ? 4.5 : Math.max(2, (rootMm - boreMm) * 0.5)),
      ],
    };
    return { network: net, report: makePreviewReport(net, result, "SBC") };
  }

  const odMm = asNum(inputs.od_mm, asNum(inputs.pipe_id_m, 0.25) * 1000 + 18);
  const wallMm = Math.min(odMm * 0.42, asNum(inputs.wall_mm, 9.27));
  const bendR = asNum(inputs.bend_radius_m, 0.38);
  const spanM = Math.max(1.8, method === "transient" ? Math.min(40, asNum(inputs.reach_m, 12)) : Math.max(2.0, bendR * 4.5));
  const angleRad = (asNum(inputs.bend_angle_deg, 90) * Math.PI) / 180;
  const plane = String(inputs.bend_plane ?? "XZ");
  const leg2 = Math.max(1.5, spanM * 0.65);
  const pElbow: [number, number, number] = [spanM, 0.8 + dy, dz];
  const pOut: [number, number, number] =
    plane === "XY"
      ? [pElbow[0] + leg2 * Math.cos(angleRad), pElbow[1] + leg2 * Math.sin(angleRad), pElbow[2]]
      : plane === "YZ"
        ? [pElbow[0], pElbow[1] + leg2 * Math.sin(angleRad), pElbow[2] + leg2 * Math.cos(angleRad)]
        : [pElbow[0] + leg2 * Math.cos(angleRad), pElbow[1], pElbow[2] + leg2 * Math.sin(angleRad)];
  const isCav = method === "cavitation";
  const net: PipingNetworkSpec = {
    id: `emp_${method}_preview`,
    name: method === "bs7608_fatigue" ? "BS 7608 Welded Joint Detail" : isCav ? "Cavitation Control Valve Run" : "3D Parametric Spool & Elbow",
    nodes: [
      { id: "n1", label: "Upstream Anchor", positionM: [0, 0.8, 0], kind: "anchor" },
      { id: "n2", label: isCav ? "Control Valve" : method === "bs7608_fatigue" ? "Welded Junction" : `Elbow ${Math.round((angleRad * 180) / Math.PI)}°`, positionM: pElbow, kind: isCav ? "valve" : method === "bs7608_fatigue" ? "tee" : "elbow" },
      { id: "n3", label: "Downstream Guide", positionM: pOut, kind: "guide" },
    ],
    segments: [
      makeSeg("s1", "Leg 1", "n1", "n2", odMm, wallMm, { fluidPhase: "liquid", fluidDensityKgM3: asNum(inputs.density_kg_m3, 1000), speedOfSoundMs: asNum(inputs.wave_speed_m_s, 1000), operatingPressurePa: asNum(inputs.pressure_bar, asNum(inputs.p_up_abs_pa, 20e5) / 1e5) * 1e5 }),
      makeSeg("s2", "Leg 2", "n2", "n3", odMm, wallMm, { fluidPhase: "liquid", operatingPressurePa: asNum(inputs.p_down_abs_pa, 2e5) }),
    ],
  };
  return { network: net, report: makePreviewReport(net, result, isCav ? "CAV" : "FIT") };
}

/** Update persistent 3D PipingNetworkSpec in place without discarding unrelated nodes, supports, or assemblyInputs. */
export function syncPreviewIntoPipingNetwork(
  existing: PipingNetworkSpec,
  method: Exclude<EmpiricalWorkspaceTabId, "benchmarks">,
  inputs: EmpiricalFieldMap
): PipingNetworkSpec {
  if (existing.segments.length === 0) return buildEmpirical3dPreview(method, inputs).network;
  const segments = existing.segments.map((s) => ({ ...s }));
  const nodes = existing.nodes.map((n) => ({ ...n, positionM: [...n.positionM] as [number, number, number] }));
  const seg0 = segments[0];
  if (inputs.od_m !== undefined) seg0.outerDiameterMm = Number((asNum(inputs.od_m, seg0.outerDiameterMm / 1000) * 1000).toFixed(3));
  if (inputs.wall_m !== undefined) seg0.wallThicknessMm = Number((asNum(inputs.wall_m, seg0.wallThicknessMm / 1000) * 1000).toFixed(3));
  if (inputs.main_od_mm !== undefined) seg0.outerDiameterMm = asNum(inputs.main_od_mm, seg0.outerDiameterMm);
  if (inputs.main_wall_mm !== undefined) seg0.wallThicknessMm = asNum(inputs.main_wall_mm, seg0.wallThicknessMm);
  if (inputs.od_mm !== undefined) seg0.outerDiameterMm = asNum(inputs.od_mm, seg0.outerDiameterMm);
  if (inputs.wall_mm !== undefined) seg0.wallThicknessMm = asNum(inputs.wall_mm, seg0.wallThicknessMm);
  if (inputs.density_kg_m3 !== undefined) seg0.fluidDensityKgM3 = asNum(inputs.density_kg_m3, seg0.fluidDensityKgM3);
  if (inputs.velocity_m_s !== undefined) seg0.fluidVelocityMs = asNum(inputs.velocity_m_s, seg0.fluidVelocityMs);
  if (inputs.support !== undefined && (method === "fit" || method === "mechanical")) {
    seg0.supportClass = String(inputs.support) as PipingSupportClass;
  }
  const nStart = nodes.find((n) => n.id === seg0.startNodeId);
  const nEnd = nodes.find((n) => n.id === seg0.endNodeId);
  if (nStart && nEnd && (inputs.span_m !== undefined || inputs.route_z_m !== undefined || inputs.elev_y_m !== undefined)) {
    const L = Math.max(0.4, asNum(inputs.span_m, Math.hypot(nEnd.positionM[0] - nStart.positionM[0], nEnd.positionM[1] - nStart.positionM[1], nEnd.positionM[2] - nStart.positionM[2])));
    const dz = asSigned(inputs.route_z_m, nEnd.positionM[2] - nStart.positionM[2]);
    const dy = asSigned(inputs.elev_y_m, nEnd.positionM[1] - nStart.positionM[1]);
    const dx = Math.sqrt(Math.max(0.04, L * L - dy * dy - dz * dz));
    nEnd.positionM = [nStart.positionM[0] + dx, nStart.positionM[1] + dy, nStart.positionM[2] + dz];
  }
  const deadNode = nodes.find((n) => n.deadLeg);
  if (deadNode?.deadLeg && method === "fip_t26") {
    deadNode.deadLeg = {
      ...deadNode.deadLeg,
      lengthM: asNum(inputs.length_m, deadNode.deadLeg.lengthM),
      branchIdMm: asNum(inputs.diameter_m, deadNode.deadLeg.branchIdMm / 1000) * 1000,
    };
  }
  return { ...existing, nodes, segments };
}
