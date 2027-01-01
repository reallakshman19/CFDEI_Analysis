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
  lookupAsmeB169Tee,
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
  if (!seg || !a || !b || seg.componentGraphic?.subtype==="FLANGE_MATE") return null;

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

export function existingValveOptions(node:PipingNodeSpec|undefined):{ratingClass?:AsmeFlangeClass;valveStyle?:ValveStyle}{
  if(!node||!(node.kind==="valve"||node.kind==="psv"))return {};
  const text=[node.componentGraphic?.subtype,node.installed?.reference].join(" ");
  const m=text.match(/Class\s*(150|300|600|900)/i);
  return {ratingClass:m?Number(m[1]) as AsmeFlangeClass:undefined,
    valveStyle:/CHECK|NRV/i.test(text)?"check":/BALL/i.test(text)?"ball":/GATE/i.test(text)?"gate":/GLOBE|CONTROL/i.test(text)?"globe_control":undefined};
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
  const inferred=existingValveOptions(node);
  const cls = opts.ratingClass ?? inferred.ratingClass ?? defaults.ratingClass ?? net.lineClass?.ratingClass ?? 300;
  const style = opts.valveStyle ?? inferred.valveStyle ?? defaults.valveStyle ?? "globe_control";
  const v = lookupAsmeB1610Valve(nps, cls, style);

  const prevDir = node.componentGraphic?.flowDirection === "REVERSE" ? "REVERSE" : "FORWARD";
  const flowDirection = opts.flipFlow ? (prevDir === "FORWARD" ? "REVERSE" : "FORWARD") : prevDir;

  if(!opts.ratingClass&&!opts.valveStyle){
    return {net:{...net,nodes:net.nodes.map(n=>n.id===nodeId?{...n,componentGraphic:{...n.componentGraphic,
      ...(opts.endPrep?{endPrep:opts.endPrep}:{}),flowDirection}}:n)},selection:{kind:"node",id:nodeId},
      activeNodeId:nodeId,label:"Update valve direction/end prep"};
  }

  let workingNet = applyInstalledDimension(net, nodeId, {
    kind: "valve",
    sizeMm: v.faceToFaceMm,
    bodyOdMm: v.bodyOdMm,
    reference: v.reference,
  });

  // Reposition & re-rate mated inlet/outlet flanges cleanly when valve F2F or ASME rating changes
  const flgSpec = lookupCatalogFlange(nps, cls);
  const targetFlgDistM = (v.faceToFaceMm+Math.round(flgSpec.flangeThicknessMm*2))/2000;
  const incidentSegs = workingNet.segments.filter((s) => s.startNodeId === nodeId || s.endNodeId === nodeId);
  for (const s of incidentSegs) {
    const nbrId = s.startNodeId === nodeId ? s.endNodeId : s.startNodeId;
    const nbr = workingNet.nodes.find((n) => n.id === nbrId);
    if (!nbr || nbr.kind !== "flange" || s.componentGraphic?.subtype!=="FLANGE_MATE") continue;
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

  const existing = node.supports?.find(s => s.family === family);
  if (existing) return {
    net, selection: {kind:"node",id:nodeId}, activeNodeId:nodeId,
    label:"Existing restraint", notice:"Restraint already exists; edit its individual properties in the inspector."
  };
  const hosts = net.segments.filter(s => s.startNodeId === nodeId || s.endNodeId === nodeId);
  const record: PipingSupportRecordSpec = {
    id: `${nodeId}_${family.toLowerCase()}`,
    tag: node.label,
    family,
    gapMm: Math.max(0, gapMm),
    hostSegmentId: hosts.length === 1 ? hosts[0].id : undefined,
    springResolved: family === "SPRING_CAN" ? false : undefined,
  };
  const nextKind = isFittingKind
    ? node.kind
    : family === "ANCHOR"
      ? "anchor"
      : node.kind === "anchor" ? "anchor"
      : family === "GUIDE"
        ? "guide"
        : node.kind;

  return {
    net: {
      ...net,
      nodes: net.nodes.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              kind: nextKind,
              supportClass: node.supportClass ?? (family === "ANCHOR" || family === "LINE_STOP" ? "stiff" : "medium_stiff"),
              supports: [...(node.supports ?? []), record],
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
  patch: Partial<NonNullable<PipingNetworkSpec["lineClass"]>>,
  selection: IsoActionResult["selection"] = null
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
  // Project design pressure is not the span operating pressure. Keep process receipts independent.
  return {
    net: { ...net, lineClass, segments: segs },
    selection,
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

/** Inspect whether a node is a true 2-pipe bend corner or a 3-pipe orthogonal Tee candidate. */
export function inspectNodeTurnGeometry(net: PipingNetworkSpec, nodeId: string): {
  degree: number;
  isCorner: boolean;
  turnDeg: number;
  isTeeCandidate: boolean;
  teeIssue?: string;
} {
  const node = net.nodes.find((n) => n.id === nodeId);
  if (!node) return { degree: 0, isCorner: false, turnDeg: 0, isTeeCandidate: false };
  const links = net.segments.filter((s) => s.startNodeId === nodeId || s.endNodeId === nodeId);
  const dirs = links.map((s) => {
    const other = net.nodes.find((n) => n.id === (s.startNodeId === nodeId ? s.endNodeId : s.startNodeId));
    if (!other) return [1, 0, 0] as Vec3;
    const dx = other.positionM[0] - node.positionM[0];
    const dy = other.positionM[1] - node.positionM[1];
    const dz = other.positionM[2] - node.positionM[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    return [dx / len, dy / len, dz / len] as Vec3;
  });
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  if (links.length === 2) {
    const cos = Math.max(-1, Math.min(1, -dot(dirs[0], dirs[1])));
    const turnDeg = (Math.acos(cos) * 180) / Math.PI;
    return { degree: 2, isCorner: turnDeg >= 5 && turnDeg <= 175, turnDeg, isTeeCandidate: false };
  }
  if (links.length === 3) {
    for (let i = 0; i < 3; i += 1) {
      for (let j = i + 1; j < 3; j += 1) {
        if (dot(dirs[i], dirs[j]) < -0.99) {
          const b = 3 - i - j;
          const perp = Math.abs(dot(dirs[i], dirs[b])) <= 1e-4;
          const sameRunOd = links[i].outerDiameterMm === links[j].outerDiameterMm;
          return {
            degree: 3,
            isCorner: false,
            turnDeg: 0,
            isTeeCandidate: perp && sameRunOd,
            teeIssue: !perp
              ? "Tee branch must be perpendicular (90 deg) to opposed run pipes."
              : !sameRunOd
                ? "Tee opposed run pipes must share identical OD."
                : undefined,
          };
        }
      }
    }
    return { degree: 3, isCorner: false, turnDeg: 0, isTeeCandidate: false, teeIssue: "Tee requires two collinear opposed run pipes + a perpendicular branch." };
  }
  return { degree: links.length, isCorner: false, turnDeg: 0, isTeeCandidate: false };
}

/** Suggest a default downstream reducer size distinct from `seg` OD. */
export function resolveDefaultReducerNps(seg?: PipingSegmentSpec): string {
  const cur = seg ? matchCatalogNps(seg.outerDiameterMm, seg.npsLabel) : "8";
  const idx = ASME_PIPE_SCHEDULES_CATALOG.findIndex((r) => r.nps === cur);
  if (idx > 0) return ASME_PIPE_SCHEDULES_CATALOG[idx - 1].nps;
  if (idx === 0 && ASME_PIPE_SCHEDULES_CATALOG.length > 1) return ASME_PIPE_SCHEDULES_CATALOG[1].nps;
  return cur === "6" ? "4" : "6";
}

/** Split an existing pipe span at `station` and sprout a perpendicular branch leg with an ASME B16.9 Tee. */
export function branchIsoTeeOnSegment(
  net: PipingNetworkSpec,
  segmentId: string,
  station: "start" | "centre" | "end" | number,
  branchDir: Vec3,
  legM: number,
  _defaults: IsoRouteProcessDefaults
): IsoActionResult | null {
  if (canvasSourceProtected(net) || !Number.isFinite(legM) || legM < 0.25) return null;
  const seg = net.segments.find((s) => s.id === segmentId);
  const a = seg ? net.nodes.find((n) => n.id === seg.startNodeId) : undefined;
  const b = seg ? net.nodes.find((n) => n.id === seg.endNodeId) : undefined;
  if (!seg || !a || !b) return null;

  const dv: Vec3 = [b.positionM[0] - a.positionM[0], b.positionM[1] - a.positionM[1], b.positionM[2] - a.positionM[2]];
  const spanLen = Math.hypot(...dv);
  const bLen = Math.hypot(...branchDir);
  if (spanLen < 0.4 || bLen < 1e-4) return null;
  const u: Vec3 = [dv[0] / spanLen, dv[1] / spanLen, dv[2] / spanLen];
  const bu: Vec3 = [branchDir[0] / bLen, branchDir[1] / bLen, branchDir[2] / bLen];
  if (Math.abs(u[0] * bu[0] + u[1] * bu[1] + u[2] * bu[2]) > 1e-3) {
    return { net, selection: { kind: "segment", id: seg.id }, activeNodeId: null, label: "Tee blocked", notice: "Tee branch direction must be perpendicular to the host pipe." };
  }

  const stT = station === "start" ? 0.25 : station === "end" ? 0.75 : station === "centre" ? 0.5 : Math.max(0.15, Math.min(0.85, station));
  const splitRes = splitIsoSpanAtStation(net, segmentId, stT);
  if (!splitRes || !splitRes.activeNodeId) return null;
  const teeNodeId = splitRes.activeNodeId;
  const teeNode = splitRes.net.nodes.find((n) => n.id === teeNodeId)!;
  const tipId = `n_${splitRes.net.nodes.length + 1}_${Date.now().toString(36)}`;
  const tipLabel = nextNodeLabel(splitRes.net, "N");
  const tipPos = roundVec3([teeNode.positionM[0] + bu[0] * legM, teeNode.positionM[1] + bu[1] * legM, teeNode.positionM[2] + bu[2] * legM]);

  const branchSeg: PipingSegmentSpec = {
    ...seg,
    id: `s_${splitRes.net.segments.length + 1}_${Date.now().toString(36)}`,
    label: `${seg.npsLabel} ${teeNode.label} -> ${tipLabel}`,
    startNodeId: teeNodeId,
    endNodeId: tipId,
    sourceBinding: undefined,
  };
  const withBranch: PipingNetworkSpec = {
    ...splitRes.net,
    nodes: [...splitRes.net.nodes, { id: tipId, label: tipLabel, positionM: tipPos, kind: "free", weldType: "unreinforced_stub", branchOdMm: seg.outerDiameterMm }],
    segments: [...splitRes.net.segments, branchSeg],
  };
  const nps = matchCatalogNps(seg.outerDiameterMm, seg.npsLabel);
  const tCat = lookupAsmeB169Tee(nps, nps);
  const nextNet = applyInstalledDimension(withBranch, teeNodeId, {
    kind: "tee",
    sizeMm: tCat.runTakeoutMm,
    branchMm: tCat.branchTakeoutMm,
    reference: tCat.reference,
  });

  return {
    net: nextNet,
    selection: { kind: "node", id: tipId },
    activeNodeId: tipId,
    label: `Branch Tee at ${teeNode.label}`,
    notice: `Placed ASME B16.9 Tee at ${teeNode.label} with ${legM.toFixed(2)} m branch to ${tipLabel}`,
  };
}
