import type {
  PipingNodeKind,
  PipingNodeSpec,
  PipingSegmentSpec,
  PipingSupportClass,
  PipingSupportRecordSpec,
  UxmlParseResult,
  Vec3,
} from "@g3d/core-contracts";
import { supportSpanClass } from "@g3d/core-contracts";
import {
  extractUxmlComponentGraphic,
  extractUxmlSupportRecords,
  hydrateNodeAttachmentsFromAttrs,
  mapUxmlComponentKind,
  parsePipingSystemXml,
  parsePointMm,
  resolveOperatingProps,
  resolveSectionMm,
} from "./uxmlExtractors";
import {
  decodeRawUxml,
  extractDiagnostics,
  numOrNull,
  parseXmlElementTree,
  rec,
  strVal,
  uxmlPointToThreeM,
  type ParsedUxmlDocument,
  type PointMm,
  type RawRecord,
} from "./uxmlModel";

import { buildPtsNativeNetwork, isPtsNativeUxml } from "./uxmlPtsNative";
import {isPtsAdapter,logicalAnchors,joinPtsLogicalAnchors,ptsPortConflict,retainPtsSection} from "./uxmlPtsAdapter";
import { preserveStructuralSource } from "./uxmlStructuralSource";
import { forEachCoincidentPair } from "./uxmlSpatialPairs";
import { bindUxmlWorkingHosts } from "./uxmlWorkingHosts";
import { readAuthoredLineClass } from "./uxmlAuthoredLineClass";

const SNAP_MM = 0.5;

function buildNetworkFromRawUxml(doc: ParsedUxmlDocument, fileName: string): UxmlParseResult {
  const diagnostics = extractDiagnostics(doc);
  const ptsAdapter=isPtsAdapter(doc),logicalByAnchor=logicalAnchors(doc);
  const snapRaw = SNAP_MM / (doc.unitScaleToM * 1000);
  const anchorById = new Map<string, { id: string; compId: string; role: string; pt: PointMm }>();
  for (const a of doc.anchors) {
    const pt = parsePointMm(a.point);
    const id = strVal(a.id);
    if (!id || !pt) continue;
    anchorById.set(id, { id, compId: strVal(a.componentId), role: strVal(a.role), pt });
  }

  // Disjoint-set unification over reciprocal Ports + coincident anchor positions
  const parent = new Map<string, string>();
  for (const id of anchorById.keys()) parent.set(id, id);
  const find = (a: string): string => {
    let r = a;
    while (parent.get(r) && parent.get(r) !== r) r = parent.get(r)!;
    let cur = a;
    while (cur !== r) {
      const nxt = parent.get(cur) ?? r;
      parent.set(cur, r);
      cur = nxt;
    }
    return r;
  };
  const unite = (a: string, b: string): void => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const portById = new Map(doc.ports.map((p) => [strVal(p.id), p]));
  for (const p of doc.ports) {
    const targetId = strVal(p.connectsTo);
    if (!targetId || targetId === "ENDPOINT") continue;
    const q = portById.get(targetId);
    if (!q) {
      diagnostics.push({ severity: "warning", code: "DANGLING_PORT", recordId: strVal(p.id), message: `Port ${strVal(p.id)} references missing target ${targetId}.` });
      continue;
    }
    const aId = strVal(p.anchorId), bId = strVal(q.anchorId);
    if (strVal(q.connectsTo) !== strVal(p.id)) diagnostics.push({ severity: "warning", code: "STRUCTURAL_ONE_WAY_PORT", recordId: strVal(p.id), message: "Reciprocal connectivity not confirmed; structural review required." });
    if (anchorById.has(aId) && anchorById.has(bId)) {
      const a = anchorById.get(aId)!.pt, b = anchorById.get(bId)!.pt;
      if(ptsAdapter&&ptsPortConflict(logicalByAnchor,anchorById.get(aId)!,anchorById.get(bId)!,doc.unitScaleToM,diagnostics,strVal(p.id)))continue;
      if (Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)>snapRaw) diagnostics.push({ severity: "warning", code: "STRUCTURAL_PORT_OFFSET", recordId: strVal(p.id), message: "Connected ports have inconsistent coordinates; structural review required." });
      unite(aId, bId);
    }
  }

  const allAnchors = [...anchorById.values()];
  if(ptsAdapter)joinPtsLogicalAnchors(allAnchors,logicalByAnchor,doc.unitScaleToM,unite,diagnostics);
  forEachCoincidentPair(allAnchors.map(a=>a.pt),snapRaw,(i,j)=>{
    const A=allAnchors[i],B=allAnchors[j];
    if(ptsAdapter){
      if(find(A.id)!==find(B.id)&&(!logicalByAnchor.get(A.id)||!logicalByAnchor.get(B.id)))
        diagnostics.push({severity:"warning",code:"PIPETOOLS_UNPROVEN_COINCIDENCE",recordId:A.id,message:"Coincident anchors without common authored node identity were not joined."});
      return;
    }
    if (find(A.id) !== find(B.id) && A.compId !== B.compId) diagnostics.push({ severity: "warning", code: "STRUCTURAL_COINCIDENT_JOIN", recordId: A.id, message: `Graphical proximity join ${A.id} ↔ ${B.id} lacks proven reciprocal connection; structural review required.` });
    unite(A.id,B.id);
  });

  const anchorsByRoot = new Map<string, string[]>();
  for (const id of anchorById.keys()) { const k=find(id); const a=anchorsByRoot.get(k)??[]; a.push(id); anchorsByRoot.set(k,a); }
  const nodes: PipingNodeSpec[] = [];
  const createdNodeIds = new Set<string>();
  const nodeByRoot = new Map<string, PipingNodeSpec>();
  const ensureNodeForAnchor = (anchorId: string, kindHint: PipingNodeKind = "free", labelHint?: string): PipingNodeSpec => {
    const root = find(anchorId);
    const existing = nodeByRoot.get(root);
    if (existing) {
      if (existing.kind === "free" && kindHint !== "free") existing.kind = kindHint;
      return existing;
    }
    const a = anchorById.get(anchorId);
    const pos = a ? uxmlPointToThreeM(a.pt, doc.unitScaleToM, doc.axes.storedUp) : ([0, 0, 0] as Vec3);
    const logical = ptsAdapter ? logicalByAnchor.get(anchorId) : undefined;
    const created: PipingNodeSpec = {
      id: logical && !createdNodeIds.has(logical) ? logical : `uxml_n_${nodes.length + 1}`,
      label: labelHint || a?.compId || `J-${nodes.length + 1}`,
      positionM: pos,
      sourceAnchorIds: anchorsByRoot.get(root),
      kind: kindHint,
    };
    nodes.push(created);
    createdNodeIds.add(created.id);
    nodeByRoot.set(root, created);
    return created;
  };

  // Resolve supports onto host straight segments cleanly
  type HostStation = { id: string; kind: PipingNodeKind; stationMm: number; label: string; extra?: Partial<PipingNodeSpec> };
  const hostStationsBySeg = new Map<string, HostStation[]>();
  const compMap = new Map(doc.components.map((c) => [strVal(c.id), c]));
  let unresolvedSupportCount = 0;

  for (const sup of doc.supports) {
    const supId = strVal(sup.componentId || sup.id);
    const restraint = rec(sup.restraint);
    const kindUpper = strVal(sup.supportKind || restraint.kind).toUpperCase();
    const nKind: PipingNodeKind = kindUpper === "ANCHOR" ? "anchor" : "guide";
    const candidates = Array.isArray(sup.hostCandidates) ? sup.hostCandidates : [];
    const host = candidates.map(rec).find((h) => strVal(h.segmentId) && numOrNull(h.stationMm) !== null);
    if (!host) {
      unresolvedSupportCount += 1;
      diagnostics.push({ severity: "warning", code: "UNRESOLVED_SUPPORT", recordId: supId, message: `Support ${supId} lacks host segment candidate.` });
      const aId=strVal(sup.supportAnchorId);
      if(anchorById.has(aId)){
        const n=ensureNodeForAnchor(aId,nKind,supId),rows=extractUxmlSupportRecords(sup,compMap.get(supId),supId,doc.axes.storedUp).map(r=>({...r,sourceAttrs:{...r.sourceAttrs,sourceSupportAnchorId:aId}}));
        const merged=[...(n.supports??[])];for(const r of rows)if(!merged.some(q=>q.id===r.id))merged.push(r);n.supports=merged;
      }
      continue;
    }
    const hostSegId = strVal(host.segmentId);
    const stationMm = numOrNull(host.stationMm)!;
    const supComp = compMap.get(supId);
    const supRecords = extractUxmlSupportRecords(sup, supComp, supId, doc.axes.storedUp).map(r => ({ ...r, hostSegmentId: hostSegId, sourceAttrs: { ...r.sourceAttrs, sourceSupportAnchorId: strVal(sup.supportAnchorId), stationMm } }));
    const list = hostStationsBySeg.get(hostSegId) ?? [];
    list.push({ id: supId, kind: nKind, stationMm, label: `${supId} (${kindUpper || "SUP"})`, extra: { supports: supRecords } });
    hostStationsBySeg.set(hostSegId, list);
  }

  // Resolve OLET midspan host points onto host pipe segments
  for (const c of doc.components.filter((x) => strVal(x.normalizedType || x.type).toUpperCase() === "OLET")) {
    const hostInfo = rec(rec(c.derived).engineeringOutletHost);
    const hostSegId = strVal(hostInfo.hostSegmentId);
    const stationMm = numOrNull(hostInfo.stationMm);
    const rootAnchorId = strVal(hostInfo.rootAnchorId);
    if (hostSegId && stationMm !== null && rootAnchorId && anchorById.has(rootAnchorId)) {
      const list = hostStationsBySeg.get(hostSegId) ?? [];
      const oletId = strVal(c.id);
      list.push({
        id: `${oletId}_TAP`,
        kind: "tee",
        stationMm,
        label: `OLET-${oletId.slice(0, 8)}`,
        extra: { weldType: "weldolet" },
      });
      hostStationsBySeg.set(hostSegId, list);
    }
  }

  const segments: PipingSegmentSpec[] = [];
  let visualElbowCount = 0;

  const pushSeg = (comp: RawRecord, aNode: PipingNodeSpec, bNode: PipingNodeSpec, suffixLabel = "", sourceBinding?: PipingSegmentSpec["sourceBinding"]) => {
    if (aNode.id === bNode.id) return;
    const compId = strVal(comp.id);
    const sec = resolveSectionMm(comp);
    if(ptsAdapter)retainPtsSection(comp,sec);
    const op = resolveOperatingProps(comp, doc.pressureScaleToPa, diagnostics, compId);
    const cg = extractUxmlComponentGraphic(comp, doc.unitScaleToM, doc.axes.storedUp);
    const lenM = Math.hypot(
      bNode.positionM[0] - aNode.positionM[0],
      bNode.positionM[1] - aNode.positionM[1],
      bNode.positionM[2] - aNode.positionM[2]
    );
    if (lenM < 1e-4) return;
    let supportClass: PipingSupportClass = op.explicitSupport ?? "medium";
    if (!op.explicitSupport) {
      try {
        supportClass = supportSpanClass(Math.min(762, Math.max(60, sec.odMm)), lenM);
      } catch {
        supportClass = "medium";
      }
    }
    const baseLabel = strVal(comp.name || comp.lineKey || comp.pipelineRef || compId);
    segments.push({
      id: `uxml_s_${segments.length + 1}`,
      label: suffixLabel ? `${baseLabel} ${suffixLabel}` : baseLabel,
      startNodeId: aNode.id,
      endNodeId: bNode.id,
      sourceBinding,
      npsLabel: sec.npsLabel,
      schedule: sec.schedule,
      outerDiameterMm: ptsAdapter ? sec.odMm : Number(sec.odMm.toFixed(2)),
      wallThicknessMm: ptsAdapter ? sec.wallMm : Number(sec.wallMm.toFixed(2)),
      fluidPhase: op.fluidPhase,
      fluidDensityKgM3: op.fluidDensityKgM3,
      fluidVelocityMs: op.fluidVelocityMs,
      speedOfSoundMs: op.speedOfSoundMs,
      fluidViscosityPaS: op.fluidViscosityPaS,
      operatingPressurePa: op.operatingPressurePa,
      supportClass,
      componentClass: cg.componentClass,
      componentGraphic: cg.componentGraphic,
    });
  };

  // Emit Segments (splitting PIPE_AXIS at mid-span supports/OLET hosts)
  for (const s of doc.segments) {
    const sType = strVal(s.type).toUpperCase();
    if (sType === "SUPPORT_ASSOCIATION") continue;
    const compId = strVal(s.componentId);
    const comp = compMap.get(compId);
    if (!comp) continue;
    const startA = strVal(s.startAnchorId), endA = strVal(s.endAnchorId);
    if (!startA || !endA || !anchorById.has(startA) || !anchorById.has(endA)) continue;

    const cKind = strVal(comp.normalizedType || comp.type).toUpperCase();
    if (cKind === "TEE" || cKind === "CROSS") continue; // Handled explicitly via CP below

    const aAnchor = anchorById.get(startA)!;
    const bAnchor = anchorById.get(endA)!;
    const totalMm = Math.hypot(bAnchor.pt.x - aAnchor.pt.x, bAnchor.pt.y - aAnchor.pt.y, bAnchor.pt.z - aAnchor.pt.z) * doc.unitScaleToM * 1000;
    const startNode = ensureNodeForAnchor(startA, mapUxmlComponentKind(cKind));
    const endNode = ensureNodeForAnchor(endA, mapUxmlComponentKind(cKind));

    const mergeSupports = (target: PipingNodeSpec, extra?: Partial<PipingNodeSpec>) => {
      if (extra?.weldType) target.weldType = extra.weldType;
      if (extra?.supports?.length) {
        const cur: PipingSupportRecordSpec[] = [...(target.supports ?? [])];
        for (const sRec of extra.supports) if (!cur.some((x) => x.id === sRec.id)) cur.push(sRec);
        target.supports = cur;
      }
    };

    const stations = [...(hostStationsBySeg.get(strVal(s.id)) ?? [])].sort((x, y) => x.stationMm - y.stationMm);
    if (sType === "PIPE_AXIS" && stations.length > 0 && totalMm > 1) {
      let prevNode = startNode;
      let prevStationMm = 0;
      let splitIdx = 1;
      for (const st of stations) {
        if (st.stationMm <= SNAP_MM) {
          if (st.kind === "anchor" || startNode.kind === "free") startNode.kind = st.kind;
          mergeSupports(startNode, st.extra);
          continue;
        }
        if (totalMm - st.stationMm <= SNAP_MM) {
          if (st.kind === "anchor" || endNode.kind === "free") endNode.kind = st.kind;
          mergeSupports(endNode, st.extra);
          continue;
        }
        const t = st.stationMm / totalMm;
        const ptMm: PointMm = {
          x: aAnchor.pt.x + (bAnchor.pt.x - aAnchor.pt.x) * t,
          y: aAnchor.pt.y + (bAnchor.pt.y - aAnchor.pt.y) * t,
          z: aAnchor.pt.z + (bAnchor.pt.z - aAnchor.pt.z) * t,
        };
        const stNode: PipingNodeSpec = {
          id: `uxml_n_${nodes.length + 1}`,
          label: st.label,
          positionM: uxmlPointToThreeM(ptMm, doc.unitScaleToM, doc.axes.storedUp),
          kind: st.kind,
          ...st.extra,
        };
        nodes.push(stNode);
        pushSeg(comp, prevNode, stNode, `[${splitIdx++}]`, {componentId:compId, segmentId:strVal(s.id), startAnchorId:startA, endAnchorId:endA, startStationMm:prevStationMm, endStationMm:st.stationMm});
        prevNode = stNode; prevStationMm = st.stationMm;
      }
      pushSeg(comp, prevNode, endNode, splitIdx > 1 ? `[${splitIdx}]` : "", {componentId:compId,segmentId:strVal(s.id),startAnchorId:startA,endAnchorId:endA,startStationMm:prevStationMm,endStationMm:totalMm});
    } else {
      // CII rigid/fitting segments also have explicit source endpoint restraints.
      // Preserve them at the named exact endpoint, rather than silently dropping
      // every non-PIPE_AXIS host record (or inventing a new graphical anchor).
      for(const st of stations){
        const target=Math.abs(st.stationMm)<1e-6?startNode:Math.abs(st.stationMm-totalMm)<1e-6?endNode:undefined;
        const targetAnchor=target===startNode?aAnchor:target===endNode?bAnchor:undefined;
        const rs=st.extra?.supports??[];
        const exact=!!targetAnchor&&rs.length>0&&rs.every(r=>{
          const a=anchorById.get(strVal(r.sourceAttrs?.sourceSupportAnchorId));
          return !!a&&Math.hypot(a.pt.x-targetAnchor.pt.x,a.pt.y-targetAnchor.pt.y,a.pt.z-targetAnchor.pt.z)*doc.unitScaleToM*1000<1e-6;
        });
        if(target&&exact){if(st.kind==="anchor"||target.kind==="free")target.kind=st.kind;mergeSupports(target,st.extra);}
        else{
          unresolvedSupportCount++;
          diagnostics.push({severity:"warning",code:"STRUCTURAL_UNRESOLVED_FITTING_SUPPORT",recordId:st.id,message:"Non-pipe host support station or source endpoint mismatch; explicit source review required."});
          // Preserve every unresolved record at its source anchor for a graphical review.
          for(const r of rs){const aId=strVal(r.sourceAttrs?.sourceSupportAnchorId);if(anchorById.has(aId)){const n=ensureNodeForAnchor(aId,st.kind,st.label);mergeSupports(n,{supports:[r]});}}
        }
      }
      pushSeg(comp, startNode, endNode, "", {componentId:compId,segmentId:strVal(s.id),startAnchorId:startA,endAnchorId:endA,startStationMm:0,endStationMm:totalMm});
    }
  }

  // Emit TEE / CROSS center-to-port legs & mark branchOdMm
  for (const c of doc.components) {
    const kindUpper = strVal(c.normalizedType || c.type).toUpperCase();
    const attrs = rec(c.rawAttributes);
    const derived = rec(c.derived);
    const geom = rec(derived.engineeringGeometry);
    const cpAnchor = (Array.isArray(c.anchorIds) ? (c.anchorIds as unknown[]).map(strVal) : []).find(
      (id) => anchorById.get(id)?.role === "CP"
    );

    if (kindUpper === "ELBOW") {
      if (cpAnchor) {
        const cpNode = ensureNodeForAnchor(cpAnchor, "elbow", strVal(c.name || c.id));
        cpNode.kind = "elbow";
      }
      const basis = strVal(attrs["ENGINEERING-BEND-BASIS"] || derived.engineeringGeometryStatus);
      if (basis.includes("VISUAL_CORNER_ONLY")) {
        visualElbowCount += 1;
        diagnostics.push({
          severity: "warning",
          code: "VISUAL_CORNER_ONLY",
          recordId: strVal(c.id),
          message: `Elbow ${strVal(c.id)}: visual corner only (unconverted tangent arc).`,
        });
      }
    }

    if ((kindUpper === "TEE" || kindUpper === "CROSS") && cpAnchor) {
      const cpNode = ensureNodeForAnchor(cpAnchor, "tee", strVal(c.name || c.id));
      cpNode.kind = "tee";
      cpNode.branchOdMm = numOrNull(geom.branchOdMm) ?? numOrNull(c.branchBore) ?? undefined;
      for (const aId of Array.isArray(c.anchorIds) ? (c.anchorIds as unknown[]).map(strVal) : []) {
        if (aId === cpAnchor || !anchorById.has(aId)) continue;
        const legEnd = ensureNodeForAnchor(aId, "free");
        pushSeg(c, cpNode, legEnd, "", {componentId:strVal(c.id),segmentId:`tee-leg:${cpAnchor}:${aId}`,startAnchorId:cpAnchor,endAnchorId:aId});
      }
    }

    // Hydrate round-tripped EI node attachments (if present in rawAttributes)
    const targetNodeAnchor = cpAnchor || (Array.isArray(c.anchorIds) ? strVal((c.anchorIds as unknown[])[0]) : "");
    if (targetNodeAnchor && anchorById.has(targetNodeAnchor)) {
      hydrateNodeAttachmentsFromAttrs(ensureNodeForAnchor(targetNodeAnchor), attrs);
    }
  }

  // Hydrate attachment JSON stored on SUPPORT records (when round-tripping exported UXML)
  for (const sup of doc.supports) {
    const aId = strVal(sup.supportAnchorId);
    const a = aId ? anchorById.get(aId) : undefined;
    const comp = compMap.get(strVal(sup.componentId));
    if (!a || !comp) continue;
    const attrs = rec(comp.rawAttributes);
    const posM = uxmlPointToThreeM(a.pt, doc.unitScaleToM, doc.axes.storedUp);
    let bestNode: PipingNodeSpec | undefined;
    let bestDist = 0.005;
    for (const candidate of nodes) {
      const d = Math.hypot(
        candidate.positionM[0] - posM[0],
        candidate.positionM[1] - posM[1],
        candidate.positionM[2] - posM[2]
      );
      if (d <= bestDist) {
        bestDist = d;
        bestNode = candidate;
      }
    }
    if (bestNode) {
      const savedLabel = strVal(attrs["NODE-LABEL"]);
      if (savedLabel) bestNode.label = savedLabel;
      hydrateNodeAttachmentsFromAttrs(bestNode, attrs);
    }
  }

  bindUxmlWorkingHosts(nodes,segments,id=>{const a=anchorById.get(id);return a?uxmlPointToThreeM(a.pt,doc.unitScaleToM,doc.axes.storedUp):undefined;});

  if (nodes.length === 0) {
    throw new Error("UXML contained no valid geometry anchors.");
  }
  if (!ptsAdapter && !nodes.some((n) => n.kind === "anchor")) {
    diagnostics.push({ severity: "warning", code: "STRUCTURAL_GRAPHIC_ANCHOR", recordId: nodes[0].id, message: "Graphic fallback anchor is not a source restraint; structural review required." });
    nodes[0].kind = "anchor";
  }

  const name = strVal(doc.header.modelId || fileName.replace(/\.(uxml|xml)$/i, "") || "Imported UXML");
  const meta = {
    schemaVersion: doc.schemaVersion,
    profile: doc.profile,
    modelId: name,
    purpose: strVal(doc.header.purpose || doc.adapter.schema),
    axes: doc.axes,
    exportLocks: doc.exportLocks,
    diagnostics,
    componentCount: doc.components.length,
    anchorCount: doc.anchors.length,
    portCount: doc.ports.length,
    segmentCount: doc.segments.length,
    supportCount: doc.supports.length,
    visualElbowCount,
    unresolvedSupportCount,
  };

  return {
    dialect: "uxml-topology-v1",
    network: {
      id: `uxml_${Date.now().toString(36)}`,
      name,
      description: `Imported UXML (${doc.components.length} components, ${segments.length} spans, ${doc.supports.length} supports)`,
      nodes,
      segments,
      uxmlMeta: meta,
      ...readAuthoredLineClass(doc, diagnostics),
      structuralSource: preserveStructuralSource(doc),
    },
    meta,
  };
}

/**
 * Parses a legacy CFDEI UXML topology document (`uxml-topology-v1` / `UXML-TOPOLOGY-FULL`
 * or `<PipingSystem>` XML) into a connected 3D `PipingNetworkSpec` + diagnostics metadata.
 */
export function parseUxmlToPipingNetwork(xmlText: string, fileName = "Imported UXML"): UxmlParseResult {
  const root = parseXmlElementTree(xmlText);
  if (root.tag === "PipingSystem") {
    return parsePipingSystemXml(root, fileName);
  }
  const parsed = decodeRawUxml(root);
  const result = isPtsNativeUxml(parsed) ? buildPtsNativeNetwork(parsed,fileName) : buildNetworkFromRawUxml(parsed, fileName);
  result.network.sourceXml = xmlText;
  return result;
}
