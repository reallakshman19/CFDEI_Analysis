import type {
  PipingComponentClass,
  PipingNetworkSpec,
  PipingNodeKind,
  PipingNodeSpec,
  PipingSegmentSpec,
  Vec3,
} from "@g3d/core-contracts";
import { lookupPipeSchedule } from "./pipeSchedules";

const COMPONENT_HEADERS = new Set([
  "PIPE",
  "ELBOW",
  "BEND",
  "TEE",
  "TEE-SET-ON",
  "REDUCER-CONCENTRIC",
  "REDUCER-ECCENTRIC",
  "VALVE",
  "FLANGE",
  "SUPPORT",
  "OLET",
  "INSTRUMENT",
]);

function mapPcfKind(header: string): PipingNodeKind {
  if (header === "ELBOW" || header === "BEND") return "elbow";
  if (header === "TEE" || header === "TEE-SET-ON" || header === "OLET") return "tee";
  if (header.startsWith("REDUCER")) return "reducer";
  if (header === "VALVE" || header === "INSTRUMENT") return "valve";
  if (header === "FLANGE") return "flange";
  if (header === "SUPPORT") return "guide";
  return "free";
}

function parsePointLine(line: string, unitScaleToM: number): { pos: Vec3; boreMm: number } | null {
  const parts = line.trim().split(/\s+/);
  // Format: END-POINT  X  Y  Z  BORE
  if (parts.length < 5) return null;
  const x = Number(parts[1]), y = Number(parts[2]), z = Number(parts[3]), bore = Number(parts[4]);
  if (![x, y, z].every(Number.isFinite)) return null;
  const boreMm = Number.isFinite(bore) ? (bore <= 36 ? bore * 25.4 : bore) : 168.3;
  // Convert PCF East/North/Up (X, Y, Z) to Three.js Y-up (X, Z, -Y)
  return { pos: [x * unitScaleToM, z * unitScaleToM, -y * unitScaleToM], boreMm };
}

/**
 * Parses an ISOGEN .PCF piping isometric file into a connected 3D PipingNetworkSpec.
 * Snaps coincident endpoints within 2 mm into shared graph nodes and resolves ASME schedules.
 */
export function parsePcfToPipingNetwork(pcfText: string, name = "Imported PCF Isometric"): PipingNetworkSpec {
  const lines = pcfText.split(/\r?\n/);
  let unitScaleToM = 0.001; // default mm
  for (const raw of lines.slice(0, 40)) {
    const upper = raw.trim().toUpperCase();
    if (upper.startsWith("UNITS-CO-ORDS") && upper.includes("INCH")) unitScaleToM = 0.0254;
    if (upper.startsWith("UNITS-CO-ORDS") && upper.includes("MM")) unitScaleToM = 0.001;
  }

  const nodes: PipingNodeSpec[] = [];
  const segments: PipingSegmentSpec[] = [];

  const getOrCreateNode = (pos: Vec3, kind: PipingNodeKind, labelHint?: string): PipingNodeSpec => {
    for (const existing of nodes) {
      const d = Math.hypot(
        existing.positionM[0] - pos[0],
        existing.positionM[1] - pos[1],
        existing.positionM[2] - pos[2]
      );
      if (d < 0.002) {
        if (existing.kind === "free" && kind !== "free") existing.kind = kind;
        return existing;
      }
    }
    const id = `n_${nodes.length + 1}`;
    const created: PipingNodeSpec = {
      id,
      label: labelHint ?? `${kind.toUpperCase()}-${nodes.length + 1}`,
      positionM: [...pos] as Vec3,
      kind,
    };
    nodes.push(created);
    return created;
  };

  let curHeader: string | null = null;
  let curEndpoints: Array<{ pos: Vec3; boreMm: number }> = [];
  let curBranchPts: Array<{ pos: Vec3; boreMm: number }> = [];
  let curCenterPt: Vec3 | null = null;
  let curSkey = "";

  const flushComponent = () => {
    if (!curHeader || curEndpoints.length === 0) return;
    const kind = mapPcfKind(curHeader);

    if (curHeader === "SUPPORT" && curEndpoints.length >= 1) {
      const supNode = getOrCreateNode(curEndpoints[0].pos, "guide", `SUP-${nodes.length + 1}`);
      const supFamily = curSkey.includes("ANC") ? "ANCHOR" : curSkey.includes("REST") ? "REST" : curSkey.includes("LIM") ? "LINE_STOP" : "GUIDE";
      supNode.kind = supFamily === "ANCHOR" ? "anchor" : "guide";
      supNode.supports = [...(supNode.supports ?? []), { id: `${supNode.id}_pcf`, family: supFamily }];
      return;
    }

    if (curEndpoints.length >= 2) {
      const a = getOrCreateNode(curEndpoints[0].pos, kind === "valve" ? "valve" : "free");
      const b = getOrCreateNode(curEndpoints[1].pos, kind === "reducer" ? "reducer" : "free");
      const boreMm = curEndpoints[0].boreMm;
      const npsApprox = String(Math.max(1, Math.round(boreMm / 25.4)));
      const sched = lookupPipeSchedule(npsApprox, "40") ?? { odMm: Math.max(26.7, boreMm), wallMm: 7.11 };
      const segCompClass: PipingComponentClass =
        curHeader === "VALVE" || curHeader === "INSTRUMENT" ? "VALVE"
          : curHeader === "FLANGE" ? "FLANGE"
            : curHeader.startsWith("REDUCER") ? "REDUCER"
              : curHeader === "OLET" ? "OLET"
                : "PIPE";

      if (curHeader === "TEE" || curHeader === "TEE-SET-ON" || curHeader === "OLET") {
        const center = curCenterPt ?? [
          0.5 * (a.positionM[0] + b.positionM[0]),
          0.5 * (a.positionM[1] + b.positionM[1]),
          0.5 * (a.positionM[2] + b.positionM[2]),
        ] as Vec3;
        const teeNode = getOrCreateNode(center, "tee", `TEE-${nodes.length + 1}`);
        teeNode.weldType = curHeader === "OLET" ? "weldolet" : "unreinforced_stub";
        if (curBranchPts.length > 0) {
          teeNode.branchOdMm = curBranchPts[0].boreMm;
          const brEnd = getOrCreateNode(curBranchPts[0].pos, "free");
          const brSched = lookupPipeSchedule(String(Math.max(1, Math.round(curBranchPts[0].boreMm / 25.4))), "40")
            ?? { odMm: curBranchPts[0].boreMm, wallMm: 5.54 };
          segments.push({
            id: `seg_${segments.length + 1}`, label: `Branch ${segments.length + 1}`,
            startNodeId: teeNode.id, endNodeId: brEnd.id,
            npsLabel: `${Math.round(curBranchPts[0].boreMm / 25.4)}"`, schedule: "40",
            outerDiameterMm: brSched.odMm, wallThicknessMm: brSched.wallMm,
            fluidPhase: "gas", fluidDensityKgM3: 25, fluidVelocityMs: 18, speedOfSoundMs: 420,
            operatingPressurePa: 3e6, supportClass: "medium",
          });
        }
      }

      if (a.id !== b.id) {
        const endOdMm = curEndpoints[1].boreMm > 0 ? (lookupPipeSchedule(String(Math.max(1, Math.round(curEndpoints[1].boreMm / 25.4))), "40")?.odMm ?? curEndpoints[1].boreMm) : undefined;
        segments.push({
          id: `seg_${segments.length + 1}`,
          label: `${curHeader} ${segments.length + 1}`,
          startNodeId: a.id,
          endNodeId: b.id,
          npsLabel: `${npsApprox}"`,
          schedule: "40",
          outerDiameterMm: sched.odMm,
          wallThicknessMm: sched.wallMm,
          fluidPhase: "gas",
          fluidDensityKgM3: 25,
          fluidVelocityMs: 22,
          speedOfSoundMs: 420,
          operatingPressurePa: 3e6,
          supportClass: "medium",
          componentClass: segCompClass,
          componentGraphic: segCompClass !== "PIPE" ? {
            rawType: `${curHeader} ${curSkey}`.trim(),
            subtype: curSkey || (curHeader === "REDUCER-ECCENTRIC" ? "ECCENTRIC" : undefined),
            isEccentric: curHeader === "REDUCER-ECCENTRIC",
            smallOdMm: segCompClass === "REDUCER" ? endOdMm : undefined,
          } : undefined,
        });
      }
    }
  };

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const firstToken = trimmed.split(/\s+/)[0].toUpperCase();
    if (!raw.startsWith(" ") && !raw.startsWith("\t") && COMPONENT_HEADERS.has(firstToken)) {
      flushComponent();
      curHeader = firstToken;
      curEndpoints = [];
      curBranchPts = [];
      curCenterPt = null;
      curSkey = "";
      continue;
    }
    if (!curHeader) continue;

    if (firstToken === "END-POINT" || firstToken === "CO-ORDS") {
      const pt = parsePointLine(trimmed, unitScaleToM);
      if (pt) curEndpoints.push(pt);
    } else if (firstToken === "BRANCH1-POINT" || firstToken === "BRANCH2-POINT") {
      const pt = parsePointLine(trimmed, unitScaleToM);
      if (pt) curBranchPts.push(pt);
    } else if (firstToken === "CENTRE-POINT") {
      const pt = parsePointLine(trimmed, unitScaleToM);
      if (pt) curCenterPt = pt.pos;
    } else if (firstToken === "SKEY" || firstToken === "SUPPORT-TYPE") {
      curSkey = trimmed.slice(firstToken.length).trim().toUpperCase();
    }
  }
  flushComponent();

  if (nodes.length === 0 || segments.length === 0) {
    throw new Error("PCF file contained no recognizable piping segments or endpoints.");
  }

  // Anchor first node if none marked
  if (!nodes.some((n) => n.kind === "anchor")) nodes[0].kind = "anchor";

  return {
    id: `pcf_${Date.now().toString(36)}`,
    name,
    description: `Parsed from ISOGEN PCF (${nodes.length} nodes, ${segments.length} segments)`,
    nodes,
    segments,
  };
}
