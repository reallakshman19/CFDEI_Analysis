import {structuralSourceFromUxml} from "./uxmlStructuralSource";
import type {
  PipingNodeKind,
  PipingNodeSpec,
  PipingSegmentSpec,
  PipingSupportClass,
  PipingSourceSupport,
  UxmlParseResult,
  Vec3,
} from "@g3d/core-contracts";
import { supportSpanClass } from "@g3d/core-contracts";
import { parseAuthoredNetworkV2 } from "./authoredUxmlV2";
import { resolveLegacyAnchorConnectivity, SNAP_MM } from "./legacyUxmlConnectivity";
import {
  extractUxmlComponentGraphic,
  extractUxmlSupportRecords,
  hydrateNodeAttachmentsFromAttrs,
  mapUxmlComponentKind,
  parsePipingSystemXml,
  resolveOperatingProps,
  resolveSectionMm,
} from "./uxmlExtractors";
import {
  AUTHORED_UXML_SCHEMA,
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



function buildNetworkFromRawUxml(doc: ParsedUxmlDocument, fileName: string): UxmlParseResult {
  const diagnostics = extractDiagnostics(doc);
  const { anchorById, find } = resolveLegacyAnchorConnectivity(doc, diagnostics);

  const nodes: PipingNodeSpec[] = [];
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
    const created: PipingNodeSpec = {
      id: `uxml_n_${nodes.length + 1}`,
      label: labelHint || a?.compId || `J-${nodes.length + 1}`,
      positionM: pos,
      kind: kindHint,
    };
    nodes.push(created);
    nodeByRoot.set(root, created);
    return created;
  };

  // Resolve supports onto host straight segments cleanly
  type HostStation = { id: string; kind: PipingNodeKind; stationMm: number; label: string; extra?: Partial<PipingNodeSpec>; sourceSupport?: PipingSourceSupport; tap?:{component:RawRecord;rootAnchorId:string;hostComponentId:string;hostSegmentId:string;stationMm:number;offsetMm:number} };
  const hostStationsBySeg = new Map<string, HostStation[]>();
  const compMap = new Map(doc.components.map((c) => [strVal(c.id), c]));
  let unresolvedSupportCount = 0;
  const supportNodeByComponent = new Map<string, PipingNodeSpec>();
  const usedSupportIds = new Set<string>();
  const tapBindings:{node:PipingNodeSpec;tap:NonNullable<HostStation["tap"]>}[]=[];
  function bindSupport(node: PipingNodeSpec, station: HostStation) {
    if(station.tap&&!tapBindings.some(t=>t.tap.rootAnchorId===station.tap!.rootAnchorId))tapBindings.push({node,tap:station.tap});
    if(station.extra?.supports?.length){const rows=[...(node.supports??[])];for(const q of station.extra.supports)if(!rows.some(x=>x.id===q.id))rows.push(q);node.supports=rows;}
    if (!station.sourceSupport) return;
    node.sourceSupports = [...(node.sourceSupports ?? []), station.sourceSupport];
    supportNodeByComponent.set(station.id,node); usedSupportIds.add(station.id);
  }

  for (const sup of doc.supports) {
    const supId = strVal(sup.componentId || sup.id);
    const restraint = rec(sup.restraint);
    const kindUpper = strVal(sup.supportKind || restraint.kind).toUpperCase();
    const nKind: PipingNodeKind = kindUpper === "ANCHOR" ? "anchor" : "guide";
    const candidates = Array.isArray(sup.hostCandidates) ? sup.hostCandidates : [];
    const viable = candidates.map(rec).filter((h) => strVal(h.segmentId) && numOrNull(h.stationMm) !== null);
    const explicit = viable.filter(h => h.confidence === "EXPLICIT_ENGINEERING");
    const host = explicit.length === 1 ? explicit[0] : viable.length === 1 ? viable[0] : undefined;
    if (!host) {
      unresolvedSupportCount += 1;
      diagnostics.push({ severity: "warning", code: "UNRESOLVED_SUPPORT", recordId: supId, message: `Support ${supId} lacks host segment candidate.` });
      continue;
    }
    const hostSegId = strVal(host.segmentId);
    const stationMm = numOrNull(host.stationMm)!;
    const supComp = compMap.get(supId);
    const supRecords = extractUxmlSupportRecords(sup, supComp, strVal(sup.id||supId), doc.axes.storedUp).map(v=>({...v,hostSegmentId:hostSegId,sourceAttrs:{...v.sourceAttrs,sourceHostSegmentId:hostSegId}}));
    const list = hostStationsBySeg.get(hostSegId) ?? [];
    const sourceSupport: PipingSourceSupport = {sourceId: strVal(sup.id || supId), sourceKind: kindUpper || "UNKNOWN", sourceHostSegmentId: hostSegId, sourceStationMm: stationMm, sourceStoredUp: doc.axes.storedUp, sourceRestraint: restraint};
    if (kindUpper !== "ANCHOR" && kindUpper !== "GUIDE") diagnostics.push({severity:"warning",code:"SOURCE_RESTRAINT_PROJECTION",recordId:supId,message:`Source ${kindUpper || "UNKNOWN"} restraint retained; GUIDE is a screening symbol, not equivalent structural restraint.`});
    list.push({ id: supId, kind: nKind, stationMm, label: `${supId} (${kindUpper || "SUP"})`, sourceSupport, extra:{supports:supRecords} });
    hostStationsBySeg.set(hostSegId, list);
  }

  // Resolve OLET midspan host points onto host pipe segments
  for (const c of doc.components.filter((x) => strVal(x.normalizedType || x.type).toUpperCase() === "OLET")) {
    const hostInfo = rec(rec(c.derived).engineeringOutletHost);
    const hostSegId = strVal(hostInfo.hostSegmentId);
    const stationMm = numOrNull(hostInfo.stationMm);
    const rootAnchorId = strVal(hostInfo.rootAnchorId);
    const joint=rec(rec(rec(c.derived).engineeringGeometry).equipmentJoint);
    const shellId=strVal(joint.shellId),station=stationMm??numOrNull(joint.stationMm);
    const root=rootAnchorId||strVal(doc.ports.find(p=>p.componentId===c.id&&p.role==="OLET_HEADER_TAP")?.anchorId);
    const candidates=doc.segments.filter(s=>strVal(s.type).toUpperCase()==="PIPE_AXIS"&&(hostSegId?s.id===hostSegId:s.componentId===shellId));
    if(candidates.length!==1||station===null||!root||!anchorById.has(root))continue;
    const host=candidates[0],a=anchorById.get(strVal(host.startAnchorId)),b=anchorById.get(strVal(host.endAnchorId)),p=anchorById.get(root);
    if(!a||!b||!p)continue;
    const scale=doc.unitScaleToM*1000,L=Math.hypot(b.pt.x-a.pt.x,b.pt.y-a.pt.y,b.pt.z-a.pt.z)*scale;
    if(station<0||station>L||!(L>0)){diagnostics.push({severity:"warning",code:"OLET_HOST_STATION_INVALID",recordId:strVal(c.id),message:"Explicit OLET host station is outside source span; no connection invented."});continue;}
    const v=[b.pt.x-a.pt.x,b.pt.y-a.pt.y,b.pt.z-a.pt.z],d=[p.pt.x-a.pt.x,p.pt.y-a.pt.y,p.pt.z-a.pt.z].map((x,i)=>(x-v[i]*station/L)*scale);
    const offset=Math.hypot(...d),axis=v.map(x=>x*scale/L),along=Math.abs(d.reduce((sum,x,i)=>sum+x*axis[i],0)),radius=numOrNull(joint.shellRadiusMm)??resolveSectionMm(compMap.get(strVal(host.componentId))??{}).odMm/2;
    if(along>SNAP_MM||Math.abs(offset-radius)>SNAP_MM||!(offset>0)){diagnostics.push({severity:"warning",code:"OLET_HOST_GEOMETRY_MISMATCH",recordId:strVal(c.id),message:"Explicit joint station and source radial location do not agree; offset connection held."});continue;}
    const id=strVal(host.id),list=hostStationsBySeg.get(id)??[];
    list.push({id:`${strVal(c.id)}_TAP`,kind:"tee",stationMm:station,label:`OLET-${strVal(c.id).slice(0,8)}`,extra:{weldType:"weldolet"},tap:{component:c,rootAnchorId:root,hostComponentId:strVal(host.componentId),hostSegmentId:id,stationMm:station,offsetMm:offset}});
    hostStationsBySeg.set(id,list);

  }

  const segments: PipingSegmentSpec[] = [];
  const bySourceSpan=new Map<string,PipingSegmentSpec[]>();
  let visualElbowCount = 0;

  const pushSeg = (comp: RawRecord, aNode: PipingNodeSpec, bNode: PipingNodeSpec, suffixLabel = "", sourceSpanId?:string) => {
    if (aNode.id === bNode.id) return;
    const compId = strVal(comp.id);
    const sec = resolveSectionMm(comp);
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
      npsLabel: sec.npsLabel,
      schedule: sec.schedule,
      outerDiameterMm: Number(sec.odMm.toFixed(2)),
      wallThicknessMm: Number(sec.wallMm.toFixed(2)),
      fluidPhase: op.fluidPhase,
      fluidDensityKgM3: op.fluidDensityKgM3,
      fluidVelocityMs: op.fluidVelocityMs,
      speedOfSoundMs: op.speedOfSoundMs,
      fluidViscosityPaS: op.fluidViscosityPaS,
      operatingPressurePa: op.operatingPressurePa,
      supportClass,
      fitInputBasis: "provisional",
      componentClass: cg.componentClass,
      componentGraphic: cg.componentGraphic,
      structuralSource: structuralSourceFromUxml(comp,doc.units),
    });
    if(sourceSpanId){const group=bySourceSpan.get(sourceSpanId)??[];group.push(segments.at(-1)!);bySourceSpan.set(sourceSpanId,group);}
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
    const totalMm = Math.hypot(bAnchor.pt.x - aAnchor.pt.x, bAnchor.pt.y - aAnchor.pt.y, bAnchor.pt.z - aAnchor.pt.z)*doc.unitScaleToM*1000;
    const startNode = ensureNodeForAnchor(startA, mapUxmlComponentKind(cKind));
    const endNode = ensureNodeForAnchor(endA, mapUxmlComponentKind(cKind));



    const stations = [...(hostStationsBySeg.get(strVal(s.id)) ?? [])].sort((x, y) => x.stationMm - y.stationMm);
    if (sType === "PIPE_AXIS" && stations.length > 0 && totalMm > 1) {
      let prevNode = startNode;
      let splitIdx = 1;
      for (const st of stations) {
        if (st.stationMm < -SNAP_MM || st.stationMm > totalMm + SNAP_MM) { diagnostics.push({severity:"warning",code:"SUPPORT_STATION_OUT_OF_RANGE",recordId:st.id,message:"Source station outside host span; no endpoint restraint invented."}); continue; }
        if (st.stationMm <= SNAP_MM) {
          if (st.kind === "anchor" || startNode.kind === "free") startNode.kind = st.kind;
          if (st.extra?.weldType) startNode.weldType = st.extra.weldType;
          bindSupport(startNode,st);
          continue;
        }
        if (totalMm - st.stationMm <= SNAP_MM) {
          if (st.kind === "anchor" || endNode.kind === "free") endNode.kind = st.kind;
          if (st.extra?.weldType) endNode.weldType = st.extra.weldType;
          bindSupport(endNode,st);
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
        if (Math.hypot(...stNode.positionM.map((v,i)=>v-prevNode.positionM[i])) < SNAP_MM/1000) {
          if (st.kind === "anchor" || prevNode.kind === "free") prevNode.kind = st.kind; bindSupport(prevNode,st); continue;
        }
        nodes.push(stNode); bindSupport(stNode,st);
        pushSeg(comp, prevNode, stNode, `[${splitIdx++}]`,strVal(s.id));
        prevNode = stNode;
      }
      pushSeg(comp, prevNode, endNode, splitIdx > 1 ? `[${splitIdx}]` : "",strVal(s.id));
    } else {
      pushSeg(comp, startNode, endNode,"",strVal(s.id));
    }
  }

  // A declared equipment joint is a centreline-to-shell radial offset,
  // not a coordinate snap and not an extra support.
  for(const {node,tap} of tapBindings){
    const root=ensureNodeForAnchor(tap.rootAnchorId,"tee");
    if(root.id===node.id)continue;
    pushSeg(tap.component,node,root,"[explicit header offset]");
    const seg=segments.at(-1)!;seg.componentClass="RIGID";seg.componentGraphic={rawType:"OLET_HEADER_OFFSET"};seg.sourceRigidOffset={hostComponentId:tap.hostComponentId,hostSegmentId:tap.hostSegmentId,stationMm:tap.stationMm,rootAnchorId:tap.rootAnchorId,offsetMm:tap.offsetMm};seg.fitInputBasis="provisional";
    diagnostics.push({severity:"info",code:"OLET_EXPLICIT_HOST_OFFSET",recordId:strVal(tap.component.id),message:"Source equipment joint verified against actual radial shell point and host station; exact centreline offset retained separately from pipe spans."});
  }

  // Preserve the qualified physical source host in the graphical projection:
  // split spans retain the same directed axis; only an incident mapped span may be used.
  for(const n of nodes)for(const q of n.supports??[]){
    if(!q.hostSegmentId)continue;
    const host=(bySourceSpan.get(q.hostSegmentId)??[]).find(s=>s.startNodeId===n.id||s.endNodeId===n.id);
    if(host)q.hostSegmentId=host.id;else{q.hostSegmentId=undefined;diagnostics.push({severity:"warning",code:"SUPPORT_GRAPHIC_HOST_UNRESOLVED",recordId:q.id,message:"Normalized symbol host not resolved; raw source identity retained."});}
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
        cpNode.kind = "elbow";cpNode.componentGraphic={...extractUxmlComponentGraphic(c,doc.unitScaleToM,doc.axes.storedUp).componentGraphic};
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
        const legEnd = ensureNodeForAnchor(aId,"free"),role=anchorById.get(aId)?.role,prior=segments.length;
        pushSeg(c,cpNode,legEnd);
        if(segments.length>prior){const s=segments.at(-1)!,bo=numOrNull(geom.branchOdMm),bt=numOrNull(geom.branchWallThicknessMm),ho=s.outerDiameterMm,ht=s.wallThicknessMm;
          s.componentGraphic={...s.componentGraphic,sourcePortRole:role,headerOdMm:ho,headerWallMm:ht,branchOdMm:bo??undefined,branchWallMm:bt??undefined};
          if(role==="BP"&&bo!==null&&bt!==null&&bo>2*bt&&bt>0){s.outerDiameterMm=bo;s.wallThicknessMm=bt;s.npsLabel=strVal(c.branchBore||"UNKNOWN");s.schedule="SOURCE";}
          else if(role==="BP")diagnostics.push({severity:"warning",code:"TEE_BRANCH_SECTION_HELD",recordId:strVal(c.id),message:"Branch OD/wall absent; source exact branch section not established."});
        }
      }
    }

    // Hydrate round-tripped EI node attachments (if present in rawAttributes)
    const targetNodeAnchor = cpAnchor || (Array.isArray(c.anchorIds) ? strVal((c.anchorIds as unknown[])[0]) : "");
    const hasAttachment = ["ACOUSTIC-SOURCE-JSON", "DEAD-LEG-JSON", "SBC-JSON", "THERMOWELL-JSON"].some(key => typeof attrs[key] === "string" && String(attrs[key]).trim());
    if (hasAttachment && kindUpper !== "SUPPORT" && targetNodeAnchor && anchorById.has(targetNodeAnchor)) {
      hydrateNodeAttachmentsFromAttrs(ensureNodeForAnchor(targetNodeAnchor), attrs);
    }
  }

  // Restore source support metadata only at its explicitly resolved host station.
  // Never assign to an unrelated nearest point solely by proximity.
  for (const sup of doc.supports) {
    const id = strVal(sup.componentId || sup.id);
    const comp = compMap.get(strVal(sup.componentId));
    const resolved = supportNodeByComponent.get(id);
    if (resolved && comp) {
      const attrs = rec(comp.rawAttributes);
      const savedLabel = strVal(attrs["NODE-LABEL"]);
      if (savedLabel) resolved.label = savedLabel;
      hydrateNodeAttachmentsFromAttrs(resolved, attrs);
    } else if (!usedSupportIds.has(id) && Array.isArray(sup.hostCandidates) && sup.hostCandidates.length) {
      unresolvedSupportCount += 1;
      diagnostics.push({severity:"warning",code:"UNRESOLVED_SUPPORT_HOST",recordId:id,message:"No valid source host station was emitted; no support attachment relocated."});
    }
  }
  if (nodes.length === 0) {
    throw new Error("UXML contained no valid geometry anchors.");
  }
  if (!nodes.some((n) => n.kind === "anchor")) {
    diagnostics.push({ severity: "warning", code: "NO_SOURCE_ANCHOR", message: "No explicit anchor in UXML source; no restraint was invented." });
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
  return parsed.adapter.schema === AUTHORED_UXML_SCHEMA
    ? parseAuthoredNetworkV2(parsed, fileName)
    : buildNetworkFromRawUxml(parsed, fileName);
}
