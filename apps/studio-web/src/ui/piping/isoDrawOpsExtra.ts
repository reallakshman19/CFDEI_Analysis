import type {
  AsmeFlangeClass,
  PipingNetworkSpec,
  PipingNodeSpec,
  PipingSegmentSpec,
  PipingSupportRecordSpec,
  Vec3,
} from "@g3d/core-contracts";
import {
  nextNodeLabel,
  remapSplitNetworkHosts,
  roundVec3,
  type IsoActionResult,
  type IsoRouteProcessDefaults,
} from "./isoDrawTypes";
import { canvasSourceProtected } from "./pipingCanvasActions";
import {
  ASME_PIPE_SCHEDULES_CATALOG,
  lookupAsmeB1610Valve,
  lookupCatalogFlange,
  matchCatalogNps,
  type ValveStyle,
} from "./pipingSpecCatalog";
import { applyInstalledDimension } from "./topoFixEngine";

export type IsoSupportFamily = "FREE" | "ANCHOR" | "GUIDE" | "REST" | "LINE_STOP" | "SPRING_CAN";

const VALVE_STYLE_SUBTYPE: Record<ValveStyle, string> = {
  gate: "VALVE_GATE",
  globe_control: "VALVE_CONTROL",
  ball: "VALVE_BALL",
  check: "VALVE_CHECK",
};

/** Split an existing straight pipe span at station fraction `t` into two equal-spec spans without adding a valve/flange. */
export function splitIsoSpanAtStation(net: PipingNetworkSpec, segmentId: string, stationT = 0.5): IsoActionResult | null {
  if (canvasSourceProtected(net)) return null;
  const seg = net.segments.find((s) => s.id === segmentId);
  const a = seg ? net.nodes.find((n) => n.id === seg.startNodeId) : undefined;
  const b = seg ? net.nodes.find((n) => n.id === seg.endNodeId) : undefined;
  if (!seg || !a || !b) return null;

  const t = Math.max(0.1, Math.min(0.9, stationT));
  const pos = roundVec3([
    a.positionM[0] + (b.positionM[0] - a.positionM[0]) * t,
    a.positionM[1] + (b.positionM[1] - a.positionM[1]) * t,
    a.positionM[2] + (b.positionM[2] - a.positionM[2]) * t,
  ]);
  const stamp = `${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
  const midId = `n_${net.nodes.length + 1}_${stamp}`;
  const midLabel = nextNodeLabel(net, "N");
  const midNode: PipingNodeSpec = {
    id: midId,
    label: midLabel,
    positionM: pos,
    kind: "free",
    weldType: "unreinforced_stub",
    branchOdMm: seg.outerDiameterMm,
  };
  const seg1: PipingSegmentSpec = { ...seg, endNodeId: midId, label: `${seg.npsLabel} ${a.label} -> ${midLabel}` };
  const seg2: PipingSegmentSpec = {
    ...seg,
    id: `s_${net.segments.length + 1}_${stamp}`,
    startNodeId: midId,
    endNodeId: b.id,
    label: `${seg.npsLabel} ${midLabel} -> ${b.label}`,
  };
  const nextNet: PipingNetworkSpec = {
    ...net,
    nodes: [...remapSplitNetworkHosts(net.nodes, b.id, seg.id, seg2.id), midNode],
    segments: net.segments.flatMap((s) => (s.id === seg.id ? [seg1, seg2] : [s])),
  };
  return {
    net: nextNet,
    selection: { kind: "node", id: midId },
    activeNodeId: midId,
    label: `Split span at ${midLabel}`,
    notice: `Split ${seg.label} at ${Math.round(t * 100)}% (${midLabel})`,
  };
}

/** Atomically switch an existing Valve node's style (Gate/Globe/Control/Ball/Check), ASME rating class, or end prep. */
export function updateIsoValveSpec(
  net: PipingNetworkSpec,
  nodeId: string,
  opts: { valveStyle?: ValveStyle; ratingClass?: AsmeFlangeClass; endPrep?: "FLANGED" | "BUTTWELD"; flipFlow?: boolean },
  defaults: IsoRouteProcessDefaults
): IsoActionResult | null {
  if (canvasSourceProtected(net)) return null;
  const node = net.nodes.find((n) => n.id === nodeId);
  if (!node || (node.kind !== "valve" && node.kind !== "psv")) return null;

  const seg = net.segments.find((s) => s.startNodeId === nodeId || s.endNodeId === nodeId);
  const nps = seg ? matchCatalogNps(seg.outerDiameterMm, seg.npsLabel) : defaults.nps;
  const cls = opts.ratingClass ?? defaults.ratingClass ?? net.lineClass?.ratingClass ?? 300;
  const style = opts.valveStyle ?? defaults.valveStyle ?? "globe_control";
  const v = lookupAsmeB1610Valve(nps, cls, style);

  const prevDir = node.componentGraphic?.flowDirection === "REVERSE" ? "REVERSE" : "FORWARD";
  const flowDirection = opts.flipFlow ? (prevDir === "FORWARD" ? "REVERSE" : "FORWARD") : prevDir;

  let workingNet = applyInstalledDimension(net, nodeId, {
    kind: "valve",
    sizeMm: v.faceToFaceMm,
    bodyOdMm: v.bodyOdMm,
    reference: v.reference,
  });

  // Reposition & re-rate mated inlet/outlet flanges cleanly when valve F2F or ASME rating changes
  const flgSpec = lookupCatalogFlange(nps, cls);
  const targetFlgDistM = v.faceToFaceMm / 2000 + flgSpec.flangeThicknessMm / 1000 + 0.025;
  const incidentSegs = workingNet.segments.filter((s) => s.startNodeId === nodeId || s.endNodeId === nodeId);
  for (const s of incidentSegs) {
    const nbrId = s.startNodeId === nodeId ? s.endNodeId : s.startNodeId;
    const nbr = workingNet.nodes.find((n) => n.id === nbrId);
    if (!nbr || nbr.kind !== "flange") continue;
    const dv: Vec3 = [nbr.positionM[0] - node.positionM[0], nbr.positionM[1] - node.positionM[1], nbr.positionM[2] - node.positionM[2]];
    const curD = Math.hypot(...dv);
    if (curD < 1e-4) continue;
    const nextPos = roundVec3([
      node.positionM[0] + (dv[0] / curD) * targetFlgDistM,
      node.positionM[1] + (dv[1] / curD) * targetFlgDistM,
      node.positionM[2] + (dv[2] / curD) * targetFlgDistM,
    ]);
    workingNet = {
      ...workingNet,
      nodes: workingNet.nodes.map((n) => (n.id === nbr.id ? { ...n, positionM: nextPos } : n)),
    };
    workingNet = applyInstalledDimension(workingNet, nbr.id, {
      kind: "flange",
      sizeMm: Math.round(flgSpec.flangeThicknessMm * 2),
      bodyOdMm: flgSpec.flangeOdMm,
      reference: `ASME B16.5 Class ${cls}# RFWN (${nps}")`,
    });
  }

  const nextNet: PipingNetworkSpec = {
    ...workingNet,
    nodes: workingNet.nodes.map((n) =>
      n.id === nodeId
        ? {
            ...n,
            componentGraphic: {
              ...n.componentGraphic,
              subtype: VALVE_STYLE_SUBTYPE[style],
              endPrep: opts.endPrep ?? n.componentGraphic?.endPrep ?? "FLANGED",
              flowDirection,
            },
          }
        : n
    ),
  };

  return {
    net: nextNet,
    selection: { kind: "node", id: nodeId },
    activeNodeId: nodeId,
    label: `Update ${node.label} (${v.reference})`,
    notice: `${node.label}: ${v.reference} · F2F ${v.faceToFaceMm} mm`,
  };
}

/** Assign a rich protocol support record (Anchor, Guide, Rest, Line Stop, Spring, Free) at a node. */
export function assignIsoSupportFamily(
  net: PipingNetworkSpec,
  nodeId: string,
  family: IsoSupportFamily,
  gapMm = 0
): IsoActionResult | null {
  if (canvasSourceProtected(net)) return null;
  const node = net.nodes.find((n) => n.id === nodeId);
  if (!node) return null;

  const isFittingKind =
    Boolean(node.installed) ||
    ["elbow", "flange", "reducer", "valve", "tee", "psv", "dead_leg"].includes(node.kind);

  if (family === "FREE") {
    const nextKind = isFittingKind
      ? node.kind
      : node.kind === "anchor" || node.kind === "guide"
        ? "free"
        : node.kind;
    return {
      net: {
        ...net,
        nodes: net.nodes.map((n) =>
          n.id === nodeId ? { ...n, kind: nextKind, supports: undefined } : n
        ),
      },
      selection: { kind: "node", id: nodeId },
      activeNodeId: nodeId,
      label: `Clear restraint at ${node.label}`,
      notice: `Cleared support restraint on ${node.label}`,
    };
  }

  const hostSeg = net.segments.find((s) => s.startNodeId === nodeId || s.endNodeId === nodeId);
  const record: PipingSupportRecordSpec = {
    id: `${nodeId}_${family.toLowerCase()}`,
    tag: node.label,
    family,
    gapMm: Math.max(0, gapMm),
    hostSegmentId: hostSeg?.id,
    springResolved: family === "SPRING_CAN" ? true : undefined,
  };
  const nextKind = isFittingKind
    ? node.kind
    : family === "ANCHOR"
      ? "anchor"
      : family === "GUIDE"
        ? "guide"
        : node.kind === "anchor" || node.kind === "guide"
          ? "free"
          : node.kind;

  return {
    net: {
      ...net,
      nodes: net.nodes.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              kind: nextKind,
              supportClass: family === "ANCHOR" || family === "LINE_STOP" ? "stiff" : "medium_stiff",
              supports: [record],
            }
          : n
      ),
    },
    selection: { kind: "node", id: nodeId },
    activeNodeId: nodeId,
    label: `Set ${family} at ${node.label}`,
    notice: `Applied ${family.replace("_", " ")} at ${node.label}${gapMm > 0 ? ` (${gapMm} mm gap)` : ""}`,
  };
}

export function cascadeLineClassDefaults(
  net: PipingNetworkSpec,
  patch: Partial<NonNullable<PipingNetworkSpec["lineClass"]>>
): IsoActionResult | null {
  if (canvasSourceProtected(net)) return null;
  const lineClass: NonNullable<PipingNetworkSpec["lineClass"]> = {
    nps: patch.nps ?? net.lineClass?.nps ?? "8",
    schedule: patch.schedule ?? net.lineClass?.schedule ?? "40",
    ...net.lineClass,
    ...patch,
  };
  let segs = net.segments;
  if (patch.nps || patch.schedule) {
    const cleanNps = (lineClass.nps || "8").replace(/[^0-9.]/g, "");
    const cleanSch = lineClass.schedule || "40";
    const row = ASME_PIPE_SCHEDULES_CATALOG.find((r) => r.nps === cleanNps);
    const wall = row?.wallsMm[cleanSch];
    if (row && wall) {
      segs = segs.map((s) =>
        !s.sectionSource || s.sectionSource.startsWith("Line Class")
          ? {
              ...s,
              npsLabel: `${row.nps}"`,
              schedule: cleanSch,
              outerDiameterMm: row.odMm,
              wallThicknessMm: wall,
              sectionSource: `Line Class ${row.nps}" Sch ${cleanSch}`,
            }
          : s
      );
    }
  }
  if (patch.designPressureBar !== undefined) {
    segs = segs.map((s) => ({ ...s, operatingPressurePa: patch.designPressureBar! * 1e5 }));
  }
  return {
    net: { ...net, lineClass, segments: segs },
    selection: null,
    activeNodeId: null,
    label: "Update Line Class",
    notice: `Line Class updated${lineClass.ratingClass ? ` · CL ${lineClass.ratingClass}#` : ""}`,
  };
}

export function computeNodeVecDeg(node: PipingNodeSpec, dir: "X" | "Y" | "Z", distM: number): Vec3 {
  return [
    dir === "X" ? node.positionM[0] + distM : node.positionM[0],
    dir === "Y" ? node.positionM[1] + distM : node.positionM[1],
    dir === "Z" ? node.positionM[2] + distM : node.positionM[2],
  ];
}
