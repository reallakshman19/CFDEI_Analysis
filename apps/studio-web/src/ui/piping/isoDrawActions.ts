import type {
  AsmeFlangeClass,
  FluidPhase,
  PipingNetworkSpec,
  PipingNodeKind,
  PipingNodeSpec,
  PipingSegmentSpec,
  PipingSupportClass,
  Vec3,
} from "@g3d/core-contracts";
import type { PipingPickHit } from "@g3d/viewport-gpu";
import { connectExistingNodes, deleteSelectedEntity, extrudePipeRun } from "./aivFivNetworkOps";
import { lookupAsmeB169Reducer, lookupPipeCatalogSection, type ElbowRadiusType, type ValveStyle } from "./pipingSpecCatalog";
import { canvasSourceProtected } from "./pipingCanvasActions";
import { applyInstalledDimension, promoteJunctionNode, suggestCatalogPart } from "./topoFixEngine";

export interface IsoRouteProcessDefaults {
  nps: string;
  schedule: string;
  outerDiameterMm: number;
  wallThicknessMm: number;
  fluidPhase: FluidPhase;
  fluidDensityKgM3: number;
  fluidVelocityMs: number;
  speedOfSoundMs: number;
  operatingPressurePa: number;
  supportClass: PipingSupportClass;
  ratingClass?: AsmeFlangeClass;
  valveStyle?: ValveStyle;
  elbowType?: ElbowRadiusType;
}

export interface ExtendIsoRouteInput {
  fromNodeId: string;
  deltaM: Vec3;
  snapNodeId?: string | null;
  endKind?: PipingNodeKind;
  endLabel?: string;
  autoFittings?: boolean;
  defaults: IsoRouteProcessDefaults;
}

export interface IsoActionResult {
  net: PipingNetworkSpec;
  selection: PipingPickHit | null;
  activeNodeId: string | null;
  label: string;
  notice?: string;
}

function roundVec3(v: Vec3): Vec3 {
  return [Number(v[0].toFixed(3)), Number(v[1].toFixed(3)), Number(v[2].toFixed(3))];
}

function nextNodeLabel(net: PipingNetworkSpec, prefix = "N"): string {
  const used = new Set(net.nodes.map((n) => n.label));
  let idx = net.nodes.length + 1;
  while (used.has(`${prefix}-${idx}`)) idx += 1;
  return `${prefix}-${idx}`;
}

function stampHardwareDimensions(
  net: PipingNetworkSpec,
  nodeId: string,
  defaults: IsoRouteProcessDefaults
): PipingNetworkSpec {
  const node = net.nodes.find((n) => n.id === nodeId);
  if (!node) return net;
  if (node.kind === "anchor" || node.kind === "guide") {
    const family = node.kind === "anchor" ? "ANCHOR" : "GUIDE";
    return {
      ...net,
      nodes: net.nodes.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              supportClass: node.kind === "anchor" ? "stiff" : "medium_stiff",
              supports: [{ id: `${nodeId}_${family.toLowerCase()}`, family, tag: node.label }],
            }
          : n
      ),
    };
  }
  const part = suggestCatalogPart(net, node, {
    ratingClass: defaults.ratingClass ?? net.lineClass?.ratingClass,
    valveStyle: defaults.valveStyle ?? "globe_control",
    elbowType: defaults.elbowType ?? "LR_1_5D",
  });
  return part ? applyInstalledDimension(net, nodeId, part) : net;
}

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
  selectedSeg?: PipingSegmentSpec
): IsoRouteProcessDefaults {
  const ref = selectedSeg ?? net.segments[net.segments.length - 1];
  const nps = (ref?.npsLabel ?? net.lineClass?.nps ?? "8").replace(/[^0-9.]/g, "") || "8";
  const schedule = ref?.schedule ?? net.lineClass?.schedule ?? "40";
  const cat = lookupPipeCatalogSection(nps, schedule);
  return {
    nps,
    schedule,
    outerDiameterMm: ref?.outerDiameterMm ?? cat?.outerDiameterMm ?? 219.1,
    wallThicknessMm: ref?.wallThicknessMm ?? cat?.wallThicknessMm ?? 8.18,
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
  const common = {
    npsLabel: defaults.nps.endsWith('"') ? defaults.nps : `${defaults.nps}"`,
    schedule: defaults.schedule,
    outerDiameterMm: defaults.outerDiameterMm,
    wallThicknessMm: defaults.wallThicknessMm,
    fluidPhase: defaults.fluidPhase,
    fluidDensityKgM3: defaults.fluidDensityKgM3,
    fluidVelocityMs: defaults.fluidVelocityMs,
    speedOfSoundMs: defaults.speedOfSoundMs,
    operatingPressurePa: defaults.operatingPressurePa,
    supportClass: defaults.supportClass,
  };

  if (input.snapNodeId && input.snapNodeId !== from.id) {
    const target = net.nodes.find((n) => n.id === input.snapNodeId);
    if (!target) return null;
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

  const endKind = input.endKind ?? "free";
  const endLabel = input.endLabel?.trim() || nextNodeLabel(net);
  const { network, newNodeId, newSegmentId } = extrudePipeRun(net, {
    fromNodeId: from.id,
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

export function spliceIsoInlineComponent(
  net: PipingNetworkSpec,
  segmentId: string,
  stationT: number,
  kind: Exclude<PipingNodeKind, "free">,
  defaults: IsoRouteProcessDefaults,
  minorNps?: string
): IsoActionResult | null {
  if (canvasSourceProtected(net)) return null;
  const seg = net.segments.find((s) => s.id === segmentId);
  if (!seg) return null;
  const a = net.nodes.find((n) => n.id === seg.startNodeId);
  const b = net.nodes.find((n) => n.id === seg.endNodeId);
  if (!a || !b) return null;

  const t = Math.max(0.1, Math.min(0.9, stationT));
  const midPos = roundVec3([
    a.positionM[0] + (b.positionM[0] - a.positionM[0]) * t,
    a.positionM[1] + (b.positionM[1] - a.positionM[1]) * t,
    a.positionM[2] + (b.positionM[2] - a.positionM[2]) * t,
  ]);
  const stamp = `${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
  const midId = `n_${net.nodes.length + 1}_${stamp}`;
  const midLabel = nextNodeLabel(net, kind === "valve" ? "VLV" : kind === "flange" ? "FLG" : "N");

  const midNode: PipingNodeSpec = {
    id: midId,
    label: midLabel,
    positionM: midPos,
    kind,
    weldType: "unreinforced_stub",
    branchOdMm: seg.outerDiameterMm,
    ...(kind === "valve" || kind === "psv"
      ? {
          acousticSource: {
            p1Pa: 45e5,
            p2Pa: seg.operatingPressurePa,
            massFlowKgS: 24,
            tempK: 315,
            molecularWeight: 20,
            gamma: 1.3,
            flFactor: 0.72,
            vaporPressurePa: 25000,
            hostSegmentId: seg.id,
          },
        }
      : {}),
  };

  let seg2 = { ...seg, id: `s_${net.segments.length + 1}_${stamp}`, startNodeId: midId, endNodeId: b.id, label: `${seg.npsLabel} ${midLabel} -> ${b.label}` };
  if (kind === "reducer") {
    const pickNps = minorNps || "6";
    const downCat = lookupPipeCatalogSection(pickNps, seg.schedule);
    if (!downCat || Math.abs(downCat.outerDiameterMm - seg.outerDiameterMm) < 0.5) return null;
    seg2 = {
      ...seg2,
      npsLabel: downCat.npsLabel,
      outerDiameterMm: downCat.outerDiameterMm,
      wallThicknessMm: downCat.wallThicknessMm,
      label: `${downCat.npsLabel} ${midLabel} -> ${b.label}`,
    };
  }

  const seg1: PipingSegmentSpec = { ...seg, endNodeId: midId, label: `${seg.npsLabel} ${a.label} -> ${midLabel}` };
  let nextNet: PipingNetworkSpec = {
    ...net,
    nodes: [...net.nodes, midNode],
    segments: net.segments.flatMap((s) => (s.id === seg.id ? [seg1, seg2] : [s])),
  };
  if (kind === "reducer" && minorNps) {
    const red = lookupAsmeB169Reducer(seg.npsLabel, minorNps);
    nextNet = applyInstalledDimension(nextNet, midId, {
      kind: "reducer",
      sizeMm: red.lengthMm,
      reference: red.reference,
    });
  } else {
    nextNet = stampHardwareDimensions(nextNet, midId, defaults);
  }

  return {
    net: nextNet,
    selection: { kind: "node", id: midId },
    activeNodeId: midId,
    label: `Insert ${kind} (${midLabel})`,
  };
}

export function createIsoOffsetJog(
  net: PipingNetworkSpec,
  segmentId: string,
  axis: "X" | "Y" | "Z",
  offsetM: number,
  defaults: IsoRouteProcessDefaults
): IsoActionResult | null {
  if (canvasSourceProtected(net) || !Number.isFinite(offsetM) || Math.abs(offsetM) < 0.1) return null;
  const seg = net.segments.find((s) => s.id === segmentId);
  if (!seg) return null;
  const a = net.nodes.find((n) => n.id === seg.startNodeId);
  const b = net.nodes.find((n) => n.id === seg.endNodeId);
  if (!a || !b) return null;

  const spanVec: Vec3 = [b.positionM[0] - a.positionM[0], b.positionM[1] - a.positionM[1], b.positionM[2] - a.positionM[2]];
  const L = Math.hypot(...spanVec);
  if (L < 0.4) return null;
  const u: Vec3 = [spanVec[0] / L, spanVec[1] / L, spanVec[2] / L];
  const offDir: Vec3 = axis === "X" ? [1, 0, 0] : axis === "Y" ? [0, 1, 0] : [0, 0, 1];
  if (Math.abs(u[0] * offDir[0] + u[1] * offDir[1] + u[2] * offDir[2]) > 0.9) return null;

  const lead = L * 0.25;
  const midLen = L * 0.5;
  const p1 = roundVec3([a.positionM[0] + u[0] * lead, a.positionM[1] + u[1] * lead, a.positionM[2] + u[2] * lead]);
  const p2 = roundVec3([p1[0] + offDir[0] * offsetM, p1[1] + offDir[1] * offsetM, p1[2] + offDir[2] * offsetM]);
  const p3 = roundVec3([p2[0] + u[0] * midLen, p2[1] + u[1] * midLen, p2[2] + u[2] * midLen]);
  const p4 = roundVec3([p3[0] - offDir[0] * offsetM, p3[1] - offDir[1] * offsetM, p3[2] - offDir[2] * offsetM]);

  const stamp = Date.now().toString(36);
  const baseIdx = net.nodes.length + 1;
  const jNodes: PipingNodeSpec[] = [p1, p2, p3, p4].map((pos, idx) => ({
    id: `n_jog_${baseIdx + idx}_${stamp}`,
    label: `ELB-${baseIdx + idx}`,
    positionM: pos,
    kind: "elbow",
    weldType: "unreinforced_stub",
    branchOdMm: seg.outerDiameterMm,
  }));

  const chain = [a.id, jNodes[0].id, jNodes[1].id, jNodes[2].id, jNodes[3].id, b.id];
  const newSegs: PipingSegmentSpec[] = [];
  for (let i = 0; i < 5; i += 1) {
    newSegs.push({
      ...seg,
      id: i === 0 ? seg.id : `s_jog_${net.segments.length + i}_${stamp}`,
      label: `${seg.npsLabel} Jog ${i + 1}`,
      startNodeId: chain[i],
      endNodeId: chain[i + 1],
    });
  }

  let nextNet: PipingNetworkSpec = {
    ...net,
    nodes: [...net.nodes, ...jNodes],
    segments: net.segments.flatMap((s) => (s.id === seg.id ? newSegs : [s])),
  };
  for (const j of jNodes) nextNet = stampHardwareDimensions(nextNet, j.id, defaults);
  return {
    net: nextNet,
    selection: { kind: "node", id: jNodes[1].id },
    activeNodeId: jNodes[1].id,
    label: `5-leg offset jog (${offsetM.toFixed(2)} m)`,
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
