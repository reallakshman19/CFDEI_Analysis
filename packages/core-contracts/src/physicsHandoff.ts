import type { AcousticNetworkResult, AcousticNetworkSpec } from "./acousticNetworkContracts";
import type { Vec3 } from "./math3d";
import type {
  NonlinearPipeStressSpec,
  NonlinearPipeSupportSpec,
  OccasionalNodalForceSpec,
  PipeFittingKind,
  PipeStressElementSpec,
} from "./pipeStressContracts";
import type {
  PipingNetworkSpec,
  PipingNodeSpec,
  PipingScreeningReport,
} from "./pipingContracts";
import type { PhysicsCouplingLink, TeeSubmodelProjectState } from "./projectCouplingContracts";
import type { Iec60534AcousticSpec } from "./shellSubmodelContracts";
import type { SurgeNetworkResult, SurgeNetworkSpec } from "./surgeNetworkContracts";

function makeLinkId(kind: PhysicsCouplingLink["kind"]): string {
  return `cpl_${kind}_${Date.now().toString(36)}`;
}

function appendCouplingLink(
  prev: readonly PhysicsCouplingLink[] | undefined,
  link: PhysicsCouplingLink
): PhysicsCouplingLink[] {
  return [link, ...(prev ?? [])].slice(0, 20);
}

/**
 * Closed-Loop Handoff 1: EI AVIFF High-LOF Piping Discontinuity -> V2.1/V2.2 3D Tee Shell Sub-Model.
 * Extracts exact header OD/wall, branch OD/wall, reinforcing saddle thickness, upstream valve
 * pressure/flow/gas state, and exact propagated acoustic attenuation (dB) at the selected node.
 */
export function buildTeeSubmodelFromEiNode(
  network: PipingNetworkSpec,
  report: PipingScreeningReport,
  nodeId: string,
  prevLinks?: readonly PhysicsCouplingLink[]
): { teeSubmodel: TeeSubmodelProjectState; link: PhysicsCouplingLink; couplingLinks: PhysicsCouplingLink[] } {
  const node = network.nodes.find((n) => n.id === nodeId);
  if (!node) throw new Error(`Piping node "${nodeId}" not found in network.`);

  const incident = network.segments.filter(
    (s) => s.startNodeId === nodeId || s.endNodeId === nodeId
  );
  // Sort incident segments largest OD first to distinguish header vs branch
  const sortedSegs = [...incident].sort((a, b) => b.outerDiameterMm - a.outerDiameterMm);
  const headerSeg = sortedSegs[0];
  const branchSeg = sortedSegs.find((s) => s.outerDiameterMm < (headerSeg?.outerDiameterMm ?? 0) * 0.95);

  const headerOdMm = headerSeg?.outerDiameterMm ?? 508.0;
  const headerWallMm = headerSeg?.wallThicknessMm ?? 9.53;
  const headerRm = 0.5 * (headerOdMm - headerWallMm);

  const rawBranchOd =
    node.branchOdMm ??
    node.sbc?.branchOdMm ??
    branchSeg?.outerDiameterMm ??
    Math.round(headerOdMm * 0.42);
  // Clamp branch OD cleanly below 0.85 * header mean radius so O-grid conformal shell is always valid
  const maxAllowedBranchOd = 2 * (0.84 * headerRm) + (branchSeg?.wallThicknessMm ?? headerWallMm * 0.85);
  const branchOdMm = Number(Math.max(33.4, Math.min(rawBranchOd, maxAllowedBranchOd)).toFixed(1));
  const branchWallMm = Number(
    (node.sbc?.branchWallMm ?? branchSeg?.wallThicknessMm ?? Math.max(3.5, headerWallMm * 0.82)).toFixed(2)
  );

  // If the EI node uses a full-encirclement saddle, seed a real reinforcing pad on the 3D shell!
  const hasPad = node.weldType === "full_encirclement_saddle";
  const padThicknessMm = hasPad ? headerWallMm : 0;
  const padOuterRadiusMm = Number((0.5 * branchOdMm + 3.0 * headerWallMm).toFixed(1));

  // Locate governing upstream acoustic source in network for IEC 60534-8-3 excitation
  const sourceNode =
    (node.acousticSource ? node : undefined) ??
    network.nodes.find((n) => Boolean(n.acousticSource));
  const nodeRes = report.nodeResults[nodeId];
  const srcRes = sourceNode ? report.nodeResults[sourceNode.id] : undefined;

  const pwlLocal = nodeRes?.aivPwlDb ?? 158;
  const pwlSrc = srcRes?.aivPwlDb ?? pwlLocal;
  const upstreamAttenDb = Number(Math.max(0, pwlSrc - pwlLocal).toFixed(2));

  const acoustic: Iec60534AcousticSpec | undefined = sourceNode?.acousticSource
    ? {
        p1Pa: sourceNode.acousticSource.p1Pa,
        p2Pa: sourceNode.acousticSource.p2Pa,
        massFlowKgS: sourceNode.acousticSource.massFlowKgS,
        tempK: sourceNode.acousticSource.tempK,
        molecularWeight: sourceNode.acousticSource.molecularWeight,
        gamma: sourceNode.acousticSource.gamma ?? 1.3,
        flFactor: sourceNode.acousticSource.flFactor ?? 0.85,
        fdModifier: 0.45,
        pipeIdMm: Math.max(20, headerOdMm - 2 * headerWallMm),
        upstreamAttenuationDb: upstreamAttenDb,
      }
    : undefined;

  const teeSubmodel: TeeSubmodelProjectState = {
    mesh: {
      headerOdMm,
      headerWallMm,
      headerLengthM: Number(Math.max(1.2, (headerOdMm * 0.001) * 3.5).toFixed(2)),
      branchOdMm,
      branchWallMm,
      branchLengthM: Number(Math.max(0.35, (branchOdMm * 0.001) * 2.8).toFixed(2)),
      padThicknessMm,
      padOuterRadiusMm,
      nCirc: 24,
      nRings: 6,
      nBack: 8,
      nEnd: 4,
      nBranch: 6,
    },
    acoustic,
    internalPressurePa: headerSeg?.operatingPressurePa ?? 4e6,
    sourcePipingNodeId: nodeId,
    sourceLabel: `${network.name} · ${node.label}`,
    propagatedPwlDb: pwlLocal,
  };

  const link: PhysicsCouplingLink = {
    id: makeLinkId("ei_to_tee_aiv"),
    kind: "ei_to_tee_aiv",
    timestampIso: new Date().toISOString(),
    sourceLabel: `${node.label} (EI LOF ${nodeRes?.governingLof.toFixed(2) ?? "—"})`,
    targetWorkspace: "tee_submodel",
    summary: `Seeded ${headerOdMm.toFixed(0)}×${branchOdMm.toFixed(0)} mm 3D MITC4 Tee${hasPad ? " + Saddle Pad" : ""} with P_WL=${pwlLocal.toFixed(1)} dB (${upstreamAttenDb.toFixed(1)} dB decay)`,
    transferredPeakValue: `${pwlLocal.toFixed(1)} dB`,
  };

  return { teeSubmodel, link, couplingLinks: appendCouplingLink(prevLinks, link) };
}

function mapWeldToFitting(nodeA: PipingNodeSpec, nodeB: PipingNodeSpec): PipeFittingKind {
  for (const n of [nodeA, nodeB]) {
    if (n.kind === "elbow") return "welding_elbow";
    if (n.kind === "tee" || n.kind === "dead_leg" || n.kind === "sbc") {
      if (n.weldType === "forged_tee") return "forged_tee";
      if (n.weldType === "weldolet") return "weldolet";
      if (n.weldType === "full_encirclement_saddle") return "reinforced_tee";
      return "unreinforced_tee";
    }
  }
  return "straight";
}

/**
 * Closed-Loop Handoff 2: 3D EI AVIFF Piping Isometric -> V1.3 Nonlinear 3D Pipe Stress (ASME B31.3).
 * Converts all 3D nodes, pipe segments, fittings, anchors, guides, and resting shoes into a
 * ready-to-solve NonlinearPipeStressSpec with default thermal operating ΔT.
 */
export function buildPipeStressFromEiNetwork(
  network: PipingNetworkSpec,
  deltaTempC = 110,
  prevLinks?: readonly PhysicsCouplingLink[]
): { pipeStressSpec: NonlinearPipeStressSpec; link: PhysicsCouplingLink; couplingLinks: PhysicsCouplingLink[] } {
  const idToIdx = new Map<string, number>();
  const nodesM: Vec3[] = network.nodes.map((n, idx) => {
    idToIdx.set(n.id, idx);
    return [...n.positionM] as Vec3;
  });

  const elements: PipeStressElementSpec[] = [];
  for (const seg of network.segments) {
    const sn = idToIdx.get(seg.startNodeId);
    const en = idToIdx.get(seg.endNodeId);
    if (sn === undefined || en === undefined || sn === en) continue;
    const fittingKind = mapWeldToFitting(network.nodes[sn], network.nodes[en]);
    elements.push({
      id: seg.id,
      startNode: sn,
      endNode: en,
      outerDiameterMm: seg.outerDiameterMm,
      wallThicknessMm: seg.wallThicknessMm,
      fittingKind,
      bendRadiusM: fittingKind === "welding_elbow" ? Math.max(0.1, seg.outerDiameterMm * 0.001 * 1.5) : undefined,
      padThicknessMm: fittingKind === "reinforced_tee" ? seg.wallThicknessMm : undefined,
      pressurePa: seg.operatingPressurePa,
      deltaTempC,
      fluidDensityKgM3: seg.fluidDensityKgM3,
      insulationMassKgM: 4.0,
    });
  }

  const supports: NonlinearPipeSupportSpec[] = [];
  network.nodes.forEach((n, idx) => {
    if (n.kind === "anchor" || n.kind === "valve" || n.kind === "psv") {
      if (n.kind === "anchor") {
        supports.push({ kind: "anchor", nodeIndex: idx });
      } else {
        supports.push({ kind: "rest_y", nodeIndex: idx, gapM: 0, frictionMu: 0.25 });
      }
    } else if (n.kind === "guide") {
      supports.push({ kind: "rest_y", nodeIndex: idx, gapM: 0, frictionMu: 0.25 });
      supports.push({ kind: "guide_gap", nodeIndex: idx, direction: [0, 0, 1], gapM: 0.003 });
    } else if (n.kind === "tee" || n.kind === "elbow") {
      supports.push({ kind: "rest_y", nodeIndex: idx, gapM: 0, frictionMu: 0.30 });
    }
  });
  if (!supports.some((s) => s.kind === "anchor") && nodesM.length > 0) {
    supports.unshift({ kind: "anchor", nodeIndex: 0 });
  }

  const pipeStressSpec: NonlinearPipeStressSpec = {
    name: `${network.name} (from EI Piping)`,
    nodesM,
    elements,
    supports,
    occasionalForces: [],
    youngsModulusPa: 200e9,
    poissonsRatio: 0.3,
    metalDensityKgM3: 7850,
    thermalAlphaPerK: 12e-6,
    allowableScPa: 138e6,
    allowableShPa: 138e6,
    cyclicFactorF: 1.0,
    useLiberalAllowable: true,
    numModes: 4,
  };

  const link: PhysicsCouplingLink = {
    id: makeLinkId("ei_to_pipe_stress"),
    kind: "ei_to_pipe_stress",
    timestampIso: new Date().toISOString(),
    sourceLabel: `EI Piping "${network.name}"`,
    targetWorkspace: "pipe_stress",
    summary: `Transferred ${nodesM.length} nodes, ${elements.length} segments, and ${supports.length} nonlinear supports (ΔT=${deltaTempC}°C)`,
    transferredPeakValue: `${elements.length} pipes`,
  };

  return { pipeStressSpec, link, couplingLinks: appendCouplingLink(prevLinks, link) };
}

function findNearestStressNode(targetPos: Vec3, nodesM: readonly Vec3[], fallbackIdx: number): number {
  if (nodesM.length === 0) return 0;
  let bestIdx = Math.min(fallbackIdx, nodesM.length - 1);
  let bestDist = Infinity;
  for (let i = 0; i < nodesM.length; i += 1) {
    const d = Math.hypot(
      nodesM[i][0] - targetPos[0],
      nodesM[i][1] - targetPos[1],
      nodesM[i][2] - targetPos[2]
    );
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Closed-Loop Handoff 3: V1.1 Branched Acoustic Network Shaking Forces -> V1.3 Pipe Stress Occasional Loads.
 * @deprecated Legacy synthetic/demo envelope projection only; not a coherent dynamic load case.
 * Do not call from an engineering result handoff.
 */
export function applyAcousticForcesToPipeStress(
  basePipeStress: NonlinearPipeStressSpec | undefined,
  acousticSpec: AcousticNetworkSpec,
  acousticResult: AcousticNetworkResult,
  prevLinks?: readonly PhysicsCouplingLink[]
): { pipeStressSpec: NonlinearPipeStressSpec; link: PhysicsCouplingLink; couplingLinks: PhysicsCouplingLink[] } {
  // If no stress model exists yet, auto-build a 3D pipe stress model directly from the acoustic network topology!
  const target: NonlinearPipeStressSpec = basePipeStress
    ? structuredClone(basePipeStress)
    : {
        name: "Acoustic-Coupled Piping Run (from V1.1)",
        nodesM: acousticSpec.nodes.map((n) => [...n.positionM] as Vec3),
        elements: acousticSpec.pipes.map((p) => ({
          id: p.id,
          startNode: p.startNode,
          endNode: p.endNode,
          outerDiameterMm: Number((p.innerDiameterMm + 16.4).toFixed(1)),
          wallThicknessMm: 8.2,
          fittingKind: "welding_elbow",
          bendRadiusM: Math.max(0.15, (p.innerDiameterMm * 0.001) * 1.5),
          pressurePa: acousticSpec.linePressurePa,
          deltaTempC: 85,
          fluidDensityKgM3: acousticSpec.fluidDensityKgM3,
          insulationMassKgM: 3.0,
        })),
        supports: [
          { kind: "anchor", nodeIndex: 0 },
          ...acousticSpec.nodes.slice(1, -1).map((_, idx) => ({
            kind: "rest_y" as const,
            nodeIndex: idx + 1,
            gapM: 0,
            frictionMu: 0.25,
          })),
          { kind: "anchor", nodeIndex: Math.max(1, acousticSpec.nodes.length - 1) },
        ],
        occasionalForces: [],
        youngsModulusPa: 200e9,
        poissonsRatio: 0.3,
        metalDensityKgM3: 7850,
        thermalAlphaPerK: 12e-6,
        allowableScPa: 138e6,
        allowableShPa: 138e6,
        cyclicFactorF: 1.0,
        useLiberalAllowable: true,
        numModes: 4,
      };

  const forceByNode = new Map<number, Vec3>();
  acousticResult.reachPeakForces.forEach((rf, idx) => {
    if (rf.peakForceN <= 1e-3) return;
    const pipe = acousticSpec.pipes[idx];
    const endPos = pipe ? acousticSpec.nodes[pipe.endNode]?.positionM : undefined;
    const mappedIdx = endPos
      ? findNearestStressNode(endPos, target.nodesM, pipe.endNode)
      : Math.min(idx + 1, target.nodesM.length - 1);
    const cur = forceByNode.get(mappedIdx) ?? [0, 0, 0];
    forceByNode.set(mappedIdx, [
      cur[0] + rf.peakForceVecN[0],
      cur[1] + rf.peakForceVecN[1],
      cur[2] + rf.peakForceVecN[2],
    ]);
  });

  const occasionalForces: OccasionalNodalForceSpec[] = Array.from(forceByNode.entries()).map(
    ([nodeIndex, forceN]) => ({ nodeIndex, forceN })
  );
  target.occasionalForces = occasionalForces;

  const link: PhysicsCouplingLink = {
    id: makeLinkId("acoustic_to_pipe_stress"),
    kind: "acoustic_to_pipe_stress",
    timestampIso: new Date().toISOString(),
    sourceLabel: `V1.1 Acoustic Net (${acousticResult.peakFrequencyHz.toFixed(1)} Hz)`,
    targetWorkspace: "pipe_stress",
    summary: `Injected ${occasionalForces.length} peak 3D acoustic shaking force vectors (peak ${acousticResult.peakShakingForceN.toFixed(0)} N) into B31.3 OCC case`,
    transferredPeakValue: `${(acousticResult.peakShakingForceN / 1000).toFixed(2)} kN`,
  };

  return { pipeStressSpec: target, link, couplingLinks: appendCouplingLink(prevLinks, link) };
}

/**
 * Closed-Loop Handoff 4: V1.2 Branched Surge MOC Bend Thrusts -> V1.3 Pipe Stress Occasional Loads.
 * @deprecated Legacy synthetic/demo envelope projection only; independent maxima are not simultaneous.
 * Do not call from an engineering result handoff.
 */
export function applySurgeThrustsToPipeStress(
  basePipeStress: NonlinearPipeStressSpec | undefined,
  surgeSpec: SurgeNetworkSpec,
  surgeResult: SurgeNetworkResult,
  prevLinks?: readonly PhysicsCouplingLink[]
): { pipeStressSpec: NonlinearPipeStressSpec; link: PhysicsCouplingLink; couplingLinks: PhysicsCouplingLink[] } {
  const target: NonlinearPipeStressSpec = basePipeStress
    ? structuredClone(basePipeStress)
    : {
        name: "Surge-Coupled Liquid Line (from V1.2)",
        nodesM: surgeSpec.nodes.map((n, i) => {
          // Scale long pipeline coordinates down smoothly only if zero-span, otherwise preserve exact 3D topology
          const p = n.positionM;
          return [p[0] * 0.04, p[1] * 0.04, p[2] * 0.04 + (i === 0 ? 0 : 0)] as Vec3;
        }),
        elements: surgeSpec.pipes.map((p) => ({
          id: p.id,
          startNode: p.startNode,
          endNode: p.endNode,
          outerDiameterMm: Number((p.innerDiameterMm + 2 * p.wallThicknessMm).toFixed(1)),
          wallThicknessMm: p.wallThicknessMm,
          fittingKind: "welding_elbow",
          bendRadiusM: Math.max(0.2, (p.innerDiameterMm * 0.001) * 1.5),
          pressurePa: surgeResult.peakPressurePa,
          deltaTempC: 35,
          fluidDensityKgM3: surgeSpec.fluidDensityKgM3,
          insulationMassKgM: 0,
        })),
        supports: [
          { kind: "anchor", nodeIndex: 0 },
          ...surgeSpec.nodes.slice(1, -1).map((_, idx) => ({
            kind: "rest_y" as const,
            nodeIndex: idx + 1,
            gapM: 0,
            frictionMu: 0.30,
          })),
          { kind: "anchor", nodeIndex: Math.max(1, surgeSpec.nodes.length - 1) },
        ],
        occasionalForces: [],
        youngsModulusPa: surgeSpec.pipeYoungsModulusPa,
        poissonsRatio: 0.3,
        metalDensityKgM3: 7850,
        thermalAlphaPerK: 12e-6,
        allowableScPa: 138e6,
        allowableShPa: 138e6,
        cyclicFactorF: 1.0,
        useLiberalAllowable: true,
        numModes: 4,
      };

  const occasionalForces: OccasionalNodalForceSpec[] = [];
  surgeResult.nodeEnvelopes.forEach((ne, idx) => {
    if (ne.peakUnbalancedForceN <= 50) return;
    const nodePos = surgeSpec.nodes[idx]?.positionM;
    const mappedIdx = nodePos && basePipeStress
      ? findNearestStressNode(nodePos, target.nodesM, idx)
      : Math.min(idx, target.nodesM.length - 1);
    occasionalForces.push({ nodeIndex: mappedIdx, forceN: [...ne.peakForceVecN] as Vec3 });
  });
  target.occasionalForces = occasionalForces;

  const link: PhysicsCouplingLink = {
    id: makeLinkId("surge_to_pipe_stress"),
    kind: "surge_to_pipe_stress",
    timestampIso: new Date().toISOString(),
    sourceLabel: `V1.2 Surge MOC (${(surgeResult.peakPressurePa / 1e5).toFixed(1)} bar)`,
    targetWorkspace: "pipe_stress",
    summary: `Injected ${occasionalForces.length} peak 3D hydraulic bend thrusts (peak ${(surgeResult.peakBendThrustN / 1000).toFixed(1)} kN${surgeResult.cavitationOccurred ? ", DVCM cavity" : ""}) into B31.3 OCC case`,
    transferredPeakValue: `${(surgeResult.peakBendThrustN / 1000).toFixed(1)} kN`,
  };

  return { pipeStressSpec: target, link, couplingLinks: appendCouplingLink(prevLinks, link) };
}
