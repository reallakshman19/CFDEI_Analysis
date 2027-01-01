import type {
  PipingComponentClass,
  PipingNetworkSpec,
  PipingNodeKind,
  PipingNodeSpec,
  PipingSegmentSpec,
  Vec3,
} from "@g3d/core-contracts";
import {
  nextNodeLabel,
  remapSplitNetworkHosts,
  roundVec3,
  stampHardwareDimensions,
  type IsoActionResult,
  type IsoRouteProcessDefaults,
  type SegmentHostUpdate,
} from "./isoDrawTypes";
import { lookupAsmeB1610Valve, lookupAsmeB169Reducer, lookupCatalogFlange, lookupPipeCatalogSection } from "./pipingSpecCatalog";
import {resection} from "./modelCommands";
import { canvasSourceProtected } from "./pipingCanvasActions";
import { applyInstalledDimension, promoteJunctionNode, suggestCatalogPart } from "./topoFixEngine";

export type InlineStationPreset = "start" | "centre" | "end";

function nodeTakeoutM(node: PipingNodeSpec | undefined): number {
  const ins = node?.installed;
  if (!ins) return 0;
  if (ins.kind === "elbow") return (ins.sizeMm / 1000) * 1.05;
  if (ins.kind === "tee") return ins.sizeMm / 1000;
  return ins.sizeMm / 2000;
}

function makeAcousticSource(seg: PipingSegmentSpec) {
  return {
    p1Pa: 45e5,
    p2Pa: seg.operatingPressurePa,
    massFlowKgS: 24,
    tempK: 315,
    molecularWeight: 20,
    gamma: 1.3,
    flFactor: 0.72,
    vaporPressurePa: 25000,
    hostSegmentId: seg.id,
  };
}

export function resolveStationFraction(
  net: PipingNetworkSpec,
  seg: PipingSegmentSpec,
  station: InlineStationPreset | number,
  fittingSizeMm: number
): { t: number; error?: string } {
  const a = net.nodes.find((n) => n.id === seg.startNodeId);
  const b = net.nodes.find((n) => n.id === seg.endNodeId);
  if (!a || !b) return { t: 0.5, error: "Segment endpoints missing." };
  const spanM = Math.hypot(
    b.positionM[0] - a.positionM[0],
    b.positionM[1] - a.positionM[1],
    b.positionM[2] - a.positionM[2]
  );
  const minStartM = nodeTakeoutM(a) + fittingSizeMm / 2000 + 0.04;
  const maxEndM = spanM - nodeTakeoutM(b) - fittingSizeMm / 2000 - 0.04;
  if (maxEndM < minStartM) {
    return {
      t: 0.5,
      error: `Span ${spanM.toFixed(2)} m is too short for a ${fittingSizeMm} mm fitting between existing adjacent hardware.`,
    };
  }
  const rawDist =
    typeof station === "number"
      ? station * spanM
      : station === "start"
        ? minStartM + 0.05
        : station === "end"
          ? maxEndM - 0.05
          : spanM * 0.5;
  const clampedDist = Math.max(minStartM, Math.min(maxEndM, rawDist));
  return { t: clampedDist / spanM };
}

export function spliceIsoInlineComponent(
  net: PipingNetworkSpec,
  segmentId: string,
  station: InlineStationPreset | number,
  kind: Exclude<PipingNodeKind, "free">,
  defaults: IsoRouteProcessDefaults,
  minorNps?: string,
  exactMateStation = false
): IsoActionResult | null {
  if (canvasSourceProtected(net)) return null;
  const seg = net.segments.find((s) => s.id === segmentId);
  const a = seg ? net.nodes.find((n) => n.id === seg.startNodeId) : undefined;
  const b = seg ? net.nodes.find((n) => n.id === seg.endNodeId) : undefined;
  if (!seg || !a || !b) return null;
  if(seg.componentGraphic?.subtype==="FLANGE_MATE")return {net,selection:{kind:"segment",id:seg.id},activeNodeId:null,label:"Face mate",notice:"This connection is between fitting faces, not a clear pipe span."};

  const previewNode: PipingNodeSpec = { id: "_tmp", label: "_tmp", positionM: a.positionM, kind };
  const partPreview = suggestCatalogPart(net, previewNode, {
    ratingClass: defaults.ratingClass ?? net.lineClass?.ratingClass,
    valveStyle: defaults.valveStyle ?? "globe_control",
    elbowType: defaults.elbowType ?? "LR_1_5D",
  });
  const cls=defaults.ratingClass??net.lineClass?.ratingClass??300;
  const estMm = kind === "reducer" ? lookupAsmeB169Reducer(seg.npsLabel,minorNps??"6").lengthMm
    : kind === "flange" ? 2*lookupCatalogFlange(seg.npsLabel,cls).flangeThicknessMm
    : kind === "valve" ? lookupAsmeB1610Valve(seg.npsLabel,cls,defaults.valveStyle).faceToFaceMm
    : partPreview?.sizeMm ?? 150;
  const { t, error } = exactMateStation&&typeof station==="number"
    ? {t:station,error:undefined} : resolveStationFraction(net, seg, station, estMm);
  if (error) {
    return {
      net,
      selection: { kind: "segment", id: seg.id },
      activeNodeId: null,
      label: "Placement blocked",
      notice: error,
    };
  }

  const midPos = roundVec3([
    a.positionM[0] + (b.positionM[0] - a.positionM[0]) * t,
    a.positionM[1] + (b.positionM[1] - a.positionM[1]) * t,
    a.positionM[2] + (b.positionM[2] - a.positionM[2]) * t,
  ]);
  const stamp = `${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
  const midId = `n_${net.nodes.length + 1}_${stamp}`;
  const midLabel = nextNodeLabel(net, kind === "valve" ? "VLV" : kind === "flange" ? "FLG" : "N");

  const compClass: PipingComponentClass | undefined =
    kind === "valve" || kind === "psv" ? "VALVE"
    : kind === "flange" ? "FLANGE"
    : kind === "reducer" ? "REDUCER"
    : kind === "elbow" ? "ELBOW"
    : kind === "tee" ? "TEE"
    : undefined;

  const midNode: PipingNodeSpec = {
    id: midId,
    label: midLabel,
    positionM: midPos,
    kind,
    weldType: "unreinforced_stub",
    branchOdMm: seg.outerDiameterMm,
    ...(kind === "valve" || kind === "psv" ? { acousticSource: makeAcousticSource(seg) } : {}),
  };

  let seg2: PipingSegmentSpec = {
    ...seg,
    id: `s_${net.segments.length + 1}_${stamp}`,
    startNodeId: midId,
    endNodeId: b.id,
    label: `${seg.npsLabel} ${midLabel} -> ${b.label}`,
    ...(compClass ? { componentClass: seg.componentClass ?? "PIPE" } : {}),
  };
  if (kind === "reducer") {
    const pickNps = minorNps || "6";
    const downCat = lookupPipeCatalogSection(pickNps, seg.schedule);
    if (!downCat || Math.abs(downCat.outerDiameterMm - seg.outerDiameterMm) < 0.5) return null;
    seg2 = {
      ...seg2,
      npsLabel: downCat.npsLabel,
      outerDiameterMm: downCat.outerDiameterMm,
      wallThicknessMm: downCat.wallThicknessMm,
      sectionSource: downCat.sectionSource,
      sectionHistory: [...(seg.sectionHistory??[]), (seg.sectionSource??seg.npsLabel)+" · "+seg.outerDiameterMm+" × "+seg.wallThicknessMm+" mm"],
      label: `${downCat.npsLabel} ${midLabel} -> ${b.label}`,
    };
  }

  const seg1: PipingSegmentSpec = { ...seg, endNodeId: midId, label: `${seg.npsLabel} ${a.label} -> ${midLabel}` };
  let nextNet: PipingNetworkSpec = {
    ...net,
    nodes: [...remapSplitNetworkHosts(net.nodes, b.id, seg.id, seg2.id), midNode],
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

/** The native span connects fitting centers; its installed clear length is exactly zero. */
function markMate(net:PipingNetworkSpec,a:string,b:string):PipingNetworkSpec {
  return {...net,segments:net.segments.map(s=>
    (s.startNodeId===a&&s.endNodeId===b||s.startNodeId===b&&s.endNodeId===a)
      ? {...s,label:"Flange face mate · "+s.label,componentGraphic:{...s.componentGraphic,subtype:"FLANGE_MATE"}} : s)};
}

/** Two opposed flange bodies with coincident mating planes, not one flange marker. */
export function spliceIsoFlangePair(net:PipingNetworkSpec,segmentId:string,station:InlineStationPreset|number,defaults:IsoRouteProcessDefaults):IsoActionResult|null {
  if(canvasSourceProtected(net))return null;
  const seg=net.segments.find(s=>s.id===segmentId);
  const a=net.nodes.find(n=>n.id===seg?.startNodeId),b=net.nodes.find(n=>n.id===seg?.endNodeId);
  if(!seg||!a||!b)return null;
  const L=Math.hypot(...b.positionM.map((v,i)=>v-a.positionM[i]));
  const flange=lookupCatalogFlange(seg.npsLabel,defaults.ratingClass??net.lineClass?.ratingClass??300);
  const size=Math.round(2*flange.flangeThicknessMm);
  const resolved=resolveStationFraction(net,seg,station,2*size);
  if(resolved.error)return {net,selection:{kind:"segment",id:segmentId},activeNodeId:null,label:"Flange pair",notice:resolved.error};
  const center=resolved.t*L, first=center-size/2000, second=center+size/2000;
  const f1=spliceIsoInlineComponent(net,seg.id,first/L,"flange",defaults,undefined,true);
  if(!f1?.activeNodeId)return null;
  const tail=f1.net.segments.find(s=>s.startNodeId===f1.activeNodeId&&s.endNodeId===b.id);
  if(!tail)return null;
  const f2=spliceIsoInlineComponent(f1.net,tail.id,(second-first)/(L-first),"flange",defaults,undefined,true);
  if(!f2?.activeNodeId)return null;
  return {...f2,net:markMate(f2.net,f1.activeNodeId,f2.activeNodeId),label:"Insert flange pair",notice:"Two flange faces mated at a common plane"};
}

/** Insert a Valve along with mated upstream & downstream ASME B16.5 flanges spaced cleanly. */
export function spliceValveAssembly(
  net: PipingNetworkSpec,
  segmentId: string,
  station: InlineStationPreset | number,
  defaults: IsoRouteProcessDefaults
): IsoActionResult | null {
  if (canvasSourceProtected(net)) return null;
  const vRes = spliceIsoInlineComponent(net, segmentId, station, "valve", defaults);
  if (!vRes || !vRes.activeNodeId) return null;
  const f1 = attachFlangeAtValvePort(vRes.net, vRes.activeNodeId, defaults, "upstream");
  const curNet = f1?.net ?? vRes.net;
  const f2 = attachFlangeAtValvePort(curNet, vRes.activeNodeId, defaults, "downstream");
  const finalNet = f2?.net ?? curNet;
  return {
    net: finalNet,
    selection: { kind: "node", id: vRes.activeNodeId },
    activeNodeId: vRes.activeNodeId,
    label: `Insert flanged valve assembly`,
    notice: f1 && f2 ? `Placed ${vRes.net.nodes.find((n) => n.id === vRes.activeNodeId)?.label} with mated ASME B16.5 flanges` : vRes.notice,
  };
}

/** Mate an ASME B16.5 Flange flush onto the upstream or downstream face of an existing Valve node. */
export function attachFlangeAtValvePort(
  net: PipingNetworkSpec,
  valveNodeId: string,
  defaults: IsoRouteProcessDefaults,
  side: "auto" | "upstream" | "downstream" = "auto"
): IsoActionResult | null {
  if (canvasSourceProtected(net)) return null;
  const vNode = net.nodes.find((n) => n.id === valveNodeId);
  if (!vNode || (vNode.kind !== "valve" && vNode.kind !== "psv")) return null;
  const inc = net.segments.filter((s) => s.startNodeId === vNode.id || s.endNodeId === vNode.id);
  const candidates =
    side === "upstream"
      ? inc.filter((s) => s.endNodeId === vNode.id)
      : side === "downstream"
        ? inc.filter((s) => s.startNodeId === vNode.id)
        : inc;

  if(!vNode.installed||vNode.installed.kind!=="valve")return null;
  const valveHalfM = vNode.installed.sizeMm / 2000;

  for (const seg of candidates) {
    const otherId = seg.startNodeId === vNode.id ? seg.endNodeId : seg.startNodeId;
    const other = net.nodes.find((n) => n.id === otherId);
    if (!other || other.kind === "flange") continue;
    const spanM = Math.hypot(
      other.positionM[0] - vNode.positionM[0],
      other.positionM[1] - vNode.positionM[1],
      other.positionM[2] - vNode.positionM[2]
    );
    const flgSpec=lookupCatalogFlange(seg.npsLabel,defaults.ratingClass??net.lineClass?.ratingClass??300);
    const flgM=Math.round(flgSpec.flangeThicknessMm*2)/1000;
    const offsetFromValveM = valveHalfM + flgM * 0.5;
    const minFreeM = offsetFromValveM + flgM * 0.5 + nodeTakeoutM(other) + 0.03;
    if (spanM <= minFreeM) continue;
    const rawT = offsetFromValveM / spanM;
    const stationT = seg.startNodeId === vNode.id ? rawT : 1 - rawT;
    const res = spliceIsoInlineComponent(net, seg.id, stationT, "flange", defaults,undefined,true);
    if (res?.activeNodeId) {
      return {
        ...res,
        net: markMate(res.net,vNode.id,res.activeNodeId),
        label: `Mate flange at ${vNode.label}`,
        notice: `Mated ASME B16.5 Class ${flgSpec.ratingClass}# flange at ${vNode.label}`,
      };
    }
  }
  return null;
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
  const a = seg ? net.nodes.find((n) => n.id === seg.startNodeId) : undefined;
  const b = seg ? net.nodes.find((n) => n.id === seg.endNodeId) : undefined;
  if (!seg || !a || !b || seg.componentGraphic?.subtype==="FLANGE_MATE") return null;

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
    nodes: [...remapSplitNetworkHosts(net.nodes, b.id, seg.id, newSegs[newSegs.length - 1].id), ...jNodes],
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

export function applyIsoSectionToSegment(
  net: PipingNetworkSpec,
  segmentId: string,
  section: { nps: string; schedule: string; odMm: number; wallMm: number; source: string },
  cascadeDownstream = false
): IsoActionResult | null {
  if (canvasSourceProtected(net) || !(section.odMm > 2 * section.wallMm)) return null;
  const targets = new Set<string>([segmentId]);
  if (cascadeDownstream) {
    let endId = net.segments.find((s) => s.id === segmentId)?.endNodeId;
    while (endId) {
      const node = net.nodes.find((n) => n.id === endId);
      if (!node || node.kind === "reducer" || node.kind === "tee") break;
      const next = net.segments.find((s) => s.startNodeId === endId && !targets.has(s.id));
      if (!next) break;
      targets.add(next.id);
      endId = next.endNodeId;
    }
  }
  const npsLabel = section.nps.endsWith('"') ? section.nps : `${section.nps}"`;
  let nextNet=net;
  for(const id of targets)nextNet=resection(nextNet,id,{npsLabel,schedule:section.schedule,
    outerDiameterMm:section.odMm,wallThicknessMm:section.wallMm,sectionSource:section.source});
  return {
    net: nextNet,
    selection: { kind: "segment", id: segmentId },
    activeNodeId: null,
    label: `Apply ${npsLabel} Sch ${section.schedule}`,
    notice: cascadeDownstream ? `Updated ${targets.size} span(s) to ${npsLabel} Sch ${section.schedule}` : undefined,
  };
}

export function updateIsoProcessOnSegment(
  net: PipingNetworkSpec,
  segmentId: string,
  patch: Partial<SegmentHostUpdate>
): IsoActionResult | null {
  if (canvasSourceProtected(net)) return null;
  return {
    net: {
      ...net,
      segments: net.segments.map((s) => (s.id === segmentId ? { ...s, ...patch } : s)),
    },
    selection: { kind: "segment", id: segmentId },
    activeNodeId: null,
    label: "Update segment process",
  };
}

import { inspectNodeTurnGeometry } from "./isoDrawOpsExtra";

export function promoteIsoJunctionKind(
  net: PipingNetworkSpec,
  nodeId: string,
  kind: PipingNodeKind,
  defaults: IsoRouteProcessDefaults
): IsoActionResult | null {
  if (canvasSourceProtected(net)) return null;
  const node = net.nodes.find((n) => n.id === nodeId);
  if (!node) return null;
  if (kind === "free") {
    return {
      net: { ...net, nodes: net.nodes.map((n) => (n.id === nodeId ? { ...n, kind: "free", installed: undefined } : n)) },
      selection: { kind: "node", id: nodeId },
      activeNodeId: nodeId,
      label: `Remove fitting at ${node.label}`,
      notice: `Cleared fitting at ${node.label} -> free node`,
    };
  }
  const geom = inspectNodeTurnGeometry(net, nodeId);
  if (kind === "elbow" && !geom.isCorner) {
    return {
      net,
      selection: { kind: "node", id: nodeId },
      activeNodeId: nodeId,
      label: "Corner required for Elbow",
      notice: geom.degree !== 2 ? `Select a 2-pipe corner node (currently ${geom.degree} connected pipe(s))` : "Collinear 180 deg joint is straight; Elbow requires a bend (5-175 deg)",
    };
  }
  if (kind === "tee" && !geom.isTeeCandidate) {
    return {
      net,
      selection: { kind: "node", id: nodeId },
      activeNodeId: nodeId,
      label: "3-pipe orthogonal junction required",
      notice: geom.teeIssue ?? `Tee requires 3 pipes at a junction (currently ${geom.degree} pipe(s))`,
    };
  }
  const part = suggestCatalogPart(net, { ...node, kind }, { ratingClass: defaults.ratingClass, valveStyle: defaults.valveStyle, elbowType: defaults.elbowType });
  const nextNet =
    kind === "tee"
      ? promoteJunctionNode(net, nodeId, part)
      : stampHardwareDimensions({ ...net, nodes: net.nodes.map((n) => (n.id === nodeId ? { ...n, kind } : n)) }, nodeId, defaults);
  return {
    net: nextNet,
    selection: { kind: "node", id: nodeId },
    activeNodeId: nodeId,
    label: `Fit ${kind} @ ${node.label}`,
    notice: `Fitted ${part?.reference ?? kind} at ${node.label}`,
  };
}
