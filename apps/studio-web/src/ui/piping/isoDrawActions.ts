import type { PipingNetworkSpec, PipingSegmentSpec, Vec3 } from "@g3d/core-contracts";
import type { PipingPickHit } from "@g3d/viewport-gpu";
import { connectExistingNodes, deleteSelectedEntity, extrudePipeRun } from "./aivFivNetworkOps";
import { lookupPipeCatalogSection } from "./pipingSpecCatalog";
import { canvasSourceProtected } from "./pipingCanvasActions";
import { promoteJunctionNode, suggestCatalogPart } from "./topoFixEngine";
import {
  buildCommonRouteParams,
  nextNodeLabel,
  roundVec3,
  stampHardwareDimensions,
  type ExtendIsoRouteInput,
  type IsoActionResult,
  type IsoRouteProcessDefaults,
} from "./isoDrawTypes";

export * from "./isoDrawTypes";
export * from "./isoDrawFittingOps";
export * from "./isoDrawOpsExtra";

function applyAutoFittingAtOrigin(
  net: PipingNetworkSpec,
  originId: string,
  newSegId: string,
  outVec: Vec3,
  defaults: IsoRouteProcessDefaults
): { net: PipingNetworkSpec; fittedNote?: string } {
  const origin = net.nodes.find((n) => n.id === originId);
  if (!origin) return { net };
  const incident = net.segments.filter((s) => s.startNodeId === originId || s.endNodeId === originId);
  if (incident.length === 3 && (origin.kind === "free" || origin.kind === "elbow")) {
    const teePart = suggestCatalogPart(
      net,
      { ...origin, kind: "tee" },
      { ratingClass: defaults.ratingClass ?? net.lineClass?.ratingClass }
    );
    return {
      net: promoteJunctionNode(net, originId, teePart),
      fittedNote: `Auto Tee fitted at ${origin.label}`,
    };
  }
  if (incident.length === 2 && (origin.kind === "free" || origin.kind === "elbow")) {
    const prev = incident.find((s) => s.id !== newSegId);
    const otherId = prev ? (prev.startNodeId === originId ? prev.endNodeId : prev.startNodeId) : null;
    const other = otherId ? net.nodes.find((n) => n.id === otherId) : null;
    if (!other) return { net };
    const inVec: Vec3 = [
      origin.positionM[0] - other.positionM[0],
      origin.positionM[1] - other.positionM[1],
      origin.positionM[2] - other.positionM[2],
    ];
    const inLen = Math.hypot(...inVec);
    const outLen = Math.hypot(...outVec);
    if (inLen < 1e-4 || outLen < 1e-4) return { net };
    const cosAngle = Math.max(-1, Math.min(1, (inVec[0] * outVec[0] + inVec[1] * outVec[1] + inVec[2] * outVec[2]) / (inLen * outLen)));
    const turnRad = Math.acos(cosAngle);
    const turnDeg = (turnRad * 180) / Math.PI;
    if (turnDeg >= 5 && turnDeg <= 165) {
      const ratioD = defaults.elbowType === "SR_1_0D" ? 1.0 : 1.5;
      const npsNum = Math.max(0.75, Number(defaults.nps) || 8);
      const radiusM = Math.max(ratioD * npsNum * 0.0254, (defaults.outerDiameterMm * 0.65) / 1000);
      const tDistM = radiusM * Math.tan(turnRad / 2);
      if (inLen > tDistM + 0.05 && outLen > tDistM + 0.05) {
        const updated = {
          ...net,
          nodes: net.nodes.map((n) => (n.id === originId ? { ...n, kind: "elbow" as const } : n)),
        };
        return {
          net: stampHardwareDimensions(updated, originId, defaults),
          fittedNote: `Auto ${ratioD}D elbow at ${origin.label}`,
        };
      }
    }
  }
  return { net };
}

export function resolveIsoProcessDefaults(
  net: PipingNetworkSpec,
  selectedSeg?: PipingSegmentSpec,
  originId?: string
): IsoRouteProcessDefaults {
  const ref = selectedSeg ?? (originId ? net.segments.find(s => s.endNodeId === originId) ?? net.segments.find(s => s.startNodeId === originId) : net.segments.at(-1));
  const nps = (ref?.npsLabel ?? net.lineClass?.nps ?? "8").replace(/[^0-9.]/g, "") || "8";
  const schedule = ref?.schedule ?? net.lineClass?.schedule ?? "40";
  const cat = lookupPipeCatalogSection(nps, schedule);
  return {
    nps,
    schedule,
    outerDiameterMm: ref?.outerDiameterMm ?? cat?.outerDiameterMm ?? 219.1,
    wallThicknessMm: ref?.wallThicknessMm ?? cat?.wallThicknessMm ?? 8.18,
    sectionSource: ref?.sectionSource ?? cat?.sectionSource,
    fluidViscosityPaS: ref?.fluidViscosityPaS,
    fluidPhase: ref?.fluidPhase ?? "gas",
    fluidDensityKgM3: ref?.fluidDensityKgM3 ?? 18,
    fluidVelocityMs: ref?.fluidVelocityMs ?? 24,
    speedOfSoundMs: ref?.speedOfSoundMs ?? 420,
    operatingPressurePa: ref?.operatingPressurePa ?? 20e5,
    supportClass: ref?.supportClass ?? "medium",
    ratingClass: net.lineClass?.ratingClass ?? 300,
    valveStyle: "globe_control",
    elbowType: "LR_1_5D",
  };
}

export function extendIsoRoute(net: PipingNetworkSpec, input: ExtendIsoRouteInput): IsoActionResult | null {
  if (canvasSourceProtected(net)) return null;
  const from = net.nodes.find((n) => n.id === input.fromNodeId);
  if (!from) return null;

  const { defaults } = input;
  const common = buildCommonRouteParams(defaults);

  if (input.snapNodeId && input.snapNodeId !== from.id) {
    const target = net.nodes.find((n) => n.id === input.snapNodeId);
    if (!target) return null;
    if(net.segments.some(s=>[s.startNodeId,s.endNodeId].includes(from.id)&&[s.startNodeId,s.endNodeId].includes(target.id))||Math.hypot(...target.positionM.map((v,i)=>v-from.positionM[i]))<1e-8)
      return {net,selection:{kind:"node",id:from.id},activeNodeId:from.id,label:"Connect ports",notice:"Ports are already connected or coincident."};
    const { network, newSegmentId } = connectExistingNodes(net, from.id, target.id, common);
    const outVec: Vec3 = [
      target.positionM[0] - from.positionM[0],
      target.positionM[1] - from.positionM[1],
      target.positionM[2] - from.positionM[2],
    ];
    const autoRes =
      input.autoFittings !== false
        ? applyAutoFittingAtOrigin(network, from.id, newSegmentId, outVec, defaults)
        : { net: network };
    return {
      net: autoRes.net,
      selection: { kind: "segment", id: newSegmentId },
      activeNodeId: target.id,
      label: `Tie pipe to ${target.label}`,
      notice: autoRes.fittedNote ?? `Connected ${from.label} to ${target.label}`,
    };
  }

  const len = Math.hypot(...input.deltaM);
  if (!Number.isFinite(len) || len < 0.05) return null;

  if(net.nodes.some(n=>n.id!==from.id&&n.positionM.every((v,i)=>Math.abs(v-from.positionM[i]-input.deltaM[i])<1e-8)))
    return {net,selection:{kind:"node",id:from.id},activeNodeId:from.id,label:"Route pipe",notice:"Existing port at target; use magnetic tie to connect."};
  const endKind = input.endKind ?? "free";
  const endLabel = input.endLabel?.trim() || nextNodeLabel(net);
  const { network, newNodeId, newSegmentId } = extrudePipeRun(net, {
    fromNodeId: from.id,
    preserveDimensions: true,
    deltaM: input.deltaM,
    endLabel,
    endKind,
    ...common,
  });

  let finalNet = stampHardwareDimensions(network, newNodeId, defaults);
  let fittedNote: string | undefined;
  if (input.autoFittings !== false) {
    const autoRes = applyAutoFittingAtOrigin(finalNet, from.id, newSegmentId, input.deltaM, defaults);
    finalNet = autoRes.net;
    fittedNote = autoRes.fittedNote;
  }

  return {
    net: finalNet,
    selection: { kind: "node", id: newNodeId },
    activeNodeId: newNodeId,
    label: `Route ${common.npsLabel} to ${endLabel}`,
    notice: fittedNote,
  };
}

export function stretchIsoSegment(net: PipingNetworkSpec, segmentId: string, nextLengthM: number): IsoActionResult | null {
  if (canvasSourceProtected(net) || !Number.isFinite(nextLengthM) || nextLengthM < 0.05) return null;
  const seg = net.segments.find((s) => s.id === segmentId);
  const a = seg ? net.nodes.find((n) => n.id === seg.startNodeId) : undefined;
  const b = seg ? net.nodes.find((n) => n.id === seg.endNodeId) : undefined;
  if (!seg || !a || !b) return null;

  const vec: Vec3 = [b.positionM[0] - a.positionM[0], b.positionM[1] - a.positionM[1], b.positionM[2] - a.positionM[2]];
  const curLen = Math.hypot(...vec);
  if (curLen < 1e-4) return null;
  const shiftDist = nextLengthM - curLen;
  const shift: Vec3 = [(vec[0] / curLen) * shiftDist, (vec[1] / curLen) * shiftDist, (vec[2] / curLen) * shiftDist];

  const downstream = new Set<string>([b.id]);
  for (const cur of downstream) {
    for (const s of net.segments) {
      if (s.id === seg.id) continue;
      const nbr = s.startNodeId === cur ? s.endNodeId : s.endNodeId === cur ? s.startNodeId : null;
      if (nbr && nbr !== a.id) downstream.add(nbr);
    }
  }

  return {
    net: {
      ...net,
      nodes: net.nodes.map((n) =>
        downstream.has(n.id)
          ? { ...n, positionM: roundVec3([n.positionM[0] + shift[0], n.positionM[1] + shift[1], n.positionM[2] + shift[2]]) }
          : n
      ),
    },
    selection: { kind: "segment", id: seg.id },
    activeNodeId: b.id,
    label: `Set span ${nextLengthM.toFixed(3)} m`,
  };
}

export function moveIsoNode(net: PipingNetworkSpec, nodeId: string, pos: Vec3): IsoActionResult | null {
  if (canvasSourceProtected(net) || !pos.every(Number.isFinite)) return null;
  const nextPos = roundVec3(pos);
  if(net.nodes.find(n=>n.id===nodeId)?.positionM.every((v,i)=>v===nextPos[i]))return null;
  return {
    net: { ...net, nodes: net.nodes.map((n) => (n.id === nodeId ? { ...n, positionM: nextPos } : n)) },
    selection: { kind: "node", id: nodeId },
    activeNodeId: nodeId,
    label: `Move ${nodeId}`,
  };
}

export function deleteIsoEntity(net: PipingNetworkSpec, sel: PipingPickHit | null): IsoActionResult | null {
  if (!sel || canvasSourceProtected(net)) return null;
  const nextNet = deleteSelectedEntity(net, sel.kind, sel.id);
  return {
    net: nextNet,
    selection: null,
    activeNodeId: nextNet.nodes[nextNet.nodes.length - 1]?.id ?? null,
    label: `Delete ${sel.kind}`,
  };
}
