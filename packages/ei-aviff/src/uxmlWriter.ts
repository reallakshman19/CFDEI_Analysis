import { ASME_MATERIALS_DB, type PipingNetworkSpec } from "@g3d/core-contracts";
import { authoredRestraint } from "./uxmlAuthoredRestraints";
import { computePipeSection } from "./pipeSchedules";
import { parseXmlElementTree, decodeRawUxml, threeMToUxmlMm, UXML_PROFILE, UXML_SCHEMA } from "./uxmlModel";

function escapeAttr(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function itemTag(obj: unknown): string {
  return `    <Item data="${escapeAttr(JSON.stringify(obj))}"/>`;
}

function singleTag(tag: string, obj: unknown): string {
  return `  <${tag} data="${escapeAttr(JSON.stringify(obj))}"/>`;
}

/**
 * Exports any `PipingNetworkSpec` into a valid canonical `<UXML schemaVersion="uxml-topology-v1"
 * profile="UXML-TOPOLOGY-FULL">` document compatible with the legacy CFDEI workbench.
 */
export function exportPipingNetworkToUxml(spec: PipingNetworkSpec): string {
  if (spec.structuralSource) return exportSourceTopology(spec);
  const nodeMap = new Map(spec.nodes.map((n) => [n.id, n]));
  const incidentSegs = new Map<string, string[]>();
  for (const n of spec.nodes) incidentSegs.set(n.id, []);
  for (const s of spec.segments) {
    incidentSegs.get(s.startNodeId)?.push(s.id);
    incidentSegs.get(s.endNodeId)?.push(s.id);
  }

  const header = {
    modelId: spec.name,
    purpose: "Exported EI AVIFF piping topology; round-trippable UXML-TOPOLOGY-FULL",
    createdBy: "CFDEI-Studio",
    notes: spec.description ?? "",
    ...(spec.lineClass ? { cfdeiLineClass: spec.lineClass } : {}),
    axes: {
      version: "uxml-axes/1",
      stored: { id: "PSI116_XYZ_MM", up: "+Z", unit: "mm" },
      source: { format: "CFDEI-AUTHORED", up: "+Z", map: "X,Y,Z", plantNorth: null },
    },
  };
  const units = {
    coordinates: "MM",
    length: "MM",
    bore: "MM",
    weight: "KG",
    pressure: "kPa",
    temperature: "C",
    rotation: "DEGREES",
  };
  const adapter = {
    schema: "CFDEI-piping-authoring/1",
    idNamespace: "AUTHORED",
  };

  const grade = spec.lineClass?.grade;
  const material = ASME_MATERIALS_DB.find(row => row.id === grade);
  const components: Record<string, unknown>[] = [];
  const anchors: Record<string, unknown>[] = [];
  const ports: Record<string, unknown>[] = [];
  const segments: Record<string, unknown>[] = [];
  const supports: Record<string, unknown>[] = [];

  // Map port connections by shared network node so adjacent segments declare reciprocal links
  const portQueueByNode = new Map<string, Array<{ portId: string; compId: string }>>();

  for (const seg of spec.segments) {
    const a = nodeMap.get(seg.startNodeId);
    const b = nodeMap.get(seg.endNodeId);
    if (!a || !b) continue;
    const pA = threeMToUxmlMm(a.positionM);
    const pB = threeMToUxmlMm(b.positionM);
    const lengthMm = Number(Math.hypot(pB.x - pA.x, pB.y - pA.y, pB.z - pA.z).toFixed(3));
    const sec = computePipeSection(seg.outerDiameterMm, seg.wallThicknessMm);
    const nomBore = Math.round(sec.idMm);

    const a1Id = `${seg.id}:EP1`;
    const a2Id = `${seg.id}:EP2`;
    const p1Id = `${seg.id}:PIPE_END_1`;
    const p2Id = `${seg.id}:PIPE_END_2`;
    const segRecId = `${seg.id}:SEG`;

    const rawAttrs: Record<string, unknown> = {
      "CFDEI-AUTHORED": true,
      SIZE: String(nomBore),
      SCHEDULE: seg.schedule,
      "PRESSURE-1": seg.operatingPressurePa / 1000,
      ...(grade ? { "CFDEI-MATERIAL-ID": grade, "MATERIAL-NAME": material?.specName ?? grade } : {}),
      ...(material ? { "MATERIAL-DENSITY-KG-M3": material.densityKgM3 } : {}),
      "FLUID-PHASE": seg.fluidPhase,
      "FLUID-DENSITY-KG-M3": seg.fluidDensityKgM3,
      "FLUID-VELOCITY-M-S": seg.fluidVelocityMs,
      "SPEED-OF-SOUND-M-S": seg.speedOfSoundMs,
      "SUPPORT-CLASS": seg.supportClass,
      "CONNECTION-OD-MM": seg.outerDiameterMm,
      "CONNECTION-WALL-MM": seg.wallThicknessMm,
    };
    if (seg.fluidViscosityPaS !== undefined) rawAttrs["FLUID-VISCOSITY-PA-S"] = seg.fluidViscosityPaS;
    if (seg.componentClass && seg.componentClass !== "PIPE") rawAttrs["COMPONENT-CLASS"] = seg.componentClass;
    if (seg.componentGraphic) rawAttrs["COMPONENT-GRAPHIC-JSON"] = JSON.stringify(seg.componentGraphic);

    const outCompType = seg.componentClass && seg.componentClass !== "PIPE" ? seg.componentClass : "PIPE";
    components.push({
      id: seg.id,
      type: outCompType,
      normalizedType: outCompType,
      name: seg.label,
      pipelineRef: spec.name,
      lineKey: spec.name,
      bore: nomBore,
      branchBore: null,
      boreUnit: "MM",
      sizeRaw: seg.npsLabel,
      rawAttributes: rawAttrs,
      normalized: { type: "PIPE", nps: seg.npsLabel.replace(/"/g, ""), schedule: seg.schedule },
      derived: {
        bore: nomBore,
        sourceAnchorRolesExplicit: true,
        engineeringGeometry: { odMm: seg.outerDiameterMm, wallThicknessMm: seg.wallThicknessMm },
      },
      anchorIds: [a1Id, a2Id],
      portIds: [p1Id, p2Id],
      segmentIds: [segRecId],
      supportId: "",
      confidence: "EXACT_SOURCE",
      diagnostics: [],
    });

    anchors.push(
      { id: a1Id, componentId: seg.id, role: "EP1", point: pA, confidence: "EXACT_SOURCE", derivationMethod: "CFDEI-AUTHORED", diagnostics: [] },
      { id: a2Id, componentId: seg.id, role: "EP2", point: pB, confidence: "EXACT_SOURCE", derivationMethod: "CFDEI-AUTHORED", diagnostics: [] }
    );

    ports.push(
      { id: p1Id, componentId: seg.id, anchorId: a1Id, role: "PIPE_END_1", bore: nomBore, connectsTo: "ENDPOINT", maxDegree: 1, diagnostics: [] },
      { id: p2Id, componentId: seg.id, anchorId: a2Id, role: "PIPE_END_2", bore: nomBore, connectsTo: "ENDPOINT", maxDegree: 1, diagnostics: [] }
    );

    segments.push({
      id: segRecId,
      componentId: seg.id,
      type: "PIPE_AXIS",
      startAnchorId: a1Id,
      endAnchorId: a2Id,
      supportAnchorId: "",
      bore: nomBore,
      length: lengthMm,
      lengthUnit: "MM",
      diagnostics: [],
    });

    const q1 = portQueueByNode.get(a.id) ?? [];
    q1.push({ portId: p1Id, compId: seg.id });
    portQueueByNode.set(a.id, q1);
    const q2 = portQueueByNode.get(b.id) ?? [];
    q2.push({ portId: p2Id, compId: seg.id });
    portQueueByNode.set(b.id, q2);
  }

  const portById = new Map(ports.map((p) => [p.id as string, p]));
  for (const [, list] of portQueueByNode) {
    if (list.length >= 2) {
      for (let i = 0; i + 1 < list.length; i += 2) {
        const pA = portById.get(list[i].portId);
        const pB = portById.get(list[i + 1].portId);
        if (pA && pB) {
          pA.connectsTo = pB.id;
          pB.connectsTo = pA.id;
        }
      }
    }
  }

  // Export support nodes (ANCHOR / GUIDE / REST / LINE_STOP / SPRING) + EI discontinuity & component metadata cleanly
  for (const node of spec.nodes) {
    const hasEiAttachments = Boolean(node.acousticSource || node.deadLeg || node.sbc || node.thermowell || node.supports?.length || node.componentGraphic);
    const isSupport = node.kind === "anchor" || node.kind === "guide";
    if (!isSupport && !hasEiAttachments) continue;

    const hostSegId =
      node.supports?.find(law=>law.hostSegmentId)?.hostSegmentId ??
      node.acousticSource?.hostSegmentId ??
      node.deadLeg?.hostSegmentId ??
      node.sbc?.hostSegmentId ??
      node.thermowell?.hostSegmentId ??
      incidentSegs.get(node.id)?.[0];
    const hostSeg = spec.segments.find((s) => s.id === hostSegId);
    if (!hostSeg) continue;
    const startNode = nodeMap.get(hostSeg.startNodeId);
    const endNode = nodeMap.get(hostSeg.endNodeId);
    if (!startNode || !endNode) continue;

    const stationMm =
      node.id === hostSeg.startNodeId
        ? 0
        : Math.hypot(
              node.positionM[0] - startNode.positionM[0],
              node.positionM[1] - startNode.positionM[1],
              node.positionM[2] - startNode.positionM[2]
            ) * 1000;

    const compId = `SUP_${node.id}`;
    const supId = `${compId}:SUPPORT`;
    const anchorId = `${compId}:SUPPORT_POINT`;
    const rawAttrs: Record<string, unknown> = {
      "CFDEI-AUTHORED": true,
      "NODE-LABEL": node.label,
    };
    if (node.acousticSource) rawAttrs["ACOUSTIC-SOURCE-JSON"] = JSON.stringify(node.acousticSource);
    if (node.deadLeg) rawAttrs["DEAD-LEG-JSON"] = JSON.stringify(node.deadLeg);
    if (node.sbc) rawAttrs["SBC-JSON"] = JSON.stringify(node.sbc);
    if (node.thermowell) rawAttrs["THERMOWELL-JSON"] = JSON.stringify(node.thermowell);
    if (node.supports?.length) rawAttrs["SUPPORTS-JSON"] = JSON.stringify(node.supports);
    if (node.componentGraphic) rawAttrs["COMPONENT-GRAPHIC-JSON"] = JSON.stringify(node.componentGraphic);

    const { restraint, review } = authoredRestraint(node, hostSeg.id);
    const supportKind = restraint.kind;
    components.push({
      id: compId,
      type: "SUPPORT",
      normalizedType: "SUPPORT",
      name: node.label,
      pipelineRef: spec.name,
      lineKey: spec.name,
      bore: Math.round(hostSeg.outerDiameterMm),
      rawAttributes: rawAttrs,
      normalized: { type: "SUPPORT", supportKind },
      derived: { sourceAnchorRolesExplicit: true },
      anchorIds: [anchorId],
      portIds: [`${compId}:SUPPORT_POINT`],
      segmentIds: [`${compId}:SEG`],
      supportId: supId,
      confidence: "EXACT_SOURCE",
      diagnostics: [],
    });

    anchors.push({
      id: anchorId,
      componentId: compId,
      role: "SUPPORT_POINT",
      point: threeMToUxmlMm(node.positionM),
      confidence: "EXACT_SOURCE",
      derivationMethod: "CFDEI-AUTHORED",
      diagnostics: [],
    });

    supports.push({
      id: supId,
      componentId: compId,
      supportAnchorId: anchorId,
      supportKind,
      hostCandidates: [{ componentId: hostSeg.id, segmentId: `${hostSeg.id}:SEG`, stationMm, distanceMm: 0, confidence: "EXPLICIT_ENGINEERING" }],
      restraint,
      diagnostics: review ? [{ severity: "WARNING", code: "AUTHORED_RESTRAINT_REVIEW", message: "One or more restraint laws need recipient review; original laws retained without an inferred restraint." }] : [],
    });
  }

  const lines = [
    `<UXML schemaVersion="${UXML_SCHEMA}" profile="${UXML_PROFILE}">`,
    singleTag("Header", header),
    singleTag("Units", units),
    singleTag("Adapter", adapter),
    "  <Sources/>",
    "  <Mappings/>",
    `  <Pipelines>\n${itemTag({ id: `LINE:${spec.id}`, pipelineRef: spec.name, name: spec.name })}\n  </Pipelines>`,
    `  <Components>\n${components.map(itemTag).join("\n")}\n  </Components>`,
    `  <Anchors>\n${anchors.map(itemTag).join("\n")}\n  </Anchors>`,
    `  <Ports>\n${ports.map(itemTag).join("\n")}\n  </Ports>`,
    `  <Segments>\n${segments.map(itemTag).join("\n")}\n  </Segments>`,
    `  <Supports>\n${supports.map(itemTag).join("\n")}\n  </Supports>`,
    "  <TopologyHints/>",
    "  <RayEvidence/>",
    "  <LossContract/>",
    "  <Diagnostics/>",
    "</UXML>",
  ];
  return `${lines.join("\n")}\n`;
}

/** The display network contains split spans, not the original plant topology.
 * Only replace explicitly edited, identified source support records. */
function exportSourceTopology(net: PipingNetworkSpec): string {
  const source = net.structuralSource!;
  if (!net.sourceXml) {
    // Old .g3d files predate lossless source capture. Keep every available record.
    const section = (tag:string, rows:unknown[]) =>
      "  <"+tag+">\n"+rows.map(itemTag).join("\n")+"\n  </"+tag+">";
    return [
      `<UXML schemaVersion="${UXML_SCHEMA}" profile="${UXML_PROFILE}">`,
      singleTag("Header",{modelId:net.name,axes:source.axes,purpose:"Recovered source records. Original XML unavailable."}),
      singleTag("Units",source.units), singleTag("Adapter",{schema:"CFDEI-recovered"}),
      "  <Sources/>","  <Mappings/>","  <Pipelines/>",
      section("Components",source.components), section("Anchors",source.anchors),
      section("Ports",source.ports), section("Segments",source.segments),
      section("Supports",source.supports), section("TopologyHints",source.topologyHints),
      "  <RayEvidence/>",section("LossContract",source.lossContract),"  <Diagnostics/>","</UXML>",
    ].join("\n");
  }
  const xml=net.sourceXml;
  const raw=decodeRawUxml(parseXmlElementTree(xml));
  if(JSON.stringify(raw.supports)===JSON.stringify(source.supports)) return xml;
  const edits = new Map(source.supports.map(row=>[row.id,row]));
  return xml.replace(/<Supports\s*>([\s\S]*?)<\/Supports>/, section =>
    section.replace(/<Item\s+data\s*=\s*(?:"[^"]*"|'[^']*')\s*(?:\/>|>\s*<\/Item>)/g, tag => {
      const original=JSON.parse(parseXmlElementTree(tag).attrs.data);
      const edited=edits.get(original.id);
      return edited && JSON.stringify(edited)!==JSON.stringify(original) ? itemTag(edited).trim() : tag;
    })
  );
}
