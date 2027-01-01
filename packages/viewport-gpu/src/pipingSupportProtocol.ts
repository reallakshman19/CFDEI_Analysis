import {
  WORLD_UP_PRESETS,
  add,
  clamp,
  cross,
  derivePipeFrame,
  dot,
  normalize,
  parseAxisToken,
  positiveNumber,
  roundNum,
  roundVec3,
  scale,
  sub,
  toVec3,
  type PipeFrameBasis,
  type Vec3Tuple,
} from "./pipingGraphicMath";
import type {
  GraphicColorRole,
  GraphicPrimitive,
  SupportContextInput,
  SupportGapResult,
  SupportGraphicIR,
  SupportProtocolInput,
} from "./pipingGraphicTypes";

export const SUPPORT_GRAPHIC_PROTOCOL_SCHEMA = "SupportGraphicMappingProtocol.v1";
export type {
  GraphicColorRole,
  GraphicPrimitive,
  SupportContextInput,
  SupportGapResult,
  SupportGraphicIR,
  SupportProtocolInput,
};

const GAP_FIELD_PRIORITY = [
  "SUPPORT_GAP_MM", "SUPPORT_GAP", "SUPPORTGAP", "GAP_MM", "GAPMM", "GAP",
  "GUIDE_GAP", "GUIDE_GAP_MM", "LINESTOP_GAP", "LINE_STOP_GAP", "LIMIT_GAP", "RESTRAINT_GAP",
];
const GAP_META_RE = /(?:RECORD_SCOPED|CARRY_FORWARD|SOURCE_FIELD|MAPPER_SCHEMA|POLICY|AUDIT|ISSUE|WARNING|ERROR)$/i;
const AXIAL_FAMILIES = new Set(["LINE_STOP", "LIMIT_STOP", "ANCHOR"]);

const FAMILY_COLOR_ROLE: Record<string, GraphicColorRole> = {
  REST: "rest",
  HOLDDOWN: "holddown",
  GUIDE: "guide",
  LINE_STOP: "axial",
  LIMIT_STOP: "axial",
  ANCHOR: "axial",
  AXIS_RESTRAINT_SIGNED: "axial",
  SPRING_CAN: "spring",
  SPRING_HANGER: "spring",
  SINGLE_AXIS_WARNING: "warning",
  UNKNOWN_RESTRAINT: "warning",
};

const isPresent = (v: unknown): boolean => v !== undefined && v !== null && String(v).trim() !== "";
const firstText = (...vals: unknown[]): string => {
  for (const v of vals) if (isPresent(v)) return String(v).trim();
  return "";
};

function parseGapScalar(rawValue: unknown, unitHint?: unknown): number {
  const text = String(rawValue ?? "").trim();
  if (!text) return 0;
  if (/\d+\s*(?:kn|n|lb|lbf|kg)\b/i.test(text) && !/gap/i.test(text)) return 0;
  const numMatch = text.match(/[-+]?\d*\.?\d+/);
  if (!numMatch) return 0;
  const val = Number(numMatch[0]);
  if (!Number.isFinite(val) || val <= 0) return 0;
  const unit = String(unitHint || text).toUpperCase();
  return /\b(IN|INCH|INCHES)\b/.test(unit) || /"$/.test(text) ? val * 25.4 : val;
}

export function normalizeRecordGapMm(record: SupportProtocolInput = {}): SupportGapResult {
  const empty = (): SupportGapResult => ({ gapMm: 0, gapPositive: false, rawValue: null, sourceField: "", recordScoped: true, carryForward: false });
  const direct = record.gapMm ?? record.gap;
  if (isPresent(direct)) {
    const parsed = parseGapScalar(direct, record.gapUnit);
    return { gapMm: parsed > 0 ? roundNum(parsed, 4) : 0, gapPositive: parsed > 0, rawValue: direct, sourceField: record.gapMm !== undefined ? "gapMm" : "gap", recordScoped: true, carryForward: false };
  }
  const attrs = record.attrs || {};
  for (const key of GAP_FIELD_PRIORITY) {
    if (isPresent(attrs[key])) {
      const parsed = parseGapScalar(attrs[key], attrs.GAP_UNIT ?? attrs.UNIT);
      return { gapMm: parsed > 0 ? roundNum(parsed, 4) : 0, gapPositive: parsed > 0, rawValue: attrs[key], sourceField: key, recordScoped: true, carryForward: false };
    }
  }
  const wildcard = Object.keys(attrs).filter((k) => {
    const u = k.toUpperCase().replace(/[\s-]+/g, "_");
    return u.includes("GAP") && !GAP_META_RE.test(u) && (!u.startsWith("SUPPORT_GAP_") || /(?:MM|VALUE|DISTANCE|CLEARANCE)$/.test(u)) && isPresent(attrs[k]);
  }).sort()[0];
  if (wildcard) {
    const parsed = parseGapScalar(attrs[wildcard], attrs.GAP_UNIT ?? attrs.UNIT);
    return { gapMm: parsed > 0 ? roundNum(parsed, 4) : 0, gapPositive: parsed > 0, rawValue: attrs[wildcard], sourceField: wildcard, recordScoped: true, carryForward: false };
  }
  return empty();
}

function classifyFamily(rawKind: string, parsedAxis: ReturnType<typeof parseAxisToken>): string {
  const raw = rawKind.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (/(CAN.*SPRING|SPRING.*CAN|SPRINGCAN)/.test(raw)) return "SPRING_CAN";
  if (/(SPRING.*HANGER|HANGER.*SPRING|SPRING_HANGER)/.test(raw) || raw.includes("HANGER")) return "SPRING_HANGER";
  if (raw.includes("SPRING")) return "SPRING_CAN";
  if (raw.includes("HOLD") && raw.includes("DOWN")) return "HOLDDOWN";
  if (raw.includes("HOLDDOWN")) return "HOLDDOWN";
  if (raw.includes("GUIDE")) return "GUIDE";
  if (raw.includes("ANCHOR")) return "ANCHOR";
  if (raw.includes("LIMIT") || /(^|_)LIM($|_)/.test(raw)) return "LIMIT_STOP";
  if (raw.includes("LINE_STOP") || raw.includes("LINESTOP") || raw === "STOP") return "LINE_STOP";
  if (raw === "REST" || raw.includes("RESTRAINT_REST")) return "REST";
  if (raw.includes("SINGLE_AXIS") || raw === "AXIS_RESTRAINT" || raw === "AXIS_RESTRAINT_UNRESOLVED") {
    return parsedAxis?.hasExplicitSign ? "AXIS_RESTRAINT_SIGNED" : "SINGLE_AXIS_WARNING";
  }
  if (parsedAxis) return parsedAxis.hasExplicitSign ? "AXIS_RESTRAINT_SIGNED" : "SINGLE_AXIS_WARNING";
  return "UNKNOWN_RESTRAINT";
}

interface ArrowMetrics {
  pointMm: Vec3Tuple;
  odMm: number;
  contactRadiusMm: number;
  symbolLengthMm: number;
  stemRadiusMm: number;
  headRadiusMm: number;
  radialGapMm: number;
  visualGapSeparationMm: number;
  supportScale: number;
  slotIndex: number;
  occupiedDirs: Vec3Tuple[];
}

function makeArrow(tipMm: Vec3Tuple, dirTowardTip: Vec3Tuple, role: string, colorRole: GraphicColorRole, m: ArrowMetrics, lengthFactor = 1): GraphicPrimitive {
  const dir = normalize(dirTowardTip);
  const lengthMm = m.symbolLengthMm * lengthFactor;
  const headLengthMm = lengthMm * 0.34;
  return {
    kind: "arrow",
    role,
    tipMm: roundVec3(tipMm),
    baseMm: roundVec3(sub(tipMm, scale(dir, lengthMm))),
    dir: roundVec3(dir),
    lengthMm: roundNum(lengthMm, 4),
    stemRadiusMm: roundNum(m.stemRadiusMm, 4),
    headRadiusMm: roundNum(m.headRadiusMm, 4),
    headLengthMm: roundNum(headLengthMm, 4),
    pointsTowardPipe: true,
    isAxialParallel: false,
    visualLaneApplied: false,
    colorRole,
  };
}

function chooseAxialLaneDir(frame: PipeFrameBasis, slotIndex: number, occupiedDirs: Vec3Tuple[]): Vec3Tuple {
  const cands = frame.isVertical
    ? [frame.horizontalAxes[0], frame.horizontalAxes[1], scale(frame.horizontalAxes[0], -1), scale(frame.horizontalAxes[1], -1)]
    : [scale(frame.lateralV, -1), frame.lateralH, scale(frame.lateralH, -1), frame.lateralV, normalize(sub(frame.lateralH, frame.lateralV)), normalize(add(frame.lateralH, frame.lateralV))];
  const free = occupiedDirs.length ? cands.filter((c) => !occupiedDirs.some((o) => dot(c, o) > 0.85)) : cands;
  const pool = free.length ? free : cands;
  return pool[slotIndex % pool.length];
}

function applyPostContactAxialResolver(prims: GraphicPrimitive[], frame: PipeFrameBasis, m: ArrowMetrics): GraphicPrimitive[] {
  const laneDistMm = Math.max(m.odMm * (2 / 3), m.contactRadiusMm + m.headRadiusMm * 1.2);
  const laneDir = chooseAxialLaneDir(frame, m.slotIndex, m.occupiedDirs);
  const laneOffset = scale(laneDir, laneDistMm);

  return prims.map((p) => {
    if (p.kind !== "arrow" || Math.abs(dot(p.dir, frame.tangent)) <= 0.85) return p;
    return {
      ...p,
      tipMm: roundVec3(add(p.tipMm, laneOffset)),
      baseMm: roundVec3(add(p.baseMm, laneOffset)),
      laneOffsetMm: roundVec3(laneOffset),
      laneDistMm: roundNum(laneDistMm, 4),
      isAxialParallel: true,
      visualLaneApplied: true,
    };
  });
}

export function compileSupportGraphicIR(record: SupportProtocolInput = {}, context: SupportContextInput = {}): SupportGraphicIR {
  const attrs = record.attrs || {};
  const rawKind = firstText(record.family, record.restraintType, attrs.SUPPORT_KIND_MAPPED, attrs.SUPPORT_KIND, attrs.RESTRAINT_KIND, record.typeCode, record.rawType, record.name);
  const axisToken = firstText(record.axis, record.signAxis, attrs.SUPPORT_AXIS_CANVAS, attrs.SUPPORT_AXIS, attrs.AXIS, attrs.DIRECTION);
  const signToken = firstText(record.sign, attrs.SUPPORT_SIGN_MAPPED, attrs.SUPPORT_SIGN, attrs.SIGN);
  const worldUp = context.worldUp || WORLD_UP_PRESETS.Y_UP;
  const parsedAxis = parseAxisToken(axisToken || rawKind, signToken, worldUp);
  const family = attrs.nativeLawUnresolved===true ? "UNKNOWN_RESTRAINT" : classifyFamily(rawKind, parsedAxis);
  const colorRole = FAMILY_COLOR_ROLE[family] || "warning";
  const gap = normalizeRecordGapMm(record);
  const explicitSignedDir = parsedAxis?.hasExplicitSign ? parsedAxis.dir : null;

  let resolutionState = "RESOLVED";
  let popupRequired = false;
  if (family === "SINGLE_AXIS_WARNING") {
    resolutionState = "UNRESOLVED_SIGN";
    popupRequired = true;
  } else if (family === "UNKNOWN_RESTRAINT") {
    resolutionState = "UNKNOWN";
    popupRequired = true;
  } else if ((family === "SPRING_CAN" || family === "SPRING_HANGER") && record.springResolved !== true && attrs.SPRING_RATE === undefined) {
    resolutionState = "WARNING_INCOMPLETE";
    popupRequired = true;
  }

  const pointMm = toVec3(context.point ?? context.center, [0, 0, 0]);
  const frame = derivePipeFrame(context.tangent ?? [1, 0, 0], worldUp);
  const odMm = positiveNumber(context.odMm, 100);
  const supportScale = clamp(positiveNumber(context.supportScale, 1), 0.1, 10);
  const contactRadiusMm = odMm * 0.5;
  const symbolLengthMm = Math.max(odMm * 1.45, 110) * supportScale;
  const arrowRadiusMm = Math.max(odMm * 0.11, 11) * supportScale;
  const radialGapMm = gap.gapMm;
  const rawTenXGapMm = radialGapMm > 0 ? roundNum(radialGapMm * 10, 4) : 0;
  const visualGapSeparationMm = radialGapMm > 0
    ? (context.clampVisualGap !== false ? roundNum(clamp(rawTenXGapMm, odMm * 0.25, odMm * 2.0), 4) : rawTenXGapMm)
    : 0;

  const m: ArrowMetrics = {
    pointMm,
    odMm,
    contactRadiusMm,
    symbolLengthMm,
    stemRadiusMm: arrowRadiusMm * 0.42,
    headRadiusMm: arrowRadiusMm * 1.55,
    radialGapMm,
    visualGapSeparationMm,
    supportScale,
    slotIndex: Math.max(0, Math.trunc(context.slotIndex ?? 0)),
    occupiedDirs: (context.occupiedDirs || []).map((d) => normalize(d)),
  };

  const raw: GraphicPrimitive[] = [];
  const halfSep = visualGapSeparationMm * 0.5;

  if (attrs.nativeLawUnresolved!==true&&(attrs.nativeReactionDirection===true||attrs.nativeIdealAxis===true)&&parsedAxis&&["+","-","±"].includes(signToken)) {
    // Native PTS signs are reaction vectors, not the side from which the arrow starts.
    const reactions=signToken==="±"?[parsedAxis.dir,scale(parsedAxis.dir,-1)]:[parsedAxis.dir];
    reactions.forEach((d,i)=>raw.push(makeArrow(add(pointMm,scale(d,-(contactRadiusMm+radialGapMm))),d,`PTS_NATIVE_REACTION_${i+1}`,colorRole,m)));
  } else if (family === "REST") {
    raw.push(makeArrow(add(pointMm, scale(frame.worldUp, -(contactRadiusMm + radialGapMm))), frame.worldUp, "REST_PLUS_UP", colorRole, m));
  } else if (family === "HOLDDOWN") {
    raw.push(
      makeArrow(add(pointMm, scale(frame.worldUp, -(contactRadiusMm + radialGapMm))), frame.worldUp, "HOLDDOWN_UP", colorRole, m),
      makeArrow(add(pointMm, scale(frame.worldUp, contactRadiusMm + radialGapMm)), scale(frame.worldUp, -1), "HOLDDOWN_DOWN", colorRole, m)
    );
  } else if (family === "GUIDE") {
    const dirs = frame.isVertical ? frame.horizontalAxes : [frame.lateralH];
    dirs.forEach((d, idx) => {
      raw.push(
        makeArrow(add(pointMm, scale(d, contactRadiusMm + radialGapMm)), scale(d, -1), `GUIDE_${idx + 1}_POS`, colorRole, m),
        makeArrow(add(pointMm, scale(d, -(contactRadiusMm + radialGapMm))), d, `GUIDE_${idx + 1}_NEG`, colorRole, m)
      );
    });
  } else if (family === "LINE_STOP" || family === "LIMIT_STOP") {
    if (explicitSignedDir) {
      const sDir = Math.abs(dot(explicitSignedDir, frame.tangent)) > 0.85
        ? (dot(explicitSignedDir, frame.tangent) >= 0 ? frame.tangent : scale(frame.tangent, -1))
        : explicitSignedDir;
      raw.push(makeArrow(add(pointMm, scale(sDir, halfSep)), scale(sDir, -1), `${family}_EXPLICIT`, colorRole, m));
    } else {
      raw.push(
        makeArrow(add(pointMm, scale(frame.tangent, halfSep)), scale(frame.tangent, -1), `${family}_POS`, colorRole, m),
        makeArrow(add(pointMm, scale(frame.tangent, -halfSep)), frame.tangent, `${family}_NEG`, colorRole, m)
      );
    }
  } else if (family === "ANCHOR") {
    raw.push(
      makeArrow(add(pointMm, scale(frame.tangent, halfSep)), scale(frame.tangent, -1), "ANCHOR_POS", colorRole, m),
      makeArrow(add(pointMm, scale(frame.tangent, -halfSep)), frame.tangent, "ANCHOR_NEG", colorRole, m)
    );
    const radialDirs = frame.isVertical ? frame.horizontalAxes : [frame.lateralH, frame.lateralV];
    radialDirs.forEach((d, idx) => {
      raw.push(
        makeArrow(add(pointMm, scale(d, contactRadiusMm + radialGapMm)), scale(d, -1), `ANCHOR_RAD_${idx + 1}_POS`, colorRole, m, 0.85),
        makeArrow(add(pointMm, scale(d, -(contactRadiusMm + radialGapMm))), d, `ANCHOR_RAD_${idx + 1}_NEG`, colorRole, m, 0.85)
      );
    });
  } else if (family === "AXIS_RESTRAINT_SIGNED") {
    const sDir = explicitSignedDir || frame.tangent;
    if (Math.abs(dot(sDir, frame.tangent)) > 0.85) {
      raw.push(makeArrow(add(pointMm, scale(sDir, halfSep)), scale(sDir, -1), "AXIS_SIGNED_AXIAL", colorRole, m));
    } else {
      raw.push(makeArrow(add(pointMm, scale(sDir, contactRadiusMm + radialGapMm)), scale(sDir, -1), "AXIS_SIGNED_RADIAL", colorRole, m));
    }
  } else if (family === "SPRING_CAN" || family === "SPRING_HANGER") {
    const coilRadiusMm = Math.max(odMm * 0.28, 30) * supportScale;
    const wireRadiusMm = Math.max(odMm * 0.065, 6.5) * supportScale;
    const coilLen = Math.max(symbolLengthMm * 0.72, odMm * 0.85 * supportScale);
    if (attrs.nativeSpringRateNPerMm!==undefined&&parsedAxis) {
      const dir=parsedAxis.dir,side=scale(dir,-1),contact=add(pointMm,scale(side,contactRadiusMm)),center=add(contact,scale(side,symbolLengthMm*.55));
      raw.push({kind:"coil",role:"PTS_NATIVE_SPRING",centerMm:roundVec3(center),axisDir:roundVec3(dir),
        crossDir:roundVec3(derivePipeFrame(dir,frame.worldUp).lateralH),bracketStartMm:roundVec3(contact),
        bracketEndMm:roundVec3(sub(center,scale(side,coilLen*.5))),coilCount:5,coilRadiusMm:roundNum(coilRadiusMm,4),lengthMm:roundNum(coilLen,4),
        wireRadiusMm:roundNum(wireRadiusMm,4),colorRole,warningState:resolutionState!=="RESOLVED"});
    } else if (frame.isVertical) {
      const lat = frame.lateralH;
      const center = add(pointMm, scale(lat, contactRadiusMm + radialGapMm + Math.max(odMm * 0.55 * supportScale, 48)));
      raw.push({
        kind: "coil", role: `${family}_COIL_VERTICAL`, centerMm: roundVec3(center), axisDir: roundVec3(frame.worldUp),
        crossDir: roundVec3(normalize(cross(frame.worldUp, lat))), bracketStartMm: roundVec3(add(pointMm, scale(lat, contactRadiusMm))),
        bracketEndMm: roundVec3(center), coilCount: 5, coilRadiusMm: roundNum(coilRadiusMm, 4), lengthMm: roundNum(coilLen, 4),
        wireRadiusMm: roundNum(wireRadiusMm, 4), colorRole, warningState: resolutionState !== "RESOLVED",
      });
    } else {
      const rDir = scale(frame.worldUp, family === "SPRING_HANGER" ? 1 : -1);
      const contactPt = add(pointMm, scale(rDir, contactRadiusMm + radialGapMm));
      const center = add(contactPt, scale(rDir, symbolLengthMm * 0.55));
      raw.push({
        kind: "coil", role: `${family}_COIL`, centerMm: roundVec3(center), axisDir: roundVec3(frame.worldUp),
        crossDir: roundVec3(frame.lateralH), bracketStartMm: roundVec3(contactPt),
        bracketEndMm: roundVec3(sub(center, scale(rDir, coilLen * 0.5))), coilCount: 5,
        coilRadiusMm: roundNum(coilRadiusMm, 4), lengthMm: roundNum(coilLen, 4),
        wireRadiusMm: roundNum(wireRadiusMm, 4), colorRole, warningState: resolutionState !== "RESOLVED",
      });
    }
  } else if (family === "SINGLE_AXIS_WARNING") {
    const axisDir = parsedAxis?.dir || frame.lateralH;
    const halfCue = Math.max(odMm * 1.15, 110) * supportScale;
    raw.push(
      { kind: "axis_cue", role: "UNRESOLVED_SIGN_AXIS_CUE", startMm: roundVec3(sub(pointMm, scale(axisDir, halfCue))), endMm: roundVec3(add(pointMm, scale(axisDir, halfCue))), dir: roundVec3(axisDir), dashed: true, colorRole: "warning" },
      { kind: "warning_badge", role: "WARNING_BADGE", glyph: "EXCLAMATION_TRIANGLE", centerMm: roundVec3(add(pointMm, scale(frame.worldUp, contactRadiusMm + Math.max(odMm * 0.7, 65) * supportScale))), axisHintDir: roundVec3(axisDir), sizeMm: roundNum(Math.max(odMm * 0.55 * supportScale, 35), 4), label: "!", colorRole: "warning" }
    );
  } else {
    raw.push({ kind: "warning_badge", role: "WARNING_BADGE", glyph: "EXCLAMATION_TRIANGLE", centerMm: roundVec3(add(pointMm, scale(frame.worldUp, Math.max(odMm, 100) * supportScale))), axisHintDir: null, sizeMm: roundNum(Math.max(odMm * 0.55 * supportScale, 35), 4), label: "!", colorRole: "warning" });
  }

  const primitives = applyPostContactAxialResolver(raw, frame, m);
  const axialCount = primitives.filter((p) => p.kind === "arrow" && p.isAxialParallel).length;

  return {
    schema: SUPPORT_GRAPHIC_PROTOCOL_SCHEMA,
    kind: "SUPPORT",
    id: firstText(record.id, "SUPPORT"),
    nodeId: String(record.node ?? "").trim(),
    tag: firstText(record.supportTag, record.tag),
    family,
    colorRole,
    popupRequired,
    resolutionState,
    frame: {
      worldUp: roundVec3(frame.worldUp),
      pipeTangent: roundVec3(frame.tangent),
      isVertical: frame.isVertical,
      lateralH: roundVec3(frame.lateralH),
      lateralV: roundVec3(frame.lateralV),
      horizontalAxes: [roundVec3(frame.horizontalAxes[0]), roundVec3(frame.horizontalAxes[1])],
    },
    gap: { ...gap, rawTenXGapMm, visualGapSeparationMm },
    visualResolver: { axialNoOdHalfRadialContact: AXIAL_FAMILIES.has(family) || axialCount > 0, odTwoThirdsAppliedCount: axialCount, odTwoThirdsFactor: 2 / 3 },
    centerMm: roundVec3(pointMm),
    odMm: roundNum(odMm, 4),
    primitives,
  };
}
