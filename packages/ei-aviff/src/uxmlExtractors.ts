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
      pts.push({
        label: strVal(elb.attrs.id || `ELB_${pts.length + 1}`),
        pos: uxmlPointToThreeM(
          { x: numOrNull(cor.attrs.x) ?? 0, y: numOrNull(cor.attrs.y) ?? 0, z: numOrNull(cor.attrs.z) ?? 0 },
          scaleToM,
          "+Z"
        ),
        kind: "elbow",
      });
    }
    if (pts.length === 1) {
      pts.unshift({ label: `${lineId}_IN`, pos: [pts[0].pos[0] - 2, pts[0].pos[1], pts[0].pos[2]], kind: "anchor" });
    }
    if (pts.length === 0) {
      pts.push({ label: `${lineId}_A`, pos: [0, 0, 0], kind: "anchor" }, { label: `${lineId}_B`, pos: [4, 0, 0], kind: "free" });
    }

    const lineNodes = pts.map((p, idx) => {
      const n: PipingNodeSpec = { id: `n_${nodes.length + 1}`, label: p.label, positionM: p.pos, kind: idx === 0 ? "anchor" : p.kind };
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
      });
    }
  }

  const name = strVal(root.attrs.project || fileName.replace(/\.(uxml|xml)$/i, "") || "PipingSystem XML");
  return {
    dialect: "piping-system-xml",
    network: { id: `uxml_${Date.now().toString(36)}`, name, description: `Imported PipingSystem XML (${nodes.length} nodes)`, nodes, segments },
    meta: {
      schemaVersion: "PipingSystem-xml/1",
      profile: "XML-ELBOW-TOPOLOGY",
      modelId: name,
      purpose: "Legacy CFDEI OpenFOAM PipingSystem XML topology",
      axes: { version: "xml-axes/1", storedUp: "+Z", storedUnit: scaleToM === 1 ? "m" : "mm" },
      exportLocks: [],
      diagnostics: [],
      componentCount: segments.length,
      anchorCount: nodes.length,
      portCount: 0,
      segmentCount: segments.length,
      supportCount: 0,
      visualElbowCount: 0,
      unresolvedSupportCount: 0,
    },
  };
}
