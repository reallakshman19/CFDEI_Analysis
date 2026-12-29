import {
  mapScheduleToTwMount,
  type AcousticSourceSpec,
  type EmpiricalFieldMap,
  type EmpiricalMethodId,
  type FluidPhase,
  type PipingNetworkSpec,
  type PipingNodeKind,
  type PipingNodeSpec,
  type PipingSegmentSpec,
  type PipingSupportClass,
  type Vec3,
} from "@g3d/core-contracts";

export function createBlankAivFivNetwork(name = "Custom AIV/FIV Network"): PipingNetworkSpec {
  return {
    id: `net_${Date.now().toString(36)}`,
    name,
    description: "Interactive authored AIV/FIV piping model.",
    nodes: [
      {
        id: "n_origin",
        label: "N-100 Source/Inlet",
        positionM: [0, 0.8, 0],
        kind: "valve",
        weldType: "weldolet",
        acousticSource: {
          p1Pa: 65e5,
          p2Pa: 6e5,
          massFlowKgS: 32,
          tempK: 320,
          molecularWeight: 19.5,
          gamma: 1.29,
        },
      },
    ],
    segments: [],
  };
}

export interface ExtrudePipeRunInput {
  fromNodeId: string;
  deltaM: Vec3;
  endLabel: string;
  endKind: PipingNodeKind;
  npsLabel: string;
  schedule: string;
  outerDiameterMm: number;
  wallThicknessMm: number;
  fluidPhase: FluidPhase;
  fluidDensityKgM3: number;
  fluidVelocityMs: number;
  speedOfSoundMs: number;
  fluidViscosityPaS?: number;
  operatingPressurePa: number;
  supportClass: PipingSupportClass;
}

export function extrudePipeRun(
  net: PipingNetworkSpec,
  input: ExtrudePipeRunInput
): { network: PipingNetworkSpec; newNodeId: string; newSegmentId: string } {
  const from = net.nodes.find((n) => n.id === input.fromNodeId);
  if (!from) throw new Error(`Start node "${input.fromNodeId}" not found.`);
  const len = Math.hypot(input.deltaM[0], input.deltaM[1], input.deltaM[2]);
  if (!Number.isFinite(len) || len < 0.05) {
    throw new Error("Run vector magnitude must be >= 0.05 m.");
  }

  const stamp = `${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
  const newNodeId = `n_${net.nodes.length + 1}_${stamp}`;
  const newSegmentId = `s_${net.segments.length + 1}_${stamp}`;
  const pos: Vec3 = [
    Number((from.positionM[0] + input.deltaM[0]).toFixed(3)),
    Number((from.positionM[1] + input.deltaM[1]).toFixed(3)),
    Number((from.positionM[2] + input.deltaM[2]).toFixed(3)),
  ];

  const newNode: PipingNodeSpec = {
    id: newNodeId,
    label: input.endLabel.trim() || `Node-${net.nodes.length + 1}`,
    positionM: pos,
    kind: input.endKind,
    weldType: "unreinforced_stub",
    branchOdMm: input.outerDiameterMm,
    ...(input.endKind === "dead_leg"
      ? { deadLeg: { lengthM: 1.5, branchIdMm: Math.max(25, input.outerDiameterMm * 0.8), chamferedEntrance: false, hostSegmentId: newSegmentId } }
      : {}),
    ...(input.endKind === "sbc"
      ? { sbc: { branchOdMm: 60.3, branchWallMm: 3.91, overhangLengthM: 0.38, cantileverMassKg: 12, bracedTwoPlanes: false, socketWelded: true, hostSegmentId: newSegmentId } }
      : {}),
    ...(input.endKind === "valve" || input.endKind === "psv"
      ? { acousticSource: { p1Pa: 45e5, p2Pa: input.operatingPressurePa, massFlowKgS: 24, tempK: 315, molecularWeight: 20, gamma: 1.3, flFactor: 0.72, vaporPressurePa: 25000, hostSegmentId: newSegmentId } }
      : {}),
  };

  const npsTag = input.npsLabel.endsWith('"') ? input.npsLabel : `${input.npsLabel}"`;
  const seg: PipingSegmentSpec = {
    id: newSegmentId,
    label: `${npsTag} ${input.endLabel.trim() || "Run"}`,
    startNodeId: from.id,
    endNodeId: newNodeId,
    npsLabel: input.npsLabel,
    schedule: input.schedule,
    outerDiameterMm: input.outerDiameterMm,
    wallThicknessMm: input.wallThicknessMm,
    fluidPhase: input.fluidPhase,
    fluidDensityKgM3: input.fluidDensityKgM3,
    fluidVelocityMs: input.fluidVelocityMs,
    speedOfSoundMs: input.speedOfSoundMs,
    fluidViscosityPaS: input.fluidViscosityPaS,
    operatingPressurePa: input.operatingPressurePa,
    supportClass: input.supportClass,
  };

  return {
    network: { ...net, nodes: [...net.nodes, newNode], segments: [...net.segments, seg] },
    newNodeId,
    newSegmentId,
  };
}

export function connectExistingNodes(
  net: PipingNetworkSpec,
  startNodeId: string,
  endNodeId: string,
  opts: Omit<ExtrudePipeRunInput, "fromNodeId" | "deltaM" | "endLabel" | "endKind">
): { network: PipingNetworkSpec; newSegmentId: string } {
  if (startNodeId === endNodeId) throw new Error("Select two distinct nodes to connect.");
  const a = net.nodes.find((n) => n.id === startNodeId);
  const b = net.nodes.find((n) => n.id === endNodeId);
  if (!a || !b) throw new Error("Selected start or end node missing.");
  const segId = `s_${net.segments.length + 1}_${Date.now().toString(36)}`;
  const npsTag = opts.npsLabel.endsWith('"') ? opts.npsLabel : `${opts.npsLabel}"`;
  const seg: PipingSegmentSpec = {
    id: segId,
    label: `${npsTag} ${a.label} -> ${b.label}`,
    startNodeId,
    endNodeId,
    npsLabel: opts.npsLabel,
    schedule: opts.schedule,
    outerDiameterMm: opts.outerDiameterMm,
    wallThicknessMm: opts.wallThicknessMm,
    fluidPhase: opts.fluidPhase,
    fluidDensityKgM3: opts.fluidDensityKgM3,
    fluidVelocityMs: opts.fluidVelocityMs,
    speedOfSoundMs: opts.speedOfSoundMs,
    fluidViscosityPaS: opts.fluidViscosityPaS,
    operatingPressurePa: opts.operatingPressurePa,
    supportClass: opts.supportClass,
  };
  return { network: { ...net, segments: [...net.segments, seg] }, newSegmentId: segId };
}

export function deleteSelectedEntity(
  net: PipingNetworkSpec,
  kind: "node" | "segment",
  id: string
): PipingNetworkSpec {
  if (kind === "segment") {
    return { ...net, segments: net.segments.filter((s) => s.id !== id) };
  }
  return {
    ...net,
    nodes: net.nodes.filter((n) => n.id !== id),
    segments: net.segments.filter((s) => s.startNodeId !== id && s.endNodeId !== id),
  };
}

export function defaultAcousticSource(): AcousticSourceSpec {
  return {
    p1Pa: 65e5,
    p2Pa: 6e5,
    massFlowKgS: 30,
    tempK: 320,
    molecularWeight: 19.5,
    gamma: 1.29,
    flFactor: 0.72,
    vaporPressurePa: 25000,
  };
}

export type PreferredEmpiricalHandoff = "aiv_t27" | "fip_t26" | "sbc" | "thermowell_ei_t4" | "cavitation";

function resolveHandoffSegment(
  node: PipingNodeSpec | undefined,
  seg: PipingSegmentSpec | undefined,
  network: PipingNetworkSpec,
  explicitHostId?: string
): PipingSegmentSpec | undefined {
  if (explicitHostId) return network.segments.find(s=>s.id===explicitHostId&&(!node||s.startNodeId===node.id||s.endNodeId===node.id));
  if (seg && (!node||seg.startNodeId===node.id||seg.endNodeId===node.id)) return seg;
  if (node) {
    const incident = network.segments.filter((s) => s.startNodeId === node.id || s.endNodeId === node.id);
    return incident.reduce<PipingSegmentSpec | undefined>(
      (best, cur) => (!best || cur.outerDiameterMm > best.outerDiameterMm ? cur : best),
      undefined
    );
  }
  return network.segments[0];
}

export function buildEmpiricalHandoffPayload(
  node: PipingNodeSpec | undefined,
  seg: PipingSegmentSpec | undefined,
  network: PipingNetworkSpec,
  preferMethod?: PreferredEmpiricalHandoff
): { method: Exclude<EmpiricalMethodId, "benchmarks">; inputs: EmpiricalFieldMap } {
  if (node?.deadLeg && (!preferMethod || preferMethod === "fip_t26")) {
    const incident = network.segments.filter(s => s.startNodeId === node.id || s.endNodeId === node.id);
    const refSeg = node.deadLeg.hostSegmentId ? incident.find(s=>s.id===node.deadLeg!.hostSegmentId) : incident.length === 1 ? incident[0] : undefined;
    if (refSeg && refSeg.fitInputBasis !== "provisional") {
      const mainIdM = (refSeg.outerDiameterMm - 2 * refSeg.wallThicknessMm) * 0.001;
      const brM = node.deadLeg.branchIdMm * 0.001;
      return {
        method: "fip_t26",
        inputs: {
          density_kg_m3: refSeg.fluidDensityKgM3,
          velocity_m_s: refSeg.fluidVelocityMs,
          viscosity_pa_s: refSeg.fluidViscosityPaS ?? "",
          sound_m_s: refSeg.speedOfSoundMs,
          main_id_m: mainIdM,
          diameter_m: brM,
          length_m: node.deadLeg.lengthM,
          end_correction_factor: 0.4,
        },
      };
    }
    return {method:"fip_t26",inputs:{density_kg_m3:"",velocity_m_s:"",viscosity_pa_s:"",sound_m_s:"",main_id_m:"",diameter_m:node.deadLeg.branchIdMm*0.001,length_m:node.deadLeg.lengthM,end_correction_factor:0.4}};
  }
  if (node?.sbc && (!preferMethod || preferMethod === "sbc")) {
    if(node.sbc.mode === "source_scores")return {method:"sbc",inputs:{sbc_mode:"direct_scores",geometry_score:node.sbc.sourceGeometryScore??"",location_score:node.sbc.sourceLocationScore??"",main_lof:node.sbc.mainLofOverride??""}};
    const base: EmpiricalFieldMap = {
      od_m: node.sbc.branchOdMm * 0.001,
      id_m: Math.max(0.005, (node.sbc.branchOdMm - 2 * node.sbc.branchWallMm) * 0.001),
      length_m: node.sbc.overhangLengthM,
      tip_mass_kg: node.sbc.cantileverMassKg,
      main_lof: node.sbc.mainLofOverride ?? "",
    };
    if (node.sbc.mode === "ei_matrix" && node.sbc.fittingType) {
      return {
        method: "sbc",
        inputs: {
          ...base,
          sbc_mode: "ei_matrix",
          fitting_type: node.sbc.fittingType,
          branch_length_band: node.sbc.branchLengthBand ?? "",
          valve_count: node.sbc.valveCount ?? "",
          parent_schedule_sbc: node.sbc.parentScheduleSbc ?? "",
          sbc_nominal_dia: node.sbc.sbcNominalDia ?? "",
          location_on_parent: node.sbc.locationOnParent ?? "",
        },
      };
    }
    return {
      method: "sbc",
      inputs: {
        ...base,
        sbc_mode: "direct_scores",
        geometry_score: node.sbc.bracedTwoPlanes ? 0.25 : 0.75,
        location_score: 0.9,
      },
    };
  }
  if (node?.thermowell && (!preferMethod || preferMethod === "thermowell_ei_t4")) {
    const tw = node.thermowell;
    const refSeg = resolveHandoffSegment(node, seg, network, tw.hostSegmentId);
    return {
      method: "thermowell_ei_t4",
      inputs: {
        shape: tw.shape,
        length_m: tw.lengthMm * 0.001,
        root_od_m: tw.rootOdMm * 0.001,
        tip_od_m: tw.tipOdMm * 0.001,
        bore_m: tw.boreMm * 0.001,
        ...(tw.reducedLengthMm ? { reduced_length_m: tw.reducedLengthMm * 0.001 } : {}),
        parent_schedule: refSeg ? mapScheduleToTwMount(refSeg.schedule) : "",
        gussets: tw.gussets ? "yes" : "no",
        young_pa: tw.youngPa ?? "",
        solid_density: tw.solidDensityKgM3 ?? "",
        density_kg_m3: refSeg?.fluidDensityKgM3 ?? "",
        viscosity_pa_s: refSeg?.fluidViscosityPaS ?? "",
        velocity_m_s: tw.designVelocityMs ?? refSeg?.fluidVelocityMs ?? "",
      },
    };
  }
  if (node?.acousticSource && preferMethod === "cavitation") {
    return {
      method: "cavitation",
      inputs: {
        phase: "liquid",
        pressure_basis: "absolute",
        p_up_abs_pa: node.acousticSource.p1Pa,
        p_down_abs_pa: node.acousticSource.p2Pa,
        p_vapor_pa: node.acousticSource.vaporPressurePa ?? "",
        valve_fl: node.acousticSource.flFactor ?? "",
      },
    };
  }
  if (node?.acousticSource && (!preferMethod || preferMethod === "aiv_t27")) {
    const refSeg = resolveHandoffSegment(node, seg, network, node.acousticSource.hostSegmentId);
    return {
      method: "aiv_t27",
      inputs: {
        pressure_basis: "absolute",
        up_pa: node.acousticSource.p1Pa,
        down_pa: node.acousticSource.p2Pa,
        mass_kg_s: node.acousticSource.massFlowKgS,
        temperature_k: node.acousticSource.tempK,
        molar_mass_kg_kmol: node.acousticSource.molecularWeight,
        gamma: node.acousticSource.gamma ?? 1.3,
        sonic_factor: node.acousticSource.sonicFactor ?? "",
        low_noise_trim_db: node.acousticSource.lowNoiseTrimDb ?? 0,
        main_od_mm: refSeg?.outerDiameterMm ?? "",
        main_wall_mm: refSeg?.wallThicknessMm ?? "",
        branch_od_mm: node.branchOdMm ?? "",
        weldolet: node.weldType === "weldolet",
      },
    };
  }
  const s = resolveHandoffSegment(node, seg, network);
  const nA = s ? network.nodes.find((n) => n.id === s.startNodeId) : undefined;
  const nB = s ? network.nodes.find((n) => n.id === s.endNodeId) : undefined;
  const spanM = nA && nB ? Math.hypot(nB.positionM[0] - nA.positionM[0], nB.positionM[1] - nA.positionM[1], nB.positionM[2] - nA.positionM[2]) : 6.0;
  const odMm = s?.outerDiameterMm ?? 219.1;
  const wallMm = s?.wallThicknessMm ?? 8.18;
  const idM = (odMm - 2 * wallMm) * 0.001;
  const areaM2 = Math.PI * 0.25 * idM * idM;
  const rho = s?.fluidDensityKgM3 ?? 18;
  const vel = s?.fluidVelocityMs ?? 20;
  return {
    method: "fit",
    inputs: {
      units: "SI",
      phase: s?.fluidPhase === "two_phase" ? "multiphase" : s?.fluidPhase ?? "gas",
      od_m: odMm * 0.001,
      wall_m: wallMm * 0.001,
      id_m: idM,
      span_m: spanM,
      density_kg_m3: rho,
      velocity_m_s: vel,
      mass_flow_kg_s: Number((rho * vel * areaM2).toFixed(4)),
      flow_basis: "velocity",
      viscosity_pa_s: s?.fluidViscosityPaS !== undefined ? s.fluidViscosityPaS : s?.fluidPhase === "gas" ? "" : 0,
      pressure_barg: Number(((s?.operatingPressurePa ?? 10e5) / 1e5).toFixed(4)),
    },
  };
}

export function encodeEmpiricalHandoffUrl(
  node: PipingNodeSpec | undefined,
  seg: PipingSegmentSpec | undefined,
  network: PipingNetworkSpec
): string {
  return `#handoff=${encodeURIComponent(JSON.stringify(buildEmpiricalHandoffPayload(node, seg, network)))}`;
}
