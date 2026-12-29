import {checkedStructuralSource} from "./uxmlStructuralSource";
import type { PipingNodeSpec, PipingSegmentSpec, UxmlParseResult, Vec3 } from "@g3d/core-contracts";
import { extractDiagnostics, numOrNull, rec, strVal, type ParsedUxmlDocument, type RawRecord } from "./uxmlModel";
import { parsePointMm } from "./uxmlExtractors";

const nodeKinds = new Set(["anchor", "guide", "elbow", "tee", "reducer", "valve", "psv", "flange", "dead_leg", "sbc", "free"]);
const supportClasses = new Set(["stiff", "medium_stiff", "medium", "flexible"]);
const weldTypes = new Set(["unreinforced_stub", "weldolet", "forged_tee", "full_encirclement_saddle"]);
const phases = new Set(["gas", "liquid", "two_phase"]);

function requiredText(value: unknown, label: string): string {
  if (typeof value !== "string" || !value) throw new Error(`Missing ${label} in authored UXML.`);
  return value;
}
function number(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Invalid ${label} in authored UXML.`);
  return value;
}
function optionalNumber(value: unknown, label: string): number | undefined {
  return value === undefined ? undefined : number(value, label);
}
function enumValue<T extends string>(value: unknown, allowed: Set<string>, label: string): T {
  if (typeof value !== "string" || !allowed.has(value)) throw new Error(`Invalid ${label} in authored UXML.`);
  return value as T;
}
function indexed(records: RawRecord[], label: string): Map<string, RawRecord> {
  const m = new Map<string, RawRecord>();
  for (const r of records) {
    const id = requiredText(r.id, label + " id");
    if (m.has(id)) throw new Error(`Duplicate ${label} ${id} in authored UXML.`);
    m.set(id, r);
  }
  return m;
}
function pointM(point: unknown): Vec3 {
  const p = parsePointMm(point);
  if (!p) throw new Error("Invalid authored UXML anchor coordinates.");
  return [p.x / 1000, p.z / 1000, -p.y / 1000];
}
function equalPoint(a: Vec3, b: Vec3): boolean { return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]) <= 1e-10; }
function exactPosition(value: unknown, anchor: unknown): Vec3 {
  if (!Array.isArray(value) || value.length !== 3) throw new Error("Invalid authored node position.");
  const p: Vec3 = [number(value[0], "X"), number(value[1], "Y"), number(value[2], "Z")];
  if (!equalPoint(p, pointM(anchor))) throw new Error("Authored node position disagrees with physical anchor.");
  return p;
}
function checkedGraphic(value:unknown):NonNullable<PipingNodeSpec["componentGraphic"]>{
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Invalid component graphic metadata.");
 const q=rec(value);
 for(const [k,v] of Object.entries(q)){
   if(["cpPointM","operatorDir"].includes(k)){if(!Array.isArray(v)||v.length!==3||v.some(x=>typeof x!=="number"||!Number.isFinite(x)))throw Error("Invalid graphic vector.");}
   else if(typeof v==="number"&&!Number.isFinite(v))throw Error("Invalid graphic dimension.");
   else if(typeof v!=="number"&&typeof v!=="string"&&typeof v!=="boolean")throw Error("Invalid graphic field.");
 }
 return structuredClone(q) as NonNullable<PipingNodeSpec["componentGraphic"]>;
}
function nodeFromRecord(c: RawRecord, anchor: RawRecord): PipingNodeSpec {
  const a = rec(c.rawAttributes);
  const node: PipingNodeSpec = {
    id: requiredText(a["CFDEI-NODE-ID"], "node ID"),
    label: typeof a["NODE-LABEL"] === "string" ? a["NODE-LABEL"] : "",
    kind: enumValue(a["NODE-KIND"], nodeKinds, "node kind"),
    positionM: exactPosition(a["POSITION-M"], anchor.point),
  };
  if (a["NODE-SUPPORT-CLASS"] !== undefined) node.supportClass = enumValue<NonNullable<PipingNodeSpec["supportClass"]>>(a["NODE-SUPPORT-CLASS"], supportClasses, "node support class");
  if (a["WELD-TYPE"] !== undefined) node.weldType = enumValue<NonNullable<PipingNodeSpec["weldType"]>>(a["WELD-TYPE"], weldTypes, "weld type");
  if (a["BRANCH-OD-MM"] !== undefined) node.branchOdMm = number(a["BRANCH-OD-MM"], "branch OD");
  if (a["SOURCE-SUPPORTS"] !== undefined) {
    if (!Array.isArray(a["SOURCE-SUPPORTS"])) throw new Error("Invalid source support list.");
    node.sourceSupports = a["SOURCE-SUPPORTS"].map(x=>{const r=rec(x);return {sourceId:requiredText(r.sourceId,"source support ID"),sourceKind:requiredText(r.sourceKind,"source support kind"),sourceHostSegmentId:requiredText(r.sourceHostSegmentId,"source host ID"),sourceStationMm:number(r.sourceStationMm,"source station"),...(r.sourceStoredUp===undefined?{}:{sourceStoredUp:requiredText(r.sourceStoredUp,"source axes")}),sourceRestraint:rec(r.sourceRestraint)};});
  }
  if(a["CFDEI-GRAPHIC-SUPPORTS"]!==undefined){
    const rows=a["CFDEI-GRAPHIC-SUPPORTS"];
    if(!Array.isArray(rows)||rows.some(x=>!x||typeof x!=="object"||typeof x.id!=="string"||typeof x.family!=="string"||(x.gapMm!==undefined&&(!Number.isFinite(x.gapMm)||x.gapMm<0)))||new Set(rows.map(x=>x.id)).size!==rows.length)throw Error("Invalid graphic support records.");
    node.supports=structuredClone(rows);
  }
  if(a["CFDEI-COMPONENT-GRAPHIC"]!==undefined)node.componentGraphic=checkedGraphic(a["CFDEI-COMPONENT-GRAPHIC"]);
  // Attachments are structured per-node records: retain independent host
  // identities and allow the screening validity layer to report missing data.
  for (const [key, attr] of [["acousticSource","ACOUSTIC-SOURCE"],["deadLeg","DEAD-LEG"],["sbc","SBC"],["thermowell","THERMOWELL"]] as const) {
    if (a[attr] === undefined) continue;
    if (!a[attr] || typeof a[attr] !== "object" || Array.isArray(a[attr])) throw new Error(`Invalid ${attr} record.`);
    const value = rec(a[attr]);
    if (value.hostSegmentId !== undefined && typeof value.hostSegmentId !== "string") throw new Error(`Invalid ${attr} host identity.`);
    Object.assign(node, { [key]: value });
  }
  return node;
}

/** Read the authored v2 graph from physical UXML anchor/reciprocal-port
 * incidence, not coordinate snapping or a serialized replacement network. */
export function parseAuthoredNetworkV2(doc: ParsedUxmlDocument, fileName: string): UxmlParseResult {
  if (doc.axes.storedUp.toUpperCase() !== "+Z" || doc.unitScaleToM !== 0.001) throw new Error("Authored UXML v2 requires Z-up millimetres.");
  const components = indexed(doc.components, "component"), anchors = indexed(doc.anchors, "anchor"), ports = indexed(doc.ports, "port");
  const nodeByComp = new Map<string, PipingNodeSpec>(), nodeIds = new Set<string>(), segments: PipingSegmentSpec[] = [], segIds = new Set<string>();
  const diagnostics = extractDiagnostics(doc);
  for (const [id,c] of components) {
    const attrs = rec(c.rawAttributes);
    if (!("CFDEI-NODE-ID" in attrs)) continue;
    if (!Array.isArray(c.anchorIds) || c.anchorIds.length !== 1) throw new Error(`Node ${id} needs one canonical anchor.`);
    const a = anchors.get(strVal(c.anchorIds[0]));
    if (!a || a.componentId !== id) throw new Error(`Node ${id} anchor owner mismatch.`);
    const node = nodeFromRecord(c, a);
    if (nodeIds.has(node.id)) throw new Error(`Duplicate node identity ${node.id}.`);
    nodeIds.add(node.id); nodeByComp.set(id,node);
  }
  const portsByAnchor = new Map<string, RawRecord[]>();
  for (const port of ports.values()) {
    const anchor = anchors.get(strVal(port.anchorId));
    if (!anchor || anchor.componentId !== port.componentId || !components.has(strVal(port.componentId))) throw new Error("Invalid authored port ownership.");
    const target = ports.get(strVal(port.connectsTo));
    if (!target || target.connectsTo !== port.id) throw new Error(`Nonreciprocal or missing authored port ${strVal(port.id)}.`);
    const other = anchors.get(strVal(target.anchorId));
    if (!other || !equalPoint(pointM(anchor.point),pointM(other.point))) throw new Error("Authored linked ports do not coincide.");
    const list = portsByAnchor.get(strVal(port.anchorId)) ?? [];
    list.push(port); portsByAnchor.set(strVal(port.anchorId),list);
  }
  function endpoint(id: unknown, compId: string): PipingNodeSpec {
    const anchor = anchors.get(strVal(id)), candidates = portsByAnchor.get(strVal(id)) ?? [];
    if (!anchor || anchor.componentId !== compId || candidates.length !== 1) throw new Error("Invalid authored segment endpoint incidence.");
    const partner = ports.get(strVal(candidates[0].connectsTo))!;
    const node = nodeByComp.get(strVal(partner.componentId));
    if (!node || !equalPoint(node.positionM, pointM(anchor.point))) throw new Error("Authored segment endpoint does not connect to a node.");
    return node;
  }
  const represented = new Set<string>();
  for (const [id,s] of indexed(doc.segments,"segment")) {
    if (s.type !== "PIPE_AXIS") throw new Error(`Unsupported authored segment record ${id}.`);
    const compId = strVal(s.componentId), comp = components.get(compId), a = rec(comp?.rawAttributes);
    if (!comp || represented.has(compId)) throw new Error("Invalid or duplicate authored pipe component.");
    represented.add(compId);
    const segId = requiredText(a["CFDEI-SEGMENT-ID"],"segment identity");
    if (segIds.has(segId)) throw new Error("Duplicate authored segment identity.");
    segIds.add(segId);
    const start = endpoint(s.startAnchorId,compId), end = endpoint(s.endAnchorId,compId);
    if (start.id === end.id) throw new Error("Self-connected authored segment.");
    const lengthMm = Math.hypot(...start.positionM.map((v,i)=>(v-end.positionM[i])*1000));
    if (Math.abs(number(s.length,"span length")-lengthMm)>1e-6) throw new Error("Authored span length disagrees with geometry.");
    segments.push({
      id: segId, label: typeof comp.name === "string" ? comp.name : "",
      startNodeId: start.id, endNodeId: end.id,
      npsLabel: requiredText(a["CFDEI-NPS-LABEL"],"NPS label"), schedule: requiredText(a.SCHEDULE,"schedule"),
      outerDiameterMm: number(a["CONNECTION-OD-MM"],"OD"), wallThicknessMm: number(a["CONNECTION-WALL-MM"],"wall"),
      fluidPhase: enumValue(a["FLUID-PHASE"],phases,"fluid phase"), fluidDensityKgM3: number(a["FLUID-DENSITY-KG-M3"],"density"),
      fluidVelocityMs: number(a["FLUID-VELOCITY-M-S"],"velocity"), speedOfSoundMs: number(a["SPEED-OF-SOUND-M-S"],"sound speed"),
      fluidViscosityPaS: optionalNumber(a["FLUID-VISCOSITY-PA-S"],"viscosity"), operatingPressurePa: number(a["OPERATING-PRESSURE-PA"],"operating pressure"),
      supportClass: enumValue(a["SUPPORT-CLASS"],supportClasses,"support class"),
      ...(a["CFDEI-COMPONENT-CLASS"]===undefined?{}:{componentClass:enumValue<NonNullable<PipingSegmentSpec["componentClass"]>>(a["CFDEI-COMPONENT-CLASS"],new Set(["PIPE","FLANGE","VALVE","REDUCER","OLET","TEE","ELBOW","RIGID"]),"component graphic class")}),
      ...(a["CFDEI-COMPONENT-GRAPHIC"]===undefined?{}:{componentGraphic:checkedGraphic(a["CFDEI-COMPONENT-GRAPHIC"])}),
      ...(a["CFDEI-STRUCTURAL-SOURCE"]===undefined?{}:{structuralSource:checkedStructuralSource(a["CFDEI-STRUCTURAL-SOURCE"])}),
      ...(a["CFDEI-RIGID-OFFSET"]===undefined?{}:{sourceRigidOffset:(()=>{const o=rec(a["CFDEI-RIGID-OFFSET"]);const d={hostComponentId:requiredText(o.hostComponentId,"offset host component"),hostSegmentId:requiredText(o.hostSegmentId,"offset host span"),stationMm:number(o.stationMm,"offset station"),rootAnchorId:requiredText(o.rootAnchorId,"offset root"),offsetMm:number(o.offsetMm,"offset length")};if(Math.abs(d.offsetMm-lengthMm)>1e-6)throw Error("Rigid offset geometry mismatch.");return d;})()}),

      ...(a["FIT-INPUT-BASIS"] === undefined ? {} : { fitInputBasis: enumValue<"provisional" | "reviewed">(a["FIT-INPUT-BASIS"], new Set<"provisional" | "reviewed">(["provisional", "reviewed"]), "FIT input basis") }),
    });
  }
  if (represented.size + nodeByComp.size !== components.size) throw new Error("Unrepresented authored components.");
  const supports = indexed(doc.supports,"support");
  for (const support of supports.values()) {
    const n = nodeByComp.get(strVal(support.componentId));
    if(!n)throw new Error("Authored support/physical node mismatch.");
    if(support.sourceRecordId!==undefined){
      const row=n.sourceSupports?.find(r=>r.sourceId===support.sourceRecordId);
      if(!row||support.supportKind!==row.sourceKind||support.sourceHostSegmentId!==row.sourceHostSegmentId||support.sourceStationMm!==row.sourceStationMm||support.sourceStoredUp!==row.sourceStoredUp||JSON.stringify(support.restraint)!==JSON.stringify(row.sourceRestraint))throw Error("Authored source restraint projection mismatch.");
    }else if(!["anchor","guide"].includes(n.kind)||support.supportKind!==n.kind.toUpperCase())throw Error("Authored support/physical node mismatch.");
  }
  const loss = doc.lossContract.find(r=>r.code==="SCREENING_PROJECTION") ?? {};
  const count = (value: unknown) => Math.max(0, Math.floor(numOrNull(value) ?? 0));
  const prior = rec(loss.sourceProjection);
  const sourceProjection = typeof prior.schemaVersion === "string" && typeof prior.profile === "string" ? {schemaVersion:prior.schemaVersion,profile:prior.profile,componentCount:count(prior.componentCount),anchorCount:count(prior.anchorCount),portCount:count(prior.portCount),segmentCount:count(prior.segmentCount),supportCount:count(prior.supportCount)} : undefined;
  const nodes = [...nodeByComp.values()];
  if (!nodes.length) throw new Error("Authored UXML contains no nodes.");
  const meta = {
    sourceProjection, schemaVersion: doc.schemaVersion, profile: doc.profile, modelId: strVal(doc.header.modelId) || fileName, purpose: strVal(doc.header.purpose), axes: doc.axes,
    exportLocks: [...new Set([...doc.exportLocks, ...(Array.isArray(loss.sourceExportLocks) ? loss.sourceExportLocks.filter((x): x is string => typeof x === "string") : [])])],
    diagnostics, componentCount: doc.components.length, anchorCount: doc.anchors.length, portCount: doc.ports.length, segmentCount: doc.segments.length, supportCount: doc.supports.length,
    visualElbowCount: count(loss.visualElbowCount), unresolvedSupportCount: count(loss.unresolvedSupportCount),
  };
  return { dialect: "uxml-topology-v1", network: { id: requiredText(doc.header.networkId,"network identity"), name: meta.modelId, description: typeof doc.header.notes === "string" ? doc.header.notes : undefined, nodes, segments, uxmlMeta: meta }, meta };
}
