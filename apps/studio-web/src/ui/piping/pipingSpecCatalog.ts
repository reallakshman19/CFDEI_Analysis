import {
  ASME_B165_FLANGES,
  ASME_MATERIALS_DB,
  evaluateAsmeMaterialAtTemp,
  lookupAsmeB165Flange,
  type AsmeB165FlangeEntry,
  type AsmeFlangeClass,
  type AsmeMaterialFamily,
  type PipeScheduleInfo,
  type PipingNetworkSpec,
  type PipingSegmentSpec,
} from "@g3d/core-contracts";

export type ValveStyle = "gate" | "globe_control" | "ball" | "check";
export type ElbowRadiusType = "LR_1_5D" | "SR_1_0D";

export interface CatalogValveSpec {
  nps: string;
  ratingClass: AsmeFlangeClass;
  style: ValveStyle;
  faceToFaceMm: number;
  bodyOdMm: number;
  estMassKg: number;
  reference: string;
}

export interface CatalogElbowSpec {
  nps: string;
  type: ElbowRadiusType;
  radiusMm: number;
  reference: string;
}

export interface CatalogTeeSpec {
  runNps: string;
  branchNps: string;
  runTakeoutMm: number;
  branchTakeoutMm: number;
  reference: string;
}

export interface CatalogReducerSpec {
  majorNps: string;
  minorNps: string;
  lengthMm: number;
  reference: string;
}

export interface SpecAdequacyReport {
  ratingClass: AsmeFlangeClass;
  ratedPressureBar: number;
  operatingPressureBar: number;
  ratingOk: boolean;
  requiredWallMm: number;
  nominalWallMm: number;
  millWallMm: number;
  wallOk: boolean;
  allowableStressMpa: number;
  materialName: string;
  warnings: string[];
}

export const ASME_PIPE_SCHEDULES_CATALOG: ReadonlyArray<PipeScheduleInfo> = [
  { nps: "0.75", odMm: 26.7, wallsMm: { "10S": 2.11, "40": 2.87, STD: 2.87, "80": 3.91, "160": 5.56 } },
  { nps: "1", odMm: 33.4, wallsMm: { "10S": 2.77, "40": 3.38, STD: 3.38, "80": 4.55, "160": 6.35 } },
  { nps: "1.5", odMm: 48.3, wallsMm: { "10S": 2.77, "40": 3.68, STD: 3.68, "80": 5.08, "160": 7.14 } },
  { nps: "2", odMm: 60.3, wallsMm: { "10S": 2.77, "40": 3.91, STD: 3.91, "80": 5.54, XS: 5.54, "160": 8.74 } },
  { nps: "3", odMm: 88.9, wallsMm: { "10S": 3.05, "40": 5.49, STD: 5.49, "80": 7.62, XS: 7.62, "160": 11.13 } },
  { nps: "4", odMm: 114.3, wallsMm: { "10S": 3.05, "40": 6.02, STD: 6.02, "80": 8.56, XS: 8.56, "120": 11.13, "160": 13.49 } },
  { nps: "6", odMm: 168.3, wallsMm: { "10S": 3.40, "40": 7.11, STD: 7.11, "80": 10.97, XS: 10.97, "120": 14.27, "160": 18.26 } },
  { nps: "8", odMm: 219.1, wallsMm: { "10S": 3.76, "20": 6.35, "40": 8.18, STD: 8.18, "80": 12.70, XS: 12.70, "120": 18.26, "160": 23.01 } },
  { nps: "10", odMm: 273.1, wallsMm: { "10S": 4.19, "20": 6.35, "40": 9.27, STD: 9.27, "80": 15.09, XS: 12.70, "160": 28.58 } },
  { nps: "12", odMm: 323.9, wallsMm: { "10S": 4.57, "20": 6.35, STD: 9.53, "40": 10.31, XS: 12.70, "80": 17.48 } },
  { nps: "14", odMm: 355.6, wallsMm: { "10": 6.35, "20": 7.92, STD: 9.53, "40": 11.13, XS: 12.70, "80": 19.05 } },
  { nps: "16", odMm: 406.4, wallsMm: { "10S": 4.78, "20": 7.92, STD: 9.53, "40": 12.70, XS: 12.70, "80": 21.44 } },
  { nps: "18", odMm: 457.2, wallsMm: { "10": 6.35, "20": 7.92, STD: 9.53, "40": 14.27, XS: 12.70, "80": 23.83 } },
  { nps: "20", odMm: 508.0, wallsMm: { "10S": 5.54, "20": 9.53, STD: 9.53, "40": 15.09, XS: 12.70, "80": 26.19 } },
  { nps: "24", odMm: 609.6, wallsMm: { "10S": 6.35, "20": 9.53, STD: 9.53, "40": 17.48, XS: 12.70, "80": 30.96 } },
];

// ASME B16.10 Raised-Face Gate & Ball Face-to-Face (mm) by NPS and Class [150, 300, 600, 900]
const B1610_GATE_MM: Record<string, [number, number, number, number]> = {
  "0.75": [117, 152, 190, 229],
  "1": [127, 165, 216, 254],
  "1.5": [165, 190, 241, 305],
  "2": [178, 216, 292, 368],
  "3": [203, 283, 356, 381],
  "4": [229, 305, 432, 457],
  "6": [267, 403, 559, 610],
  "8": [292, 419, 660, 737],
  "10": [330, 457, 787, 838],
  "12": [356, 502, 838, 965],
  "16": [406, 838, 991, 1130],
  "20": [457, 991, 1194, 1321],
  "24": [508, 1143, 1397, 1549],
};

// ASME B16.10 / ISA-75.08 Raised-Face Globe & Control Valve Face-to-Face (mm)
const B1610_GLOBE_MM: Record<string, [number, number, number, number]> = {
  "0.75": [117, 178, 190, 229],
  "1": [127, 203, 216, 254],
  "1.5": [165, 229, 241, 305],
  "2": [203, 267, 292, 368],
  "3": [241, 318, 356, 381],
  "4": [292, 356, 432, 457],
  "6": [406, 444, 559, 610],
  "8": [495, 559, 660, 737],
  "10": [622, 622, 787, 838],
  "12": [698, 711, 838, 965],
  "16": [914, 991, 1092, 1219],
  "20": [978, 1118, 1245, 1372],
  "24": [1295, 1346, 1448, 1575],
};

// ASME B16.9 Tees C=M (mm) and Concentric Reducers H (mm)
const B169_TEE_CM_MM: Record<string, number> = {
  "0.75": 28, "1": 38, "1.5": 57, "2": 64, "3": 86, "4": 105, "6": 143,
  "8": 178, "10": 216, "12": 254, "16": 305, "20": 381, "24": 432,
};

const B169_REDUCER_H_MM: Record<string, number> = {
  "0.75": 38, "1": 51, "1.5": 64, "2": 76, "3": 89, "4": 102, "6": 140,
  "8": 152, "10": 178, "12": 203, "16": 356, "20": 508, "24": 508,
};

// ASME B16.5 Group 1.1 Carbon Steel & Group 2.2 Stainless Steel P-T Ratings (bar)
const PT_CURVES: Record<"group_1_1" | "group_2_2", Record<AsmeFlangeClass, ReadonlyArray<[number, number]>>> = {
  group_1_1: {
    150: [[-29, 19.6], [38, 19.6], [100, 17.7], [200, 13.8], [300, 10.2], [400, 6.5], [425, 5.5]],
    300: [[-29, 51.1], [38, 51.1], [100, 46.6], [200, 43.8], [300, 39.8], [400, 34.7], [425, 28.8]],
    600: [[-29, 102.1], [38, 102.1], [100, 93.2], [200, 87.6], [300, 79.6], [400, 69.4], [425, 57.5]],
    900: [[-29, 153.2], [38, 153.2], [100, 139.8], [200, 131.4], [300, 119.4], [400, 104.2], [425, 86.3]],
  },
  group_2_2: {
    150: [[-29, 19.0], [38, 19.0], [100, 16.2], [200, 13.7], [300, 10.2], [400, 6.5], [500, 2.8]],
    300: [[-29, 49.6], [38, 49.6], [100, 42.2], [200, 35.7], [300, 31.6], [400, 29.4], [500, 28.2]],
    600: [[-29, 99.3], [38, 99.3], [100, 84.4], [200, 71.3], [300, 63.2], [400, 58.9], [500, 56.5]],
    900: [[-29, 148.9], [38, 148.9], [100, 126.6], [200, 107.0], [300, 94.8], [400, 88.3], [500, 84.7]],
  },
};

export function matchCatalogNps(odMm: number, npsLabel?: string, schedules: readonly PipeScheduleInfo[] = ASME_PIPE_SCHEDULES_CATALOG): string {
  const cleaned = npsLabel?.replace(/[^0-9.]/g, "");
  if (cleaned && schedules.some((s) => s.nps === cleaned)) return cleaned;
  let best = schedules[0];
  let bestDiff = Infinity;
  for (const s of schedules) {
    const d = Math.abs(s.odMm - odMm);
    if (d < bestDiff) { bestDiff = d; best = s; }
  }
  return best?.nps ?? "10";
}

export function lookupPipeCatalogSection(nps: string, schedule: string, schedules: readonly PipeScheduleInfo[] = ASME_PIPE_SCHEDULES_CATALOG) {
  const cleanNps = nps.replace(/[^0-9.]/g, "");
  const cleanSch = schedule.replace(/^sch\s*/i, "").trim().toUpperCase();
  const row = schedules.find((r) => r.nps === cleanNps);
  const wallMm = row?.wallsMm[cleanSch];
  if (!row || !wallMm) return null;
  return { nps: row.nps, npsLabel: `${row.nps}"`, schedule: cleanSch, outerDiameterMm: row.odMm, wallThicknessMm: wallMm, sectionSource: `ASME B36.10M ${row.nps}" Sch ${cleanSch}` };
}

export function lookupCatalogFlange(nps: string, ratingClass: AsmeFlangeClass): AsmeB165FlangeEntry {
  const clean = nps.replace(/[^0-9.]/g, "");
  const direct = lookupAsmeB165Flange(clean, ratingClass);
  if (direct) return direct;
  const n = Math.max(0.75, Number(clean) || 2);
  const od = ASME_PIPE_SCHEDULES_CATALOG.find((s) => s.nps === clean)?.odMm ?? n * 25.4;
  const factor = ratingClass === 150 ? 1.85 : ratingClass === 300 ? 2.05 : ratingClass === 600 ? 2.3 : 2.55;
  const flangeOdMm = Math.round(Math.max(od + 48, od * factor));
  const thickness = Math.round((ratingClass === 150 ? 14 : ratingClass === 300 ? 19 : ratingClass === 600 ? 24 : 29) + n * 4);
  return {
    nps: clean, ratingClass, boreIdMm: Math.round((od - 7) * 10) / 10, flangeOdMm,
    raisedFaceOdMm: Math.round(od + 22), boltCircleMm: Math.round(flangeOdMm - 32),
    flangeThicknessMm: thickness, numBolts: n <= 1.5 ? 4 : 8,
    studNomDiamMm: n <= 1.5 ? 12.7 : 15.88, studTensileAreaMm2: n <= 1.5 ? 92 : 146,
    coldRatingBar: PT_CURVES.group_1_1[ratingClass][0][1],
  };
}

export function lookupAsmeB1610Valve(nps: string, ratingClass: AsmeFlangeClass, style: ValveStyle = "globe_control"): CatalogValveSpec {
  const clean = matchCatalogNps(273.1, nps);
  const idx = ratingClass === 150 ? 0 : ratingClass === 300 ? 1 : ratingClass === 600 ? 2 : 3;
  const baseRow = (style === "globe_control" || style === "check" ? B1610_GLOBE_MM[clean] : B1610_GATE_MM[clean]) ?? [330, 457, 787, 838];
  const f2f = style === "check" ? Math.round(baseRow[idx] * 0.96) : baseRow[idx];
  const flg = lookupCatalogFlange(clean, ratingClass);
  const pipeOd = ASME_PIPE_SCHEDULES_CATALOG.find((s) => s.nps === clean)?.odMm ?? flg.boreIdMm + 18;
  const bodyOdMm = style === "globe_control" ? Math.round(flg.flangeOdMm * 0.95) : Math.max(Math.round(pipeOd * 1.35), flg.raisedFaceOdMm);
  const styleLabel = style === "globe_control" ? "Globe/Control" : style === "gate" ? "Gate" : style === "ball" ? "Ball" : "Check";
  const estMassKg = Math.round(((pipeOd / 100) ** 2) * (f2f / 100) * (ratingClass === 150 ? 2.4 : ratingClass === 300 ? 3.2 : 4.6));
  return {
    nps: clean, ratingClass, style, faceToFaceMm: f2f, bodyOdMm, estMassKg,
    reference: `ASME B16.10 Class ${ratingClass}# ${styleLabel} (${clean}")`,
  };
}

export function lookupAsmeB169Elbow(nps: string, type: ElbowRadiusType = "LR_1_5D"): CatalogElbowSpec {
  const clean = matchCatalogNps(273.1, nps);
  const mult = type === "LR_1_5D" ? 1.5 : 1.0;
  const radiusMm = Math.round(Number(clean) * 25.4 * mult);
  return {
    nps: clean, type, radiusMm,
    reference: `ASME B16.9 ${type === "LR_1_5D" ? "1.5D LR" : "1.0D SR"} Elbow (${clean}")`,
  };
}

export function lookupAsmeB169Tee(runNps: string, branchNps = runNps): CatalogTeeSpec {
  const r = matchCatalogNps(273.1, runNps);
  const b = matchCatalogNps(273.1, branchNps);
  const runTakeoutMm = B169_TEE_CM_MM[r] ?? Math.round(Number(r) * 22);
  const branchTakeoutMm = Math.round(((B169_TEE_CM_MM[r] ?? 150) + (B169_TEE_CM_MM[b] ?? 150)) / 2);
  return { runNps: r, branchNps: b, runTakeoutMm, branchTakeoutMm, reference: `ASME B16.9 ${r}"x${b}" Tee` };
}

export function lookupAsmeB169Reducer(majorNps: string, minorNps: string): CatalogReducerSpec {
  const maj = matchCatalogNps(273.1, majorNps);
  const min = matchCatalogNps(168.3, minorNps);
  const big = Number(maj) >= Number(min) ? maj : min;
  const lengthMm = B169_REDUCER_H_MM[big] ?? Math.round(Number(big) * 18);
  return { majorNps: maj, minorNps: min, lengthMm, reference: `ASME B16.9 ${maj}"x${min}" Reducer` };
}

export function evaluateAsmePtRating(ratingClass: AsmeFlangeClass, family: AsmeMaterialFamily, tempC: number): number {
  const grp = family === "stainless_304_316" || family === "duplex" ? "group_2_2" : "group_1_1";
  const pts = PT_CURVES[grp][ratingClass];
  if (tempC <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i += 1) {
    if (tempC <= pts[i][0]) {
      const [t0, p0] = pts[i - 1];
      const [t1, p1] = pts[i];
      return Number((p0 + ((tempC - t0) / (t1 - t0)) * (p1 - p0)).toFixed(2));
    }
  }
  return pts[pts.length - 1][1];
}

export function inferRatingClass(pressureBar: number, family: AsmeMaterialFamily = "carbon_steel", tempC = 50): AsmeFlangeClass {
  for (const c of [150, 300, 600, 900] as const) {
    if (pressureBar <= evaluateAsmePtRating(c, family, tempC)) return c;
  }
  return 900;
}

export function checkSpecAdequacy(
  seg: PipingSegmentSpec,
  lineClass?: PipingNetworkSpec["lineClass"],
  materialId = lineClass?.grade ?? "SA_106_B",
  designTempC = lineClass?.tempC ?? 50
): SpecAdequacyReport {
  const mat = evaluateAsmeMaterialAtTemp(materialId, designTempC);
  const opBar = Math.max(0, (lineClass?.designPressureBar ?? seg.operatingPressurePa / 1e5));
  const ratingClass = lineClass?.ratingClass ?? inferRatingClass(opBar, mat.grade.family, designTempC);
  const ratedBar = evaluateAsmePtRating(ratingClass, mat.grade.family, designTempC);
  const ratingOk = opBar <= ratedBar + 1e-6;
  // ASME B31.3 §304.1.2 straight pipe pressure wall: t = P*D / (2*(S*E + P*Y)), E=1.0 seamless, Y=0.4
  const pMpa = opBar * 0.1;
  const sMpa = mat.b313HotShPa / 1e6;
  const reqWall = (pMpa * seg.outerDiameterMm) / Math.max(1e-3, 2 * (sMpa * 1.0 + pMpa * 0.4));
  const millWall = seg.wallThicknessMm * 0.875;
  const wallOk = millWall >= reqWall;
  const warnings: string[] = [];
  if (!ratingOk) warnings.push(`Operating ${opBar.toFixed(1)} bar exceeds Class ${ratingClass}# limit (${ratedBar.toFixed(1)} bar at ${designTempC}°C)`);
  if (!wallOk) warnings.push(`Mill wall ${millWall.toFixed(2)} mm < ASME B31.3 required ${reqWall.toFixed(2)} mm`);
  return {
    ratingClass, ratedPressureBar: ratedBar, operatingPressureBar: opBar, ratingOk,
    requiredWallMm: Number(reqWall.toFixed(2)), nominalWallMm: seg.wallThicknessMm, millWallMm: Number(millWall.toFixed(2)),
    wallOk, allowableStressMpa: Number(sMpa.toFixed(1)), materialName: mat.grade.specName, warnings,
  };
}

export { ASME_B165_FLANGES, ASME_MATERIALS_DB };
