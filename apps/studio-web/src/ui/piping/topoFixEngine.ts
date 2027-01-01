import {
  dot3,
  installPiping,
  minus,
  unit3,
  type AsmeFlangeClass,
  type InstalledPart,
  type PipingNetworkSpec,
  type PipingNodeSpec,
  type PipingSegmentSpec,
} from "@g3d/core-contracts";
import {
  checkSpecAdequacy,
  lookupAsmeB1610Valve,
  lookupAsmeB169Elbow,
  lookupAsmeB169Reducer,
  lookupAsmeB169Tee,
  lookupCatalogFlange,
  matchCatalogNps,
  type ElbowRadiusType,
  type SpecAdequacyReport,
  type ValveStyle,
} from "./pipingSpecCatalog";

export type ContinuityActionKind =
  | "dimension_marker"
  | "fix_restraint"
  | "merge_coincident"
  | "promote_tee"
  | "connect_island"
  | "review_size_jump"
  | "review_spec_rating";

export interface ContinuityIssueItem {
  id: string;
  targetId: string;
  targetKind: "node" | "segment" | "network";
  severity: "blocker" | "advisory";
  category: "Marker Dimensions" | "Continuity & Topology" | "Pressure & Wall Rating";
  rawMessage: string;
  plainTitle: string;
  guidance: string;
  actionKind?: ContinuityActionKind;
  peerNodeId?: string;
  suggestedPart?: InstalledPart;
  specReport?: SpecAdequacyReport;
}

export interface ContinuityReport {
  issues: ContinuityIssueItem[];
  blockerCount: number;
  advisoryCount: number;
  isAnalysisReady: boolean;
}

function adjacentSegments(net: PipingNetworkSpec, nodeId: string): PipingSegmentSpec[] {
  return net.segments.filter((s) => s.startNodeId === nodeId || s.endNodeId === nodeId);
}

function dominantNpsForNode(net: PipingNetworkSpec, nodeId: string): string {
  const links = adjacentSegments(net, nodeId);
  const seg = links[0] ?? net.segments[0];
  if (!seg) return net.lineClass?.nps || "4";
  return matchCatalogNps(seg.outerDiameterMm, seg.npsLabel);
}

function splitTeeRunAndBranch(net: PipingNetworkSpec, nodeId: string, links: PipingSegmentSpec[]) {
  if (links.length !== 3) return null;
  const node = net.nodes.find((n) => n.id === nodeId);
  if (!node) return null;
  const dirs = links.map((s) => {
    const other = net.nodes.find((n) => n.id === (s.startNodeId === nodeId ? s.endNodeId : s.startNodeId));
    return other ? unit3(minus(other.positionM, node.positionM)) : ([1, 0, 0] as const);
  });
  for (let i = 0; i < 3; i += 1) {
    for (let j = i + 1; j < 3; j += 1) {
      if (dot3([...dirs[i]], [...dirs[j]]) < -0.99) {
        const bIdx = 3 - i - j;
        return { run: [links[i], links[j]] as const, branch: links[bIdx] };
      }
    }
  }
  return null;
}

export function suggestCatalogPart(
  net: PipingNetworkSpec,
  node: PipingNodeSpec,
  opts?: { ratingClass?: AsmeFlangeClass; valveStyle?: ValveStyle; elbowType?: ElbowRadiusType }
): InstalledPart | undefined {
  const nps = dominantNpsForNode(net, node.id);
  const links = adjacentSegments(net, node.id);
  const seg = links[0] ?? net.segments[0];
  const cls = opts?.ratingClass ?? net.lineClass?.ratingClass ?? (seg ? checkSpecAdequacy(seg, net.lineClass).ratingClass : 150);

  if (node.kind === "valve") {
    const v = lookupAsmeB1610Valve(nps, cls, opts?.valveStyle ?? "globe_control");
    return { kind: "valve", sizeMm: v.faceToFaceMm, bodyOdMm: v.bodyOdMm, reference: v.reference };
  }
  if (node.kind === "flange") {
    const f = lookupCatalogFlange(nps, cls);
    return {
      kind: "flange",
      sizeMm: Math.round(f.flangeThicknessMm * 2),
      bodyOdMm: f.flangeOdMm,
      reference: `ASME B16.5 Class ${cls}# RFWN (${nps}")`,
    };
  }
  if (node.kind === "elbow") {
    const e = lookupAsmeB169Elbow(nps, opts?.elbowType ?? "LR_1_5D");
    return { kind: "elbow", sizeMm: e.radiusMm, reference: e.reference };
  }
  if (node.kind === "tee") {
    const split = splitTeeRunAndBranch(net, node.id, links.slice(0, 3));
    const runSeg = split?.run[0] ?? seg;
    const branchSeg = split?.branch ?? links[2];
    const runNps = runSeg ? matchCatalogNps(runSeg.outerDiameterMm, runSeg.npsLabel) : nps;
    const branchNps = branchSeg ? matchCatalogNps(branchSeg.outerDiameterMm, branchSeg.npsLabel) : runNps;
    const t = lookupAsmeB169Tee(runNps, branchNps);
    return { kind: "tee", sizeMm: t.runTakeoutMm, branchMm: t.branchTakeoutMm, reference: t.reference };
  }
  if (node.kind === "reducer" && links.length >= 2) {
    const a = matchCatalogNps(links[0].outerDiameterMm, links[0].npsLabel);
    const b = matchCatalogNps(links[1].outerDiameterMm, links[1].npsLabel);
    const r = lookupAsmeB169Reducer(a, b);
    return { kind: "reducer", sizeMm: r.lengthMm, reference: r.reference };
  }
  return undefined;
}

export function inspectPipingContinuity(net: PipingNetworkSpec): ContinuityReport {
  const layout = installPiping(net);
  const issues: ContinuityIssueItem[] = [];
  const nodeById = new Map(net.nodes.map((n) => [n.id, n]));
  const segById = new Map(net.segments.map((s) => [s.id, s]));

  for (const issue of layout.issues) {
    const node = nodeById.get(issue.id);
    const seg = segById.get(issue.id);
    if (node && /is a marker without dimensions/.test(issue.message)) {
      const part = suggestCatalogPart(net, node);
      issues.push({
        id: `marker:${node.id}`,
        targetId: node.id,
        targetKind: "node",
        severity: "blocker",
        category: "Marker Dimensions",
        rawMessage: issue.message,
        plainTitle: `${node.label} (${node.kind}) needs physical body dimensions`,
        guidance: `Pipe Stress & 3D assembly analysis needs exact face-to-face/radius dimensions instead of a point marker. Pre-fill from the ASME Catalog and confirm, or enter custom mm.`,
        actionKind: "dimension_marker",
        suggestedPart: part,
      });
      continue;
    }

    if (node && /Coincident unjoined ports with /.test(issue.message)) {
      const peerLabel = issue.message.replace(/^Coincident unjoined ports with /, "");
      const peer = net.nodes.find((n) => n.id !== node.id && n.label === peerLabel);
      issues.push({
        id: `coincident:${issue.id}`,
        targetId: node.id,
        targetKind: "node",
        severity: "blocker",
        category: "Continuity & Topology",
        rawMessage: issue.message,
        plainTitle: `Unmerged duplicate joint: ${node.label} sits on top of ${peerLabel}`,
        guidance: "Two unconnected nodes share the same 3D location. Merge them into a single connected joint so flow and stress transfer cleanly.",
        actionKind: peer ? "merge_coincident" : undefined,
        peerNodeId: peer?.id,
      });
      continue;
    }

    if (node && /Junction needs an explicit tee/.test(issue.message)) {
      issues.push({
        id: `tee:${issue.id}`,
        targetId: node.id,
        targetKind: "node",
        severity: "blocker",
        category: "Continuity & Topology",
        rawMessage: issue.message,
        plainTitle: `Branch junction "${node.label}" needs a Tee component`,
        guidance: "More than two pipes meet at this joint. Convert it to a Tee and confirm ASME B16.9 run/branch takeouts.",
        actionKind: "promote_tee",
        suggestedPart: suggestCatalogPart(net, { ...node, kind: "tee" }),
      });
      continue;
    }

    if (node && /Detached island/.test(issue.message)) {
      const anchorPeer = net.nodes.find((n) => n.id !== node.id && adjacentSegments(net, n.id).length === 1);
      issues.push({
        id: `island:${issue.id}`,
        targetId: node.id,
        targetKind: "node",
        severity: "blocker",
        category: "Continuity & Topology",
        rawMessage: issue.message,
        plainTitle: `Disconnected pipe island starting at ${node.label}`,
        guidance: "This run is not connected to the rest of the piping network. Connect it to an open port or keep only one continuous system per study.",
        actionKind: anchorPeer ? "connect_island" : undefined,
        peerNodeId: anchorPeer?.id,
      });
      continue;
    }

    issues.push({
      id: `layout:${issue.id}:${issues.length}`,
      targetId: issue.id,
      targetKind: node ? "node" : seg ? "segment" : "network",
      severity: "blocker",
      category: "Continuity & Topology",
      rawMessage: issue.message,
      plainTitle: issue.message,
      guidance: seg ? `Inspect segment ${seg.label} geometry and clear length.` : `Inspect ${node?.label ?? issue.id} in 3D Model.`,
    });
  }

  // Continuity advisories across joints (pipe size jumps without reducer & phase jumps without device)
  for (const node of net.nodes) {
    if (node.kind === "anchor" && !node.supports?.some((s) => s.family === "ANCHOR")) {
      issues.push({
        id: `anchor:${node.id}`,
        targetId: node.id,
        targetKind: "node",
        severity: "blocker",
        category: "Continuity & Topology",
        rawMessage: `Missing ANCHOR restraint record at ${node.label}`,
        plainTitle: `Anchor "${node.label}" needs a rigid restraint record for Pipe Stress`,
        guidance: "This node is marked as an Anchor without an explicit ANCHOR boundary record. Add the restraint record in 1 click before running Pipe Stress.",
        actionKind: "fix_restraint",
      });
    }
    const links = adjacentSegments(net, node.id);
    if (links.length !== 2) continue;
    const [a, b] = links;
    const odDiff = Math.abs(a.outerDiameterMm - b.outerDiameterMm);
    if (odDiff > 1.0 && node.kind !== "reducer" && node.kind !== "tee") {
      issues.push({
        id: `odjump:${node.id}`,
        targetId: node.id,
        targetKind: "node",
        severity: "advisory",
        category: "Continuity & Topology",
        rawMessage: `Diameter change ${a.outerDiameterMm} -> ${b.outerDiameterMm} mm at ${node.label}`,
        plainTitle: `Pipe size step (${a.npsLabel} to ${b.npsLabel}) without a Reducer at ${node.label}`,
        guidance: "Mark this joint as a Concentric Reducer (and confirm ASME B16.9 length) so flow and stiffness transitions are modelled accurately.",
        actionKind: "review_size_jump",
      });
    }
    if (a.fluidPhase !== b.fluidPhase && node.kind !== "valve" && node.kind !== "tee") {
      issues.push({
        id: `phasejump:${node.id}`,
        targetId: node.id,
        targetKind: "node",
        severity: "advisory",
        category: "Continuity & Topology",
        rawMessage: `Phase change ${a.fluidPhase} -> ${b.fluidPhase} at ${node.label}`,
        plainTitle: `Fluid phase transition (${a.fluidPhase} to ${b.fluidPhase}) at ${node.label}`,
        guidance: `Fluid phase changes from ${a.fluidPhase} to ${b.fluidPhase} without an inline valve or process equipment node.`,
      });
    }
  }

  // ASME P-T pressure class & B31.3 wall adequacy checks across segments
  for (const seg of net.segments) {
    const specReport = checkSpecAdequacy(seg, net.lineClass);
    if (!specReport.ratingOk || !specReport.wallOk) {
      issues.push({
        id: `spec:${seg.id}`,
        targetId: seg.id,
        targetKind: "segment",
        severity: "advisory",
        category: "Pressure & Wall Rating",
        rawMessage: specReport.warnings.join("; "),
        plainTitle: `${seg.label}: ${specReport.warnings[0]}`,
        guidance: `ASME B16.5 Class ${specReport.ratingClass}# (${specReport.materialName}) rated ${specReport.ratedPressureBar} bar vs ${specReport.operatingPressureBar.toFixed(1)} bar op; B31.3 req wall ${specReport.requiredWallMm} mm vs ${specReport.millWallMm} mm mill.`,
        actionKind: "review_spec_rating",
        specReport,
      });
    }
  }

  const blockerCount = issues.filter((i) => i.severity === "blocker").length;
  const advisoryCount = issues.filter((i) => i.severity === "advisory").length;
  return { issues, blockerCount, advisoryCount, isAnalysisReady: blockerCount === 0 };
}

function syncGraphicSubtypeFromPart(node: PipingNodeSpec, part: InstalledPart): PipingNodeSpec["componentGraphic"] {
  const ref = part.reference.toUpperCase();
  if (part.kind === "valve") {
    const subtype = /CHECK|NRV/.test(ref)
      ? "VALVE_CHECK"
      : /BALL/.test(ref)
        ? "VALVE_BALL"
        : /CONTROL|GLOBE/.test(ref)
          ? "VALVE_CONTROL"
          : /GATE/.test(ref)
            ? "VALVE_GATE"
            : node.componentGraphic?.subtype;
    return { ...node.componentGraphic, subtype, endPrep: node.componentGraphic?.endPrep ?? "FLANGED" };
  }
  if (part.kind === "elbow") {
    return { ...node.componentGraphic, subtype: /1\.0D|\bSR\b/.test(ref) ? "ELBOW_SR" : "ELBOW_LR" };
  }
  return node.componentGraphic;
}

export function applyInstalledDimension(net: PipingNetworkSpec, nodeId: string, part: InstalledPart): PipingNetworkSpec {
  return {
    ...net,
    nodes: net.nodes.map((n) =>
      n.id === nodeId
        ? { ...n, kind: part.kind, installed: part, componentGraphic: syncGraphicSubtypeFromPart(n, part) }
        : n
    ),
  };
}

export function fixAnchorRestraint(net: PipingNetworkSpec, nodeId: string): PipingNetworkSpec {
  return {
    ...net,
    nodes: net.nodes.map((n) => {
      if (n.id !== nodeId || n.kind !== "anchor") return n;
      if (n.supports?.some((s) => s.family === "ANCHOR")) return n;
      return {
        ...n,
        supports: [...(n.supports ?? []), { id: `${n.id}_anchor`, family: "ANCHOR", tag: n.label }],
      };
    }),
  };
}

export function mergeCoincidentNodes(net: PipingNetworkSpec, keepId: string, dropId: string): PipingNetworkSpec {
  if (keepId === dropId) return net;
  const keep = net.nodes.find((n) => n.id === keepId);
  const drop = net.nodes.find((n) => n.id === dropId);
  if (!keep || !drop) return net;
  if (Math.hypot(...minus(keep.positionM, drop.positionM)) > 1e-3) return net;
  const mergedSupports = [...(keep.supports ?? []), ...(drop.supports ?? [])];
  const segments = net.segments
    .map((s) => ({
      ...s,
      startNodeId: s.startNodeId === dropId ? keepId : s.startNodeId,
      endNodeId: s.endNodeId === dropId ? keepId : s.endNodeId,
    }))
    .filter((s) => s.startNodeId !== s.endNodeId);
  const nodes = net.nodes
    .filter((n) => n.id !== dropId)
    .map((n) => (n.id === keepId ? { ...n, supports: mergedSupports.length ? mergedSupports : undefined } : n));
  return { ...net, nodes, segments };
}

export function promoteJunctionNode(net: PipingNetworkSpec, nodeId: string, part?: InstalledPart): PipingNetworkSpec {
  const node = net.nodes.find((n) => n.id === nodeId);
  if (!node) return net;
  const links = adjacentSegments(net, nodeId);
  if (links.length === 3) {
    const dirs = links.map((s) => {
      const other = net.nodes.find((x) => x.id === (s.startNodeId === nodeId ? s.endNodeId : s.startNodeId));
      return other ? unit3(minus(other.positionM, node.positionM)) : ([1, 0, 0] as const);
    });
    const hasOpposed = dirs.some((a, i) => dirs.some((b, j) => i < j && dot3([...a], [...b]) < -0.99));
    if (!hasOpposed) return net;
  }
  const installed = part ?? suggestCatalogPart(net, { ...node, kind: "tee" });
  return {
    ...net,
    nodes: net.nodes.map((n) => (n.id === nodeId ? { ...n, kind: "tee", installed } : n)),
  };
}

export function connectDetachedNodes(net: PipingNetworkSpec, fromId: string, toId: string): PipingNetworkSpec {
  if (fromId === toId) return net;
  const a = net.nodes.find((n) => n.id === fromId);
  const b = net.nodes.find((n) => n.id === toId);
  const refSeg = adjacentSegments(net, fromId)[0] ?? adjacentSegments(net, toId)[0] ?? net.segments[0];
  if (!a || !b || !refSeg) return net;
  if (Math.hypot(...minus(b.positionM, a.positionM)) < 1e-4) return mergeCoincidentNodes(net, fromId, toId);
  const bridgeId = `seg_fix_${Date.now().toString(36)}`;
  const bridge: PipingSegmentSpec = {
    ...refSeg,
    id: bridgeId,
    label: `${refSeg.npsLabel} Connecting Run`,
    startNodeId: fromId,
    endNodeId: toId,
    sourceBinding: undefined,
  };
  return { ...net, segments: [...net.segments, bridge] };
}
