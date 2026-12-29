import {inspectCaesarNeutralCii} from "@g3d/core-contracts";
import type {
  NonlinearPipeStressSpec,
  NonlinearPipeSupportSpec,
  PipeFittingKind,
  PipeStressElementSpec,
  Vec3,
} from "@g3d/core-contracts";

function parseNums(line: string): number[] {
  return line
    .trim()
    .split(/\s+/)
    .map((t) => Number(t))
    .filter((n) => Number.isFinite(n));
}

export interface ParsedCaesarCiiMetadata {
  rigidElementCount: number;
  reducerCount: number;
  nozzleNodes: Array<{ nodeIndex: number; tag: string; npsHint: string }>;
  thermalScaleCases: number[];
}

/**
 * Enhanced CAESAR II Neutral File (.cii) parser supporting #$ ELEMENTS, #$ RESTRAINT,
 * #$ ALLOWBLS, #$ NOZZLES, REDUCER tapered transitions, RIGID valve/flange masses,
 * TEE/OLET fittings, and multi-temperature T1/T2/T3 envelopes (SI or US Customary).
 */
export function parseCaesarCiiText(
  ciiText: string,
  name = "Imported CAESAR II Model"
): NonlinearPipeStressSpec & { ciiMeta?: ParsedCaesarCiiMetadata } {
  if(inspectCaesarNeutralCii(ciiText,name))throw Error("Neutral CII source review required: inspect original records, then use reviewed UXML/CII source handoff. No inferred structural result.");
  const lines = ciiText.split(/\r?\n/);
  const upperAll = ciiText.toUpperCase();
  const isImperial = upperAll.includes("UNITS=ENGLISH") || upperAll.includes("ENGLISH.FIL");
  const lenScaleM = isImperial ? 0.0254 : 0.001;
  const diamScaleMm = isImperial ? 25.4 : 1.0;
  const pressScalePa = isImperial ? 6894.757 : 1e5;

  type RawElem = {
    fromId: number;
    toId: number;
    dx: number;
    dy: number;
    dz: number;
    odMm: number;
    wallMm: number;
    tempC: number;
    pressPa: number;
    fitting: PipeFittingKind;
    bendRadiusM?: number;
    extraMassKgM: number;
    isReducer: boolean;
    isRigid: boolean;
  };
  type RawRest = { nodeId: number; typeStr: string; gapM: number; mu: number };
  type RawNozzle = { nodeId: number; tag: string };

  const rawElems: RawElem[] = [];
  const rawRests: RawRest[] = [];
  const rawNozzles: RawNozzle[] = [];
  let allowableScPa = 138e6;
  let allowableShPa = 138e6;
  const extraTempScales: number[] = [];
  let section = "";

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith("!") || trimmed.startsWith(";")) continue;
    if (trimmed.startsWith("#$")) {
      section = trimmed.toUpperCase();
      continue;
    }

    if (section.includes("ELEMENTS")) {
      const upperLine = trimmed.toUpperCase();
      const nums = parseNums(trimmed);
      if (nums.length >= 7 && Number.isInteger(nums[0]) && Number.isInteger(nums[1]) && nums[0] !== nums[1]) {
        const tempRaw = nums[7] ?? 120;
        const tempC = isImperial ? ((tempRaw - 70) * 5) / 9 : tempRaw - 20;
        const pressPa = (nums[8] ?? 20) * pressScalePa;
        const isBend = upperLine.includes("BEND") || upperLine.includes("ELBOW");
        const isReducer = upperLine.includes("REDUCER");
        const isRigid = upperLine.includes("RIGID") || upperLine.includes("VALVE");
        const isOlet = upperLine.includes("OLET");
        const isTee = upperLine.includes("TEE");

        // Optional T2/T3 secondary temperatures on same record: "T2=..."
        const t2Match = /T2\s*=\s*([0-9.+\-]+)/i.exec(trimmed);
        if (t2Match && Math.abs(tempC) > 1) {
          const t2Raw = Number(t2Match[1]);
          const t2C = isImperial ? ((t2Raw - 70) * 5) / 9 : t2Raw - 20;
          const sc = Number((t2C / tempC).toFixed(3));
          if (Number.isFinite(sc) && !extraTempScales.includes(sc)) extraTempScales.push(sc);
        }

        let odMm = Math.max(15, nums[5] * diamScaleMm);
        let wallMm = Math.max(1.5, nums[6] * diamScaleMm);
        // If REDUCER specifies OD2=... average the outer diameter across transition
        const od2Match = /OD2\s*=\s*([0-9.]+)/i.exec(trimmed);
        if (isReducer && od2Match) {
          odMm = 0.5 * (odMm + Number(od2Match[1]) * diamScaleMm);
        }
        // RIGID valve/flange body stiffens section via thicker equivalent wall & adds lumped mass
        let extraMassKgM = 4.0;
        if (isRigid) {
          wallMm = Math.min(odMm * 0.4, wallMm * 2.2);
          const wtMatch = /WT\s*=\s*([0-9.]+)/i.exec(trimmed);
          const lenM = Math.max(0.15, Math.hypot(nums[2], nums[3], nums[4]) * lenScaleM);
          extraMassKgM = wtMatch ? Number(wtMatch[1]) / lenM : 85.0;
        }

        const fitting: PipeFittingKind = isBend
          ? "welding_elbow"
          : isOlet
            ? "weldolet"
            : isTee
              ? "unreinforced_tee"
              : "straight";

        rawElems.push({
          fromId: nums[0], toId: nums[1],
          dx: nums[2] * lenScaleM, dy: nums[3] * lenScaleM, dz: nums[4] * lenScaleM,
          odMm, wallMm, tempC, pressPa, fitting,
          bendRadiusM: isBend ? Math.max(0.05, odMm * 0.001 * 1.5) : undefined,
          extraMassKgM, isReducer, isRigid,
        });
      }
    } else if (section.includes("RESTRAINT")) {
      const parts = trimmed.split(/\s+/);
      const nodeId = Number(parts[0]);
      if (Number.isInteger(nodeId) && parts.length >= 2) {
        const typeStr = parts[1].toUpperCase();
        const gapM = parts[2] !== undefined && Number.isFinite(Number(parts[2])) ? Number(parts[2]) * lenScaleM : 0;
        const mu = parts[3] !== undefined && Number.isFinite(Number(parts[3])) ? Number(parts[3]) : 0.25;
        rawRests.push({ nodeId, typeStr, gapM, mu });
      }
    } else if (section.includes("NOZZLE")) {
      const parts = trimmed.split(/\s+/);
      const nodeId = Number(parts[0]);
      if (Number.isInteger(nodeId)) {
        rawNozzles.push({ nodeId, tag: parts[1] ?? `NOZ-${nodeId}` });
      }
    } else if (section.includes("ALLOWBLS")) {
      const nums = parseNums(trimmed);
      if (nums.length >= 2 && nums[0] > 10 && nums[1] > 10) {
        const sScale = isImperial ? 6894.757 : 1e6;
        allowableScPa = nums[0] * sScale;
        allowableShPa = nums[1] * sScale;
      }
    }
  }

  if (rawElems.length === 0) {
    throw new Error("CAESAR II .cii file contains no recognizable #$ ELEMENTS records.");
  }

  const ciiToIdx = new Map<number, number>();
  const nodesM: Vec3[] = [];
  const registerNode = (ciiId: number, pos: Vec3): number => {
    const ex = ciiToIdx.get(ciiId);
    if (ex !== undefined) return ex;
    const idx = nodesM.length;
    ciiToIdx.set(ciiId, idx);
    nodesM.push(pos);
    return idx;
  };

  registerNode(rawElems[0].fromId, [0, 0, 0]);
  for (let pass = 0; pass < 8; pass += 1) {
    let resolved = 0;
    for (const e of rawElems) {
      const fi = ciiToIdx.get(e.fromId), ti = ciiToIdx.get(e.toId);
      if (fi !== undefined && ti === undefined) {
        const p = nodesM[fi];
        registerNode(e.toId, [p[0] + e.dx, p[1] + e.dy, p[2] + e.dz]);
        resolved += 1;
      } else if (ti !== undefined && fi === undefined) {
        const p = nodesM[ti];
        registerNode(e.fromId, [p[0] - e.dx, p[1] - e.dy, p[2] - e.dz]);
        resolved += 1;
      }
    }
    if (resolved === 0) break;
  }

  const elements: PipeStressElementSpec[] = rawElems.map((e, idx) => ({
    id: `${e.isRigid ? "VALVE" : e.isReducer ? "RED" : "CII"}_${e.fromId}_${e.toId}_${idx + 1}`,
    startNode: ciiToIdx.get(e.fromId) ?? registerNode(e.fromId, [0, 0, 0]),
    endNode: ciiToIdx.get(e.toId) ?? registerNode(e.toId, [e.dx, e.dy, e.dz]),
    outerDiameterMm: Number(e.odMm.toFixed(1)),
    wallThicknessMm: Number(e.wallMm.toFixed(2)),
    fittingKind: e.fitting,
    bendRadiusM: e.bendRadiusM,
    pressurePa: e.pressPa,
    deltaTempC: e.tempC,
    fluidDensityKgM3: 850,
    insulationMassKgM: e.extraMassKgM,
  }));

  const supports: NonlinearPipeSupportSpec[] = [];
  for (const r of rawRests) {
    const ni = ciiToIdx.get(r.nodeId);
    if (ni === undefined) continue;
    if (r.typeStr.startsWith("ANC")) supports.push({ kind: "anchor", nodeIndex: ni });
    else if (r.typeStr === "+Y" || r.typeStr === "Y" || r.typeStr.startsWith("REST")) supports.push({ kind: "rest_y", nodeIndex: ni, gapM: r.gapM, frictionMu: r.mu });
    else if (r.typeStr.startsWith("GUI") || r.typeStr === "Z") supports.push({ kind: "guide_gap", nodeIndex: ni, direction: [0, 0, 1], gapM: r.gapM });
    else if (r.typeStr === "X" || r.typeStr.startsWith("LIM")) supports.push({ kind: "limit_stop", nodeIndex: ni, direction: [1, 0, 0], posGapM: r.gapM, negGapM: r.gapM });
    else if (r.typeStr.startsWith("SPR")) supports.push({ kind: "spring_hanger", nodeIndex: ni, coldLoadN: 5000, springRateNm: 45_000 });
  }
  if (!supports.some((s) => s.kind === "anchor")) supports.unshift({ kind: "anchor", nodeIndex: 0 });

  const nozzleNodes = rawNozzles
    .map((nz) => {
      const ni = ciiToIdx.get(nz.nodeId);
      if (ni === undefined) return null;
      const inc = elements.find((e) => e.startNode === ni || e.endNode === ni);
      const npsHint = String(Math.max(2, Math.round((inc?.outerDiameterMm ?? 219.1) / 25.4)));
      return { nodeIndex: ni, tag: nz.tag, npsHint };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  return {
    name,
    nodesM,
    elements,
    supports,
    occasionalForces: [],
    youngsModulusPa: 200e9,
    poissonsRatio: 0.3,
    metalDensityKgM3: 7850,
    thermalAlphaPerK: 12e-6,
    allowableScPa,
    allowableShPa,
    cyclicFactorF: 1.0,
    useLiberalAllowable: true,
    numModes: 4,
    extraThermalScaleCases: extraTempScales.length > 0 ? extraTempScales : undefined,
    ciiMeta: {
      rigidElementCount: rawElems.filter((e) => e.isRigid).length,
      reducerCount: rawElems.filter((e) => e.isReducer).length,
      nozzleNodes,
      thermalScaleCases: extraTempScales,
    },
  };
}
