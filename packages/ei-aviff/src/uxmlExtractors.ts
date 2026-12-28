import type {
  AcousticSourceSpec,
  DeadLegSpec,
  FluidPhase,
  PipingNodeKind,
  PipingNodeSpec,
  PipingSegmentSpec,
  PipingSupportClass,
  PipingThermowellSpec,
  SbcAttachmentSpec,
  UxmlDiagnostic,
  UxmlDocumentMeta,
  UxmlParseResult,
  Vec3,
} from "@g3d/core-contracts";
import { lookupPipeSchedule } from "./pipeSchedules";
import {
  checkedJsonParse,
  numOrNull,
  rec,
  strVal,
  uxmlPointToThreeM,
  type PointMm,
  type RawRecord,
  type XmlNode,
} from "./uxmlModel";

export function parsePointMm(raw: unknown): PointMm | null {
  const r = rec(raw);
  const x = numOrNull(r.x), y = numOrNull(r.y), z = numOrNull(r.z);
  return x !== null && y !== null && z !== null ? { x, y, z } : null;
}

export function mapUxmlComponentKind(kindUpper: string): PipingNodeKind {
  if (kindUpper === "ELBOW" || kindUpper === "BEND") return "elbow";
  if (kindUpper === "TEE" || kindUpper === "CROSS" || kindUpper === "OLET") return "tee";
  if (kindUpper.includes("REDUCER")) return "reducer";
  if (kindUpper === "VALVE" || kindUpper === "INSTRUMENT" || kindUpper === "STRAINER") return "valve";
  if (kindUpper === "FLANGE" || kindUpper === "BLIND_FLANGE" || kindUpper === "GASKET") return "flange";
  return "free";
}

export function resolveSectionMm(comp: RawRecord): { odMm: number; wallMm: number; npsLabel: string; schedule: string } {
  const derived = rec(comp.derived);
  const geom = rec(derived.engineeringGeometry);
  const dims = rec(derived.dimensions);
  const attrs = rec(comp.rawAttributes);
  const norm = rec(comp.normalized);

  const boreMm = numOrNull(comp.bore) ?? numOrNull(derived.bore) ?? 150;
  const npsRaw = strVal(norm.nps || attrs.SIZE || comp.sizeRaw || Math.max(1, Math.round(boreMm / 25.4))).replace(/[^0-9.]/g, "");
  const nps = npsRaw || String(Math.max(1, Math.round(boreMm / 25.4)));
  const sch = strVal(norm.schedule || attrs.SCHEDULE || "40") || "40";
  const schedRow = lookupPipeSchedule(nps, sch);

  const odMm =
    numOrNull(geom.odMm) ??
    numOrNull(dims.odMm) ??
    numOrNull(attrs["CONNECTION-OD-MM"]) ??
    schedRow?.odMm ??
    Math.max(26.7, boreMm * 1.1);
  const wallMm =
    numOrNull(geom.wallThicknessMm) ??
    numOrNull(dims.wallThicknessMm) ??
    numOrNull(dims.wallMm) ??
    numOrNull(attrs["CONNECTION-WALL-MM"]) ??
    schedRow?.wallMm ??
    Math.max(2.5, odMm * 0.05);

  return { odMm, wallMm, npsLabel: `${nps}"`, schedule: sch };
}

export function resolveOperatingProps(comp: RawRecord, pressScaleToPa: number, diags: UxmlDiagnostic[], compId: string) {
  const attrs = rec(comp.rawAttributes);
  const dims = rec(rec(comp.derived).dimensions);
  const pRaw = numOrNull(attrs["PRESSURE-1"]);
  const operatingPressurePa = pRaw !== null && pRaw >= 0 ? pRaw * pressScaleToPa : 1e6;
  const rhoRaw = numOrNull(attrs["FLUID-DENSITY-KG-M3"]) ?? numOrNull(dims.fluidDensityKgM3);
  const muRaw = numOrNull(attrs["FLUID-VISCOSITY-PA-S"]);
  const velRaw = numOrNull(attrs["FLUID-VELOCITY-M-S"]);
  const cRaw = numOrNull(attrs["SPEED-OF-SOUND-M-S"]);
  const phaseStr = strVal(attrs["FLUID-PHASE"]).toLowerCase();

  let fluidPhase: FluidPhase = "gas";
  if (phaseStr === "liquid" || phaseStr === "two_phase" || phaseStr === "gas") {
    fluidPhase = phaseStr;
  } else if (rhoRaw !== null && rhoRaw > 250) {
    fluidPhase = "liquid";
  }

  let fluidDensityKgM3 = rhoRaw ?? 0;
  if (fluidDensityKgM3 <= 0) {
    fluidDensityKgM3 = fluidPhase === "liquid" ? 998 : 25;
    diags.push({
      severity: "info",
      code: "DEFAULT_OPERATING_FLUID",
      recordId: compId,
      message: `${compId}: source UXML did not specify positive FLUID-DENSITY-KG-M3; defaulted to ${fluidDensityKgM3} kg/m3 (${fluidPhase}).`,
    });
  }
  const fluidVelocityMs = velRaw !== null && velRaw >= 0 ? velRaw : fluidPhase === "liquid" ? 4.5 : 22;
  const speedOfSoundMs = cRaw !== null && cRaw > 20 ? cRaw : fluidPhase === "liquid" ? 1300 : 420;
  const explicitSupport = strVal(attrs["SUPPORT-CLASS"]).toLowerCase() as PipingSupportClass | "";
  return {
    fluidPhase,
    fluidDensityKgM3,
    fluidVelocityMs,
    speedOfSoundMs,
    fluidViscosityPaS: muRaw !== null && muRaw > 0 ? muRaw : undefined,
    operatingPressurePa,
    explicitSupport: ["stiff", "medium_stiff", "medium", "flexible"].includes(explicitSupport)
      ? (explicitSupport as PipingSupportClass)
      : null,
  };
}

export function hydrateNodeAttachmentsFromAttrs(targetNode: PipingNodeSpec, attrs: RawRecord): void {
  const tryRead = <T>(key: string): T | undefined => {
    const raw = attrs[key];
    if (typeof raw !== "string" || !raw.trim()) return undefined;
    try { return checkedJsonParse(raw) as T; } catch { return undefined; }
  };
  const aiv = tryRead<AcousticSourceSpec>("ACOUSTIC-SOURCE-JSON");
  const dl = tryRead<DeadLegSpec>("DEAD-LEG-JSON");
  const sbc = tryRead<SbcAttachmentSpec>("SBC-JSON");
  const tw = tryRead<PipingThermowellSpec>("THERMOWELL-JSON");
  if (aiv) targetNode.acousticSource = aiv;
  if (dl) targetNode.deadLeg = dl;
  if (sbc) targetNode.sbc = sbc;
  if (tw) targetNode.thermowell = tw;
}

export function parsePipingSystemXml(root: XmlNode, fileName: string): UxmlParseResult {
  const scaleToM = strVal(root.attrs.units || "m").toLowerCase() === "mm" ? 0.001 : 1;
  const nodes: PipingNodeSpec[] = [];
  const segments: PipingSegmentSpec[] = [];
  const diagnostics: UxmlDiagnostic[] = [];

  for (const line of root.children.filter((c) => c.tag === "Line")) {
    const lineId = strVal(line.attrs.id || `LINE-${nodes.length + 1}`);
    const idM = numOrNull(line.attrs.pipe_id_m) ?? 0.3048;
    const wtM = numOrNull(line.attrs.wall_thickness_m) ?? 0.0095;
    const odMm = (idM + 2 * wtM) * 1000;
    const wallMm = wtM * 1000;
    const npsApprox = String(Math.max(1, Math.round(odMm / 25.4)));

    const pts: Array<{ label: string; pos: Vec3; kind: PipingNodeKind }> = [];
    for (const elb of line.children.filter((c) => c.tag === "Elbow")) {
      const cor = elb.children.find((c) => c.tag === "CenterOfRotation");
      if (!cor) continue;
      const x = numOrNull(cor.attrs.x), y = numOrNull(cor.attrs.y), z = numOrNull(cor.attrs.z);
      if (x === null || y === null || z === null) { diagnostics.push({severity:"warning",code:"INVALID_ELBOW_COORDINATE",message:"Elbow lacks finite source coordinates; no point invented.",recordId:lineId}); continue; }
      pts.push({
        label: strVal(elb.attrs.id || `ELB_${pts.length + 1}`),
        pos: uxmlPointToThreeM(
          { x, y, z },
          scaleToM,
          "+Z"
        ),
        kind: "elbow",
      });
    }
    if (pts.length < 2) diagnostics.push({ severity: "warning", code: "INSUFFICIENT_SOURCE_GEOMETRY", recordId: lineId, message: "Source has fewer than two valid elbow points; no pipe span or restraint invented." });
    if (numOrNull(line.attrs.pipe_id_m) === null || numOrNull(line.attrs.wall_thickness_m) === null) diagnostics.push({ severity:"warning",code:"DEFAULT_SECTION_PROPERTIES",recordId:lineId,message:"Missing source pipe section; provisional input requires confirmation."});
    if (pts.length) diagnostics.push({severity:"warning",code:"VISUAL_CORNER_ONLY",recordId:lineId,message:"Elbow centres projected as screening points; tangent and bend arcs not reconstructed."});
    diagnostics.push({severity:"warning",code:"DEFAULT_OPERATING_FLUID",recordId:lineId,message:"PipingSystem XML lacks operating fluid properties; provisional defaults require confirmation."});

    const lineNodes = pts.map((p) => {
      const n: PipingNodeSpec = { id: `n_${nodes.length + 1}`, label: p.label, positionM: p.pos, kind: p.kind };
      nodes.push(n);
      return n;
    });
    for (let i = 1; i < lineNodes.length; i += 1) {
      segments.push({
        id: `seg_${segments.length + 1}`,
        label: `${lineId} S${i}`,
        startNodeId: lineNodes[i - 1].id,
        endNodeId: lineNodes[i].id,
        npsLabel: `${npsApprox}"`,
        schedule: "40",
        outerDiameterMm: Number(odMm.toFixed(2)),
        wallThicknessMm: Number(wallMm.toFixed(2)),
        fluidPhase: "gas",
        fluidDensityKgM3: 25,
        fluidVelocityMs: 22,
        speedOfSoundMs: 420,
        operatingPressurePa: 3e6,
        supportClass: "medium",
        fitInputBasis: "provisional",
      });
    }
  }

  if (!nodes.length) throw new Error("PipingSystem XML contains no usable source geometry.");
  diagnostics.push({severity:"warning",code:"NO_SOURCE_ANCHOR",message:"No physical restraint is specified by the legacy XML."});
  const name = strVal(root.attrs.project || fileName.replace(/\.(uxml|xml)$/i, "") || "PipingSystem XML");
  const meta: UxmlDocumentMeta = {
    schemaVersion: "PipingSystem-xml/1",
    profile: "XML-ELBOW-TOPOLOGY",
    modelId: name,
    purpose: "Legacy CFDEI OpenFOAM PipingSystem XML topology",
    axes: { version: "xml-axes/1", storedUp: "+Z", storedUnit: scaleToM === 1 ? "m" : "mm" },
    exportLocks: [],
    diagnostics,
    componentCount: segments.length,
    anchorCount: nodes.length,
    portCount: 0,
    segmentCount: segments.length,
    supportCount: 0,
    visualElbowCount: nodes.filter(n => n.kind === "elbow").length,
    unresolvedSupportCount: 0,
  };
  return {
    dialect: "piping-system-xml",
    network: { id: `uxml_${Date.now().toString(36)}`, name, description: `Imported PipingSystem XML (${nodes.length} nodes)`, nodes, segments, uxmlMeta: meta },
    meta,
  };
}