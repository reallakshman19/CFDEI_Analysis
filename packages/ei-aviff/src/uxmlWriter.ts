import type { PipingNetworkSpec, Vec3 } from "@g3d/core-contracts";
import { computePipeSection } from "./pipeSchedules";
import { AUTHORED_UXML_SCHEMA, UXML_PROFILE, UXML_SCHEMA } from "./uxmlModel";


const escapeAttr = (raw: string): string => raw.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const itemTag = (obj: unknown): string => `    <Item data="${escapeAttr(JSON.stringify(obj))}"/>`;
const singleTag = (tag: string, obj: unknown): string => `  <${tag} data="${escapeAttr(JSON.stringify(obj))}"/>`;
const point = (p: Vec3) => ({ x: p[0] * 1000, y: -p[2] * 1000, z: p[1] * 1000 });
const junctionId = (id: string) => `NODE:${id}`;
const nodeAnchorId = (id: string) => `${junctionId(id)}:CP`;
type RecordData = Record<string, unknown>;

/**
 * Canonical screening-network exchange. Every node has a physical point and
 * an explicit junction component; each incident pipe endpoint connects to a
 * unique reciprocal junction port. No coincident-point snapping is needed
 * to restore authored topology. The source CAD geometry not represented by
 * the screening graph is explicitly not claimed as reconstructed.
 */
export function exportPipingNetworkToUxml(spec: PipingNetworkSpec): string {
  const nodeMap = new Map(spec.nodes.map(n => [n.id, n]));
  const segIds = new Set(spec.segments.map(s => s.id));
  if (nodeMap.size !== spec.nodes.length || segIds.size !== spec.segments.length) throw new Error("Duplicate node or segment identity.");
  const header = {
    modelId: spec.name, networkId: spec.id, purpose: "Screening-network topology; not a complete source CAD reconstruction",
    createdBy: "CFDEI-Studio", notes: spec.description,
    axes: { version: "uxml-axes/1", stored: { id: "PSI116_XYZ_MM", up: "+Z", unit: "mm" }, source: { format: "CFDEI-AUTHORED", up: "+Z", map: "X,Y,Z", plantNorth: null } },
  };
  const units = { coordinates: "MM", length: "MM", bore: "MM", weight: "KG", pressure: "kPa", temperature: "C", rotation: "DEGREES" };
  const adapter = { schema: AUTHORED_UXML_SCHEMA, idNamespace: "AUTHORED", projection: "EI_SCREENING_NETWORK" };
  const components: RecordData[] = [], anchors: RecordData[] = [], ports: RecordData[] = [], segments: RecordData[] = [], supports: RecordData[] = [];
  const incidence = new Map<string, string[]>();
  for (const node of spec.nodes) incidence.set(node.id, []);

  for (const seg of spec.segments) {
    const a = nodeMap.get(seg.startNodeId), b = nodeMap.get(seg.endNodeId);
    if (!a || !b || a.id === b.id) throw new Error(`Invalid segment endpoints: ${seg.id}`);
    const pA = point(a.positionM), pB = point(b.positionM);
    const length = Math.hypot(pB.x - pA.x, pB.y - pA.y, pB.z - pA.z);
    const section = computePipeSection(seg.outerDiameterMm, seg.wallThicknessMm);
    const bore = section.idMm;
    const compId = `PIPE:${seg.id}`;
    const a1 = `${compId}:EP1`, a2 = `${compId}:EP2`;
    const p1 = `${compId}:P1`, p2 = `${compId}:P2`;
    const j1 = `${junctionId(a.id)}:PORT:${p1}`, j2 = `${junctionId(b.id)}:PORT:${p2}`;
    const recordId = `${compId}:SEG`;
    const attrs = {
      "CFDEI-AUTHORED": true, "CFDEI-SEGMENT-ID": seg.id, "CFDEI-NPS-LABEL": seg.npsLabel,
      SIZE: seg.npsLabel, SCHEDULE: seg.schedule, "PRESSURE-1": seg.operatingPressurePa / 1000,
      "OPERATING-PRESSURE-PA": seg.operatingPressurePa, "FLUID-PHASE": seg.fluidPhase,
      "FLUID-DENSITY-KG-M3": seg.fluidDensityKgM3, "FLUID-VELOCITY-M-S": seg.fluidVelocityMs,
      "SPEED-OF-SOUND-M-S": seg.speedOfSoundMs, "FLUID-VISCOSITY-PA-S": seg.fluidViscosityPaS,
      "SUPPORT-CLASS": seg.supportClass, "FIT-INPUT-BASIS": seg.fitInputBasis, "CFDEI-COMPONENT-CLASS":seg.componentClass,"CFDEI-COMPONENT-GRAPHIC":seg.componentGraphic,"CFDEI-RIGID-OFFSET":seg.sourceRigidOffset,"CFDEI-STRUCTURAL-SOURCE":seg.structuralSource, "CONNECTION-OD-MM": seg.outerDiameterMm, "CONNECTION-WALL-MM": seg.wallThicknessMm,
    };
    components.push({ id: compId, type: "PIPE", normalizedType: "PIPE", name: seg.label, pipelineRef: spec.name, lineKey: spec.name, bore, boreUnit: "MM", sizeRaw: seg.npsLabel, rawAttributes: attrs, normalized: { type: "PIPE", nps: seg.npsLabel, schedule: seg.schedule }, derived: { sourceAnchorRolesExplicit: true, engineeringGeometry: { odMm: seg.outerDiameterMm, wallThicknessMm: seg.wallThicknessMm } }, anchorIds: [a1, a2], portIds: [p1, p2], segmentIds: [recordId], confidence: "AUTHORED_SCREENING_PROJECTION", diagnostics: [] });
    anchors.push({ id: a1, componentId: compId, role: "EP1", point: pA }, { id: a2, componentId: compId, role: "EP2", point: pB });
    ports.push({ id: p1, componentId: compId, anchorId: a1, role: "PIPE_END_1", bore, connectsTo: j1, maxDegree: 1 }, { id: p2, componentId: compId, anchorId: a2, role: "PIPE_END_2", bore, connectsTo: j2, maxDegree: 1 });
    ports.push({ id: j1, componentId: junctionId(a.id), anchorId: nodeAnchorId(a.id), role: "JUNCTION", bore, connectsTo: p1, maxDegree: 1 }, { id: j2, componentId: junctionId(b.id), anchorId: nodeAnchorId(b.id), role: "JUNCTION", bore, connectsTo: p2, maxDegree: 1 });
    incidence.get(a.id)!.push(j1);
    incidence.get(b.id)!.push(j2);
    segments.push({ id: recordId, componentId: compId, type: "PIPE_AXIS", startAnchorId: a1, endAnchorId: a2, bore, length, lengthUnit: "MM", diagnostics: [] });
  }

  for (const n of spec.nodes) {
    const id = junctionId(n.id), cp = nodeAnchorId(n.id), incident = incidence.get(n.id)!;
    const isSupport = !!n.sourceSupports?.length || n.kind === "anchor" || n.kind === "guide";
    const supportId = isSupport ? `${id}:SUPPORT` : "";
    const attrs = {
      "CFDEI-AUTHORED": true, "CFDEI-NODE-ID": n.id, "NODE-KIND": n.kind, "NODE-LABEL": n.label,
      "POSITION-M": n.positionM, "NODE-SUPPORT-CLASS": n.supportClass, "WELD-TYPE": n.weldType,
      "BRANCH-OD-MM": n.branchOdMm, "SOURCE-SUPPORTS": n.sourceSupports,"CFDEI-GRAPHIC-SUPPORTS":n.supports,"CFDEI-COMPONENT-GRAPHIC":n.componentGraphic, "ACOUSTIC-SOURCE": n.acousticSource, "DEAD-LEG": n.deadLeg,
      SBC: n.sbc, THERMOWELL: n.thermowell,
    };
    components.push({
      id, type: isSupport ? "SUPPORT" : n.kind === "tee" ? "TEE" : "JUNCTION", normalizedType: isSupport ? "SUPPORT" : n.kind === "tee" ? "TEE" : "JUNCTION",
      name: n.label, pipelineRef: spec.name, lineKey: spec.name, rawAttributes: attrs,
      normalized: { type: isSupport ? "SUPPORT" : "JUNCTION", nodeKind: n.kind },
      derived: { sourceAnchorRolesExplicit: true }, anchorIds: [cp], portIds: incident, segmentIds: [], supportId, confidence: "AUTHORED_SCREENING_PROJECTION", diagnostics: [],
    });
    anchors.push({ id: cp, componentId: id, role: "CP", point: point(n.positionM) });
    if(n.sourceSupports?.length){
      for(const [i,r] of n.sourceSupports.entries()){
        const hostId=n.supports?.find(q=>q.id===r.sourceId)?.hostSegmentId;
        const host=spec.segments.find(s=>s.id===hostId&&(s.startNodeId===n.id||s.endNodeId===n.id));
        const other=host&&nodeMap.get(host.startNodeId===n.id?host.endNodeId:host.startNodeId);
        const stationMm=host&&other&&host.endNodeId===n.id?Math.hypot(...n.positionM.map((v,k)=>(v-other.positionM[k])*1000)):0;
        supports.push({id:i===0?supportId:`${supportId}:${i+1}`,componentId:id,supportAnchorId:cp,supportKind:r.sourceKind,sourceRecordId:r.sourceId,sourceHostSegmentId:r.sourceHostSegmentId,sourceStationMm:r.sourceStationMm,sourceStoredUp:r.sourceStoredUp,hostCandidates:host?[{componentId:`PIPE:${host.id}`,segmentId:`PIPE:${host.id}:SEG`,stationMm,distanceMm:0,confidence:"EXPLICIT_ENGINEERING"}]:[],restraint:r.sourceRestraint,diagnostics:[]});
      }
    }else if (isSupport) {
      const host = spec.segments.find(s => s.startNodeId === n.id || s.endNodeId === n.id);
      const other = host && nodeMap.get(host.startNodeId === n.id ? host.endNodeId : host.startNodeId);
      const stationMm = host && other && host.endNodeId === n.id ? Math.hypot(...n.positionM.map((v,i) => (v - other.positionM[i]) * 1000)) : 0;
      supports.push({ id: supportId, componentId: id, supportAnchorId: cp, supportKind: n.kind.toUpperCase(), hostCandidates: host ? [{ componentId: `PIPE:${host.id}`, segmentId: `PIPE:${host.id}:SEG`, stationMm, distanceMm: 0, confidence: "EXPLICIT_ENGINEERING" }] : [], restraint: { kind: n.kind.toUpperCase(), frame: n.kind === "guide" ? "PIPE" : "GLOBAL", direction: n.kind === "guide" ? "LATERAL" : null }, diagnostics: [] });
    }
  }

  const sourceMeta = spec.uxmlMeta;
  const sourceProjection = sourceMeta?.sourceProjection ?? (sourceMeta && !sourceMeta.purpose.startsWith("Screening-network topology") ? {schemaVersion:sourceMeta.schemaVersion,profile:sourceMeta.profile,componentCount:sourceMeta.componentCount,anchorCount:sourceMeta.anchorCount,portCount:sourceMeta.portCount,segmentCount:sourceMeta.segmentCount,supportCount:sourceMeta.supportCount} : undefined);
  const lossContract = [{ code: "SCREENING_PROJECTION", status: "NOT_CAD_RECONSTRUCTION", sourceProjection, sourceSchema: sourceProjection?.schemaVersion, sourceProfile: sourceProjection?.profile, visualElbowCount: sourceMeta?.visualElbowCount ?? 0, unresolvedSupportCount: sourceMeta?.unresolvedSupportCount ?? 0, sourceExportLocks: sourceMeta?.exportLocks ?? [] }];
  const sections: [string, unknown[]][] = [
    ["Sources", []], ["Mappings", []], ["Pipelines", [{ id: `LINE:${spec.id}`, pipelineRef: spec.name, name: spec.name }]],
    ["Components", components], ["Anchors", anchors], ["Ports", ports], ["Segments", segments], ["Supports", supports],
    ["TopologyHints", []], ["RayEvidence", []], ["LossContract", lossContract], ["Diagnostics", sourceMeta?.diagnostics ?? []],
  ];
  return [
    `<UXML schemaVersion="${UXML_SCHEMA}" profile="${UXML_PROFILE}">`,
    singleTag("Header", header), singleTag("Units", units), singleTag("Adapter", adapter),
    ...sections.map(([tag, values]) => `  <${tag}>\n${values.map(itemTag).join("\n")}\n  </${tag}>`), "</UXML>", "",
  ].join("\n");
}
