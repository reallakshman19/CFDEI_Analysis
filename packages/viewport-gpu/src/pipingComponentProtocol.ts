import {
  WORLD_UP_PRESETS,
  add,
  clamp,
  cross,
  dot,
  normalize,
  positiveNumber,
  resolveOperatorDirection,
  roundNum,
  roundVec3,
  scale,
  sub,
  toVec3,
  vecLength,
  type Vec3Tuple,
} from "./pipingGraphicMath";
import type {
  ComponentGraphicIR,
  ComponentProtocolInput,
  DetailTier,
  DimSourceTier,
  DimensionAuditEntry,
  GraphicColorRole,
  GraphicPrimitive,
  SpanContinuityResult,
} from "./pipingGraphicTypes";

export const COMPONENT_GRAPHIC_PROTOCOL_SCHEMA = "ComponentGraphicMappingProtocol.v1";
export type { ComponentGraphicIR, ComponentProtocolInput, DetailTier, DimSourceTier, DimensionAuditEntry, SpanContinuityResult };

const VALVE_SUBTYPE_ALIASES: Array<[string, string]> = [
  ["PSV", "VALVE_PSV"],
  ["RELIEF", "VALVE_PSV"],
  ["SAFETY", "VALVE_PSV"],
  ["CHECK", "VALVE_CHECK"],
  ["NRV", "VALVE_CHECK"],
  ["NON_RETURN", "VALVE_CHECK"],
  ["BUTTERFLY", "VALVE_BUTTERFLY"],
  ["WAFER", "VALVE_BUTTERFLY"],
  ["CONTROL", "VALVE_CONTROL"],
  ["ACTUAT", "VALVE_CONTROL"],
  ["DIAPHRAGM", "VALVE_CONTROL"],
  ["BALL", "VALVE_BALL"],
  ["PLUG", "VALVE_PLUG"],
  ["GLOBE", "VALVE_GLOBE"],
  ["GATE", "VALVE_GATE"],
];

export function classifyComponentProtocol(comp: Partial<ComponentProtocolInput>) {
  const p = comp.props || {};
  const tokens = [comp.rawType, comp.type, comp.subtype, p.rawType, p.type, p.subtype, p.valveSubtype, p.flangeSubtype]
    .filter(Boolean)
    .map((v) => String(v).trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_"));
  const joined = tokens.join(" ");

  let componentClass = "PIPE";
  if (tokens.some((t) => t === "BEND" || t === "ELBOW" || t.includes("ELBOW"))) componentClass = "ELBOW";
  else if (tokens.some((t) => t === "TEE" || t.includes("TEE"))) componentClass = "TEE";
  else if (tokens.some((t) => t === "OLET" || t.includes("OLET"))) componentClass = "OLET";
  else if (tokens.some((t) => t.includes("REDUCER") || t === "RED")) componentClass = "REDUCER";
  else if (joined.includes("VALVE") || tokens.some((t) => ["PSV", "VBAL", "VGAT", "VGLB", "VCHK", "VBUT", "VCON", "NRV", "VALV"].includes(t))) componentClass = "VALVE";
  else if (joined.includes("FLANGE") || tokens.some((t) => ["FLAN", "FLG", "WNF", "WNRF", "FLWN", "FLBL"].includes(t))) componentClass = "FLANGE";
  else if (tokens.some((t) => t === "RIGID")) componentClass = "RIGID";

  let valveSubtype = "";
  if (componentClass === "VALVE") {
    valveSubtype = VALVE_SUBTYPE_ALIASES.find(([needle]) => joined.includes(needle))?.[1] ?? "VALVE_GENERIC";
  }

  let flangeSubtype = "";
  if (componentClass === "FLANGE") {
    const vis = String(p.flangeVisualKind || "").toUpperCase();
    if (joined.includes("BLIND") || joined.includes("FLBL")) flangeSubtype = "FLANGE_BLIND";
    else if (joined.includes("PAIR") && vis !== "SINGLE_ORIENTED_FLANGE") flangeSubtype = "FLANGE_PAIR";
    else if (joined.includes("SLIP") || joined.includes("SO")) flangeSubtype = "FLANGE_SLIP_ON";
    else if (joined.includes("WELD") || joined.includes("WN")) flangeSubtype = "FLANGE_WELD_NECK";
    else flangeSubtype = "FLANGE_GENERIC";
  }

  let endPrep = String(p.endPrep || p.endConnection || "").trim().toUpperCase();
  if (!endPrep && componentClass === "VALVE") {
    if (joined.includes("WAFER") || joined.includes("BUTTERFLY")) endPrep = "WAFER";
    else if (joined.includes("BUTT") || joined.includes("BW")) endPrep = "BUTTWELD";
    else if (joined.includes("THREAD") || joined.includes("SCRD")) endPrep = "THREADED";
    else if (joined.includes("SOCKET") || joined.includes("SW")) endPrep = "SOCKET";
    else endPrep = "FLANGED";
  }

  return { componentClass, valveSubtype, flangeSubtype, endPrep, joined };
}

export function validateComponentSpanContinuity(primitives: GraphicPrimitive[], expectedLengthMm: number): SpanContinuityResult {
  const expected = Number(expectedLengthMm) || 0;
  const tol = Math.max(expected * 1e-4, 1e-3);
  const inline = primitives
    .filter((p): p is Extract<GraphicPrimitive, { kind: "cylinder" | "frustum" }> =>
      (p.kind === "cylinder" || p.kind === "frustum") && p.spanRole === "inline" && Number.isFinite(p.spanStartMm) && Number.isFinite(p.spanEndMm)
    )
    .map((p) => ({ role: p.role, start: Math.min(p.spanStartMm!, p.spanEndMm!), end: Math.max(p.spanStartMm!, p.spanEndMm!) }))
    .sort((a, b) => a.start - b.start);

  if (!inline.length) return { ok: expected <= tol, coveredLengthMm: 0, expectedLengthMm: roundNum(expected, 4), gaps: [], overlaps: [] };

  const gaps: SpanContinuityResult["gaps"] = [];
  const overlaps: SpanContinuityResult["overlaps"] = [];
  let cursor = 0;
  for (const item of inline) {
    if (item.start > cursor + tol) gaps.push({ fromMm: roundNum(cursor, 4), toMm: roundNum(item.start, 4), beforeRole: item.role });
    if (item.start < cursor - tol) overlaps.push({ fromMm: roundNum(item.start, 4), toMm: roundNum(cursor, 4), role: item.role });
    cursor = Math.max(cursor, item.end);
  }
  if (cursor < expected - tol) gaps.push({ fromMm: roundNum(cursor, 4), toMm: roundNum(expected, 4), beforeRole: "END" });
  return { ok: gaps.length === 0 && overlaps.length === 0, coveredLengthMm: roundNum(cursor, 4), expectedLengthMm: roundNum(expected, 4), gaps, overlaps };
}

const resolveDim = (expVal: number | null, catVal: number | null, fallbackVal: number): DimensionAuditEntry =>
  expVal && expVal > 0 ? { value: roundNum(expVal, 4), source: "EXPLICIT" }
    : catVal && catVal > 0 ? { value: roundNum(catVal, 4), source: "CATALOGUE" }
      : { value: roundNum(fallbackVal, 4), source: "PROPORTIONAL_FALLBACK" };

const ptAt = (orig: Vec3Tuple, dir: Vec3Tuple, dist: number): Vec3Tuple => add(orig, scale(dir, dist));

const mkCyl = (role: string, startMm: Vec3Tuple, endMm: Vec3Tuple, radiusMm: number, colorRole: GraphicColorRole, spanRole: string, s0?: number, s1?: number): GraphicPrimitive => ({
  kind: "cylinder", role, startMm: roundVec3(startMm), endMm: roundVec3(endMm), radiusMm: roundNum(Math.max(radiusMm, 0.5), 4), colorRole, spanRole, spanStartMm: s0, spanEndMm: s1,
});

const mkFrus = (role: string, startMm: Vec3Tuple, endMm: Vec3Tuple, r0: number, r1: number, colorRole: GraphicColorRole, spanRole: string, s0?: number, s1?: number, offsetXMm = 0, offsetYMm = 0): GraphicPrimitive => ({
  kind: "frustum", role, startMm: roundVec3(startMm), endMm: roundVec3(endMm), radiusStartMm: roundNum(Math.max(r0, 0.5), 4), radiusEndMm: roundNum(Math.max(r1, 0.5), 4), colorRole, offsetXMm, offsetYMm, spanRole, spanStartMm: s0, spanEndMm: s1,
});

function addBolts(primitives: GraphicPrimitive[], props: Record<string, unknown>, uAxis: Vec3Tuple, vAxis: Vec3Tuple, center: Vec3Tuple, plateR: number, hubBaseR: number, defaultCount = 8): void {
  const count = Math.min(Math.max(Math.round(Number(props.flangeBoltCount ?? defaultCount)), 0), 24);
  if (count < 4) return;
  const bcdR = positiveNumber(props.flangeBoltCircleMm) ? positiveNumber(props.flangeBoltCircleMm)! * 0.5 : (hubBaseR + plateR) * 0.54;
  if (!(bcdR > hubBaseR * 0.96 && bcdR < plateR)) return;
  const boltR = clamp(positiveNumber(props.flangeBoltHoleMm, Math.max(8, (plateR - hubBaseR) * 0.34)), 5, plateR * 0.2) * 0.5;
  for (let i = 0; i < count; i += 1) {
    const theta = (Math.PI * 2 * i) / count;
    const off = add(scale(uAxis, bcdR * Math.cos(theta)), scale(vAxis, bcdR * Math.sin(theta)));
    primitives.push({ kind: "sphere", role: `FLANGE_BOLT_${String(i + 1).padStart(2, "0")}`, spanRole: "detail", centerMm: roundVec3(add(center, off)), radiusMm: roundNum(boltR, 4), colorRole: "bolt" });
  }
}

export function compileComponentGraphicIR(
  component: ComponentProtocolInput,
  options: { worldUp?: Vec3Tuple; detailTier?: DetailTier } = {}
): ComponentGraphicIR {
  const props = component.props || {};
  const cat = component.catalogueDimensions || {};
  const ep1 = toVec3(component.ep1, [0, 0, 0]);
  const ep2 = toVec3(component.ep2, [100, 0, 0]);
  const delta = sub(ep2, ep1);
  const lengthMm = vecLength(delta);
  const worldUp = options.worldUp || WORLD_UP_PRESETS.Y_UP;
  const dir = lengthMm > 1e-6 ? scale(delta, 1 / lengthMm) : ([1, 0, 0] as Vec3Tuple);
  const detailTier = options.detailTier || "engineering_3d";
  const cls = classifyComponentProtocol(component);

  const odDim = resolveDim(positiveNumber(component.odMm ?? props.odMm), positiveNumber(cat.odMm), positiveNumber(component.boreMm, 100));
  const odMm = odDim.value;
  const pipeR = odMm * 0.5;
  const opInfo = resolveOperatorDirection(dir, worldUp, (component.operatorDir ?? props.operatorDir) as Vec3Tuple | null);
  const uAxis = opInfo.dir;
  const vAxis = normalize(cross(dir, uAxis));
  const dimensionsAudit: Record<string, DimensionAuditEntry> = { odMm: odDim };
  const primitives: GraphicPrimitive[] = [];

  if (cls.componentClass === "FLANGE") {
    const mating = String(props.flangeMatingFace || "").toUpperCase();
    const face = cls.flangeSubtype === "FLANGE_PAIR" ? "CENTER" : mating === "EP1" ? "EP1" : "EP2";
    const flOd = resolveDim(positiveNumber(props.flangeOdMm), positiveNumber(cat.flangeOdMm), odMm * 1.66);
    const flT = resolveDim(positiveNumber(props.flangeThicknessMm), positiveNumber(cat.flangeThicknessMm), cls.flangeSubtype === "FLANGE_BLIND" ? clamp(lengthMm * 0.72, 12, Math.max(lengthMm * 0.85, 16)) : clamp(lengthMm * 0.28, 8, Math.max(lengthMm * 0.62, 10)));
    dimensionsAudit.flangeOdMm = flOd;
    dimensionsAudit.flangeThicknessMm = flT;
    const plateR = flOd.value * 0.5;
    const hubBaseR = positiveNumber(props.flangeHubBaseOdMm, Math.max(pipeR * 1.38, 1)) * 0.5;
    const hubEndR = positiveNumber(props.flangeHubEndOdMm, pipeR * 2) * 0.5;

    if (cls.flangeSubtype === "FLANGE_BLIND") {
      primitives.push(mkCyl("FLANGE_BLIND_CAP", ep1, ep2, plateR, "flange", "inline", 0, lengthMm));
      if (detailTier === "engineering_3d") addBolts(primitives, props, uAxis, vAxis, ptAt(ep1, dir, clamp(flT.value, 8, lengthMm) * 0.5), plateR, hubBaseR);
    } else if (cls.flangeSubtype === "FLANGE_PAIR") {
      const gasketT = clamp(lengthMm * 0.06, 2, Math.min(8, lengthMm * 0.15));
      const plateT = Math.min(flT.value, (lengthMm - gasketT) * 0.45);
      const l0 = lengthMm * 0.5 - gasketT * 0.5 - plateT;
      const l1 = l0 + plateT;
      const r0 = l1 + gasketT;
      const r1 = r0 + plateT;
      if (l0 > 1e-4) primitives.push(mkFrus("WELD_NECK_A", ep1, ptAt(ep1, dir, l0), hubEndR, hubBaseR, "flange", "inline", 0, l0));
      primitives.push(
        mkCyl("FLANGE_DISC_A", ptAt(ep1, dir, l0), ptAt(ep1, dir, l1), plateR, "flange", "inline", l0, l1),
        mkCyl("GASKET_CENTER", ptAt(ep1, dir, l1), ptAt(ep1, dir, r0), pipeR * 1.12, "gasket", "inline", l1, r0),
        mkCyl("FLANGE_DISC_B", ptAt(ep1, dir, r0), ptAt(ep1, dir, r1), plateR, "flange", "inline", r0, r1)
      );
      if (r1 < lengthMm - 1e-4) primitives.push(mkFrus("WELD_NECK_B", ptAt(ep1, dir, r1), ep2, hubBaseR, hubEndR, "flange", "inline", r1, lengthMm));
      if (detailTier === "engineering_3d") {
        addBolts(primitives, props, uAxis, vAxis, ptAt(ep1, dir, (l0 + l1) * 0.5), plateR, hubBaseR);
        addBolts(primitives, props, uAxis, vAxis, ptAt(ep1, dir, (r0 + r1) * 0.5), plateR, hubBaseR);
      }
    } else {
      const plateT = clamp(flT.value, Math.min(lengthMm * 0.25, 8), Math.max(lengthMm * 0.72, 1));
      const rfT = detailTier === "engineering_3d" && plateT > 6 ? clamp(plateT * 0.14, 1.5, 4.5) : 0;
      const rfR = clamp(Math.max(hubBaseR * 1.06, plateR * 0.8), hubBaseR, plateR * 0.96);
      if (face === "EP1") {
        if (rfT > 0) primitives.push(mkCyl("RAISED_FACE", ep1, ptAt(ep1, dir, rfT), rfR, "flange_face", "inline", 0, rfT));
        primitives.push(mkCyl("FLANGE_FACE", ptAt(ep1, dir, rfT), ptAt(ep1, dir, plateT), plateR, "flange", "inline", rfT, plateT));
        if (lengthMm - plateT > 1e-4) primitives.push(mkFrus("WELD_NECK_HUB", ptAt(ep1, dir, plateT), ep2, hubBaseR, hubEndR, "flange", "inline", plateT, lengthMm));
        if (detailTier === "engineering_3d") addBolts(primitives, props, uAxis, vAxis, ptAt(ep1, dir, (rfT + plateT) * 0.5), plateR, hubBaseR);
      } else {
        const hubEnd = Math.max(lengthMm - plateT, 0);
        const rfStart = lengthMm - rfT;
        if (hubEnd > 1e-4) primitives.push(mkFrus("WELD_NECK_HUB", ep1, ptAt(ep1, dir, hubEnd), hubEndR, hubBaseR, "flange", "inline", 0, hubEnd));
        primitives.push(mkCyl("FLANGE_FACE", ptAt(ep1, dir, hubEnd), ptAt(ep1, dir, rfStart), plateR, "flange", "inline", hubEnd, rfStart));
        if (rfT > 0) primitives.push(mkCyl("RAISED_FACE", ptAt(ep1, dir, rfStart), ep2, rfR, "flange_face", "inline", rfStart, lengthMm));
        if (detailTier === "engineering_3d") addBolts(primitives, props, uAxis, vAxis, ptAt(ep1, dir, (hubEnd + rfStart) * 0.5), plateR, hubBaseR);
      }
    }
  } else if (cls.componentClass === "VALVE") {
    const flangedEnds = cls.endPrep === "FLANGED" && lengthMm > pipeR * 0.6;
    const flOd = resolveDim(positiveNumber(props.flangeOdMm), positiveNumber(cat.flangeOdMm), odMm * 1.52);
    const flT = resolveDim(positiveNumber(props.flangeThicknessMm), positiveNumber(cat.flangeThicknessMm), clamp(Math.min(lengthMm * 0.11, pipeR * 0.36), 6, 34));
    dimensionsAudit.flangeOdMm = flOd;
    dimensionsAudit.flangeThicknessMm = flT;
    const endFlangeR = clamp(flOd.value * 0.5, pipeR * 1.24, pipeR * 1.75);
    const endFlangeT = flangedEnds && lengthMm > flT.value * 2.4 ? flT.value : 0;
    const in0 = endFlangeT;
    const in1 = lengthMm - endFlangeT;
    const inLen = Math.max(in1 - in0, 1e-3);
    const rawCp = props.cpPointMm ? toVec3(props.cpPointMm) : null;
    let cpDist = lengthMm * 0.5;
    if (rawCp && (Math.abs(rawCp[0]) + Math.abs(rawCp[1]) + Math.abs(rawCp[2]) > 0)) {
      const proj = dot(sub(rawCp, ep1), dir);
      if (proj > in0 + 1e-3 && proj < in1 - 1e-3) cpDist = clamp(proj, in0 + inLen * 0.22, in1 - inLen * 0.22);
    }
    const isBall = cls.valveSubtype === "VALVE_BALL" || cls.valveSubtype === "VALVE_PLUG";
    const isBfly = cls.valveSubtype === "VALVE_BUTTERFLY";
    const bodySpan = isBfly ? clamp(inLen * 0.28, Math.min(inLen * 0.45, pipeR * 0.4), inLen * 0.6) : clamp(inLen * 0.4, Math.min(inLen * 0.6, pipeR * 0.9), inLen * 0.68);
    const b0 = clamp(cpDist - bodySpan * 0.5, in0 + (inLen > 12 ? 3 : 0), in1 - bodySpan);
    const b1 = b0 + bodySpan;
    const bodyR = isBfly ? pipeR * 1.48 : clamp(pipeR * 1.32, pipeR * 1.15, pipeR * 1.68);

    if (endFlangeT > 0) {
      primitives.push(mkCyl("END_FLANGE_1", ep1, ptAt(ep1, dir, in0), endFlangeR, "flange", "inline", 0, in0));
      if (detailTier === "engineering_3d") addBolts(primitives, props, uAxis, vAxis, ptAt(ep1, dir, in0 * 0.5), endFlangeR, pipeR * 1.05, 8);
    }
    if (b0 > in0 + 1e-4) primitives.push(mkFrus("NECK_1", ptAt(ep1, dir, in0), ptAt(ep1, dir, b0), pipeR * 1.02, bodyR * 0.88, "valve", "inline", in0, b0));
    if (isBall) {
      primitives.push(mkCyl("VALVE_SEAT_SPAN", ptAt(ep1, dir, b0), ptAt(ep1, dir, b1), pipeR * 1.08, "valve", "inline", b0, b1));
      primitives.push({ kind: "sphere", role: "VALVE_BALL_BODY", spanRole: "body", centerMm: roundVec3(ptAt(ep1, dir, (b0 + b1) * 0.5)), radiusMm: roundNum(Math.min(bodyR * 0.92, bodySpan * 0.52), 4), colorRole: "valve" });
    } else {
      primitives.push(mkCyl("VALVE_CHEST", ptAt(ep1, dir, b0), ptAt(ep1, dir, b1), bodyR, "valve", "inline", b0, b1));
    }
    if (in1 > b1 + 1e-4) primitives.push(mkFrus("NECK_2", ptAt(ep1, dir, b1), ptAt(ep1, dir, in1), bodyR * 0.88, pipeR * 1.02, "valve", "inline", b1, in1));
    if (endFlangeT > 0) {
      primitives.push(mkCyl("END_FLANGE_2", ptAt(ep1, dir, in1), ep2, endFlangeR, "flange", "inline", in1, lengthMm));
      if (detailTier === "engineering_3d") addBolts(primitives, props, uAxis, vAxis, ptAt(ep1, dir, (in1 + lengthMm) * 0.5), endFlangeR, pipeR * 1.05, 8);
    }

    if (detailTier !== "compact_5p") {
      const mid = ptAt(ep1, dir, (b0 + b1) * 0.5);
      const overall = resolveDim(positiveNumber(props.valveOverallHeightMm), positiveNumber(cat.valveOverallHeightMm), Math.max(pipeR * 5.2, 320));
      const wheel = resolveDim(positiveNumber(props.valveHandwheelDiaMm), positiveNumber(cat.valveHandwheelDiaMm), Math.max(pipeR * 2.6, 200));
      dimensionsAudit.valveOverallHeightMm = overall;
      dimensionsAudit.valveHandwheelDiaMm = wheel;

      if (cls.valveSubtype === "VALVE_CHECK") {
        const flowDir = String(props.flowDirection || "").toUpperCase() === "REVERSE" ? scale(dir, -1) : dir;
        const aLen = Math.min(lengthMm * 0.55, pipeR * 2.2);
        const aCtr = add(mid, scale(uAxis, bodyR * 1.55));
        const capPos = add(mid, scale(uAxis, bodyR * 1.05));
        primitives.push(mkCyl("CHECK_CAP", sub(capPos, scale(uAxis, pipeR * 0.25)), add(capPos, scale(uAxis, pipeR * 0.25)), pipeR * 0.65, "valve", "operator"));
        primitives.push({ kind: "arrow", role: "CHECK_FLOW_ARROW", spanRole: "operator", tipMm: roundVec3(add(aCtr, scale(flowDir, aLen * 0.5))), baseMm: roundVec3(sub(aCtr, scale(flowDir, aLen * 0.5))), dir: roundVec3(flowDir), lengthMm: roundNum(aLen, 4), stemRadiusMm: roundNum(Math.max(pipeR * 0.1, 4), 4), headRadiusMm: roundNum(Math.max(pipeR * 0.32, 10), 4), headLengthMm: roundNum(aLen * 0.38, 4), colorRole: "warning" });
      } else {
        const topReach = clamp(overall.value - pipeR * 1.2, pipeR * 2.4, Math.max(overall.value, pipeR * 5.5));
        const bonBase = add(mid, scale(uAxis, bodyR * 0.72));
        const bonMid = add(bonBase, scale(uAxis, clamp(topReach * 0.28, pipeR * 0.55, pipeR * 1.8)));
        const bonFlange = add(bonMid, scale(uAxis, clamp(pipeR * 0.18, 10, 26)));
        const stemTop = add(mid, scale(uAxis, topReach));
        primitives.push(
          mkCyl("VALVE_BONNET", bonBase, bonMid, pipeR * 0.58, "valve", "operator"),
          mkCyl("VALVE_BONNET_FLANGE", bonMid, bonFlange, pipeR * 0.82, "flange", "operator"),
          mkCyl("VALVE_STEM", bonFlange, stemTop, clamp(pipeR * 0.12, 6, 20), "flange_face", "operator")
        );
        if (cls.valveSubtype === "VALVE_PSV") {
          primitives.push(mkCyl("PSV_SPRING_DOME", stemTop, add(stemTop, scale(uAxis, pipeR * 1.1)), Math.max(pipeR * 0.78, 42), "warning", "operator"));
        } else if (cls.valveSubtype === "VALVE_CONTROL") {
          const yokeOff = pipeR * 0.42;
          primitives.push(
            mkCyl("YOKE_POST_1", add(bonFlange, scale(dir, yokeOff)), add(stemTop, scale(dir, yokeOff)), Math.max(pipeR * 0.08, 6), "flange", "operator"),
            mkCyl("YOKE_POST_2", sub(bonFlange, scale(dir, yokeOff)), sub(stemTop, scale(dir, yokeOff)), Math.max(pipeR * 0.08, 6), "flange", "operator"),
            mkCyl("CONTROL_ACTUATOR", sub(stemTop, scale(uAxis, pipeR * 0.18)), add(stemTop, scale(uAxis, pipeR * 0.85)), Math.max(pipeR * 1.15, 65), "warning", "operator")
          );
        } else if ((isBall || isBfly) && !positiveNumber(props.valveHandwheelDiaMm)) {
          primitives.push(mkCyl("VALVE_LEVER", stemTop, add(stemTop, scale(dir, Math.max(pipeR * 2.4, 180))), clamp(pipeR * 0.12, 7, 18), "warning", "operator"));
        } else {
          const wR = wheel.value * 0.5;
          primitives.push({ kind: "torus_ring", role: "VALVE_HANDWHEEL_RIM", spanRole: "operator", centerMm: roundVec3(stemTop), normalDir: roundVec3(uAxis), majorRadiusMm: roundNum(wR, 4), tubeRadiusMm: roundNum(clamp(wR * 0.12, 7, 16), 4), segments: 14, colorRole: "warning" });
          primitives.push(mkCyl("VALVE_WHEEL_HUB", sub(stemTop, scale(uAxis, pipeR * 0.08)), add(stemTop, scale(uAxis, pipeR * 0.14)), clamp(wR * 0.18, 12, 32), "bolt", "operator"));
          for (let sp = 0; sp < 5; sp += 1) {
            const ang = (Math.PI * 2 * sp) / 5;
            const edgePt = add(stemTop, add(scale(dir, wR * Math.cos(ang)), scale(vAxis, wR * Math.sin(ang))));
            primitives.push(mkCyl(`VALVE_WHEEL_SPOKE_${sp + 1}`, stemTop, edgePt, clamp(wR * 0.07, 4, 10), "warning", "operator"));
          }
        }
      }
    }
  } else if (cls.componentClass === "REDUCER") {
    const smallOd = positiveNumber(props.smallOdMm);
    const r0 = pipeR;
    const r1 = smallOd ? smallOd * 0.5 : pipeR * 0.75;
    const eccX = Number(props.offsetXMm ?? 0) || 0;
    const eccY = Number(props.offsetYMm ?? 0) || 0;
    const isEcc = Boolean(props.isEccentric) || Math.abs(eccX) > 1e-3 || Math.abs(eccY) > 1e-3 || /ECC/i.test(cls.joined);
    primitives.push(mkFrus("REDUCER_CONICAL_BODY", ep1, ep2, r0, r1, "fitting", "inline", 0, lengthMm, eccX, isEcc && eccX === 0 && eccY === 0 ? -(r0 - r1) : eccY));
  } else if (cls.componentClass === "OLET") {
    const topR = positiveNumber(props.branchOdMm ?? props.smallOdMm, pipeR * 1.44) * 0.5;
    primitives.push(mkFrus("OLET_SADDLE", ep1, ep2, Math.max(pipeR * 1.12, topR * 1.35), topR, "fitting", "branch"));
  } else {
    primitives.push(mkCyl(cls.componentClass === "RIGID" ? "RIGID_BODY" : "PIPE_BODY", ep1, ep2, pipeR, cls.componentClass === "RIGID" ? "rigid" : "pipe", "inline", 0, lengthMm));
  }

  const requiresInline = ["PIPE", "FLANGE", "VALVE", "REDUCER", "TEE", "RIGID"].includes(cls.componentClass);
  const spanContinuity = requiresInline
    ? validateComponentSpanContinuity(primitives, lengthMm)
    : { ok: true, coveredLengthMm: roundNum(lengthMm, 4), expectedLengthMm: roundNum(lengthMm, 4), gaps: [], overlaps: [] };

  return {
    schema: COMPONENT_GRAPHIC_PROTOCOL_SCHEMA,
    kind: "COMPONENT",
    id: String(component.id || `${cls.componentClass}_1`),
    componentClass: cls.componentClass,
    subtype: cls.valveSubtype || cls.flangeSubtype || cls.componentClass,
    endPrep: cls.endPrep,
    detailTier,
    ep1Mm: roundVec3(ep1),
    ep2Mm: roundVec3(ep2),
    dir: roundVec3(dir),
    operatorDir: roundVec3(uAxis),
    operatorDirSource: opInfo.source,
    lengthMm: roundNum(lengthMm, 4),
    odMm: roundNum(odMm, 4),
    dimensionsAudit,
    spanContinuity,
    primitives,
  };
}
