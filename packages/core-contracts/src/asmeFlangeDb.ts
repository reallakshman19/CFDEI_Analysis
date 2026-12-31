import type { BoltedFlangeSubmodelSpec } from "./contactMpcContracts";

export type AsmeFlangeClass = 150 | 300 | 600 | 900;

export interface AsmeB165FlangeEntry {
  nps: string;
  ratingClass: AsmeFlangeClass;
  /** Standard bore ID (mm, Sch 40/STD reference) */
  boreIdMm: number;
  /** Flange outer diameter O (mm) */
  flangeOdMm: number;
  /** Raised-face outer diameter R (mm) */
  raisedFaceOdMm: number;
  /** Bolt circle diameter W (mm) */
  boltCircleMm: number;
  /** Minimum flange thickness tf (mm) */
  flangeThicknessMm: number;
  numBolts: number;
  /** Nominal stud diameter (mm, e.g. 19.05 = 3/4", 22.23 = 7/8", 25.4 = 1", 28.58 = 1-1/8", 31.75 = 1-1/4") */
  studNomDiamMm: number;
  /** ASME B1.1 tensile stress area per stud A_s (mm^2) */
  studTensileAreaMm2: number;
  /** Ambient (38 C) carbon-steel Group 1.1 max pressure rating (bar) */
  coldRatingBar: number;
}

export interface AsmePcc1BoltAssemblySummary {
  entry: AsmeB165FlangeEntry;
  targetBoltStressMpa: number;
  preloadPerBoltKn: number;
  totalBoltLoadKn: number;
  boltAxialStiffnessMnM: number;
  recommendedTorqueNm: number;
  gasketAreaMm2: number;
  initialGasketStressMpa: number;
}

/**
 * Standard ASME B16.5 Raised-Face Weld-Neck (RFWN) flange geometry & SA-193 B7 stud sizes.
 * Dimensions in millimeters per ASME B16.5 Tables 8, 11, 14, 17.
 */
export const ASME_B165_FLANGES: ReadonlyArray<AsmeB165FlangeEntry> = [
  // Class 150 (cold rating ~19.6 bar)
  { nps: "4",  ratingClass: 150, boreIdMm: 102.3, flangeOdMm: 229, raisedFaceOdMm: 157.2, boltCircleMm: 190.5, flangeThicknessMm: 23.9, numBolts: 8,  studNomDiamMm: 15.88, studTensileAreaMm2: 146,  coldRatingBar: 19.6 },
  { nps: "6",  ratingClass: 150, boreIdMm: 154.1, flangeOdMm: 279, raisedFaceOdMm: 215.9, boltCircleMm: 241.3, flangeThicknessMm: 25.4, numBolts: 8,  studNomDiamMm: 19.05, studTensileAreaMm2: 215,  coldRatingBar: 19.6 },
  { nps: "8",  ratingClass: 150, boreIdMm: 202.7, flangeOdMm: 343, raisedFaceOdMm: 269.9, boltCircleMm: 298.5, flangeThicknessMm: 28.4, numBolts: 8,  studNomDiamMm: 19.05, studTensileAreaMm2: 215,  coldRatingBar: 19.6 },
  { nps: "10", ratingClass: 150, boreIdMm: 254.5, flangeOdMm: 406, raisedFaceOdMm: 323.8, boltCircleMm: 362.0, flangeThicknessMm: 30.2, numBolts: 12, studNomDiamMm: 22.23, studTensileAreaMm2: 298,  coldRatingBar: 19.6 },
  { nps: "12", ratingClass: 150, boreIdMm: 303.2, flangeOdMm: 483, raisedFaceOdMm: 381.0, boltCircleMm: 431.8, flangeThicknessMm: 31.8, numBolts: 12, studNomDiamMm: 22.23, studTensileAreaMm2: 298,  coldRatingBar: 19.6 },
  { nps: "16", ratingClass: 150, boreIdMm: 381.0, flangeOdMm: 597, raisedFaceOdMm: 469.9, boltCircleMm: 539.8, flangeThicknessMm: 36.6, numBolts: 16, studNomDiamMm: 25.40, studTensileAreaMm2: 391,  coldRatingBar: 19.6 },
  { nps: "20", ratingClass: 150, boreIdMm: 477.8, flangeOdMm: 698, raisedFaceOdMm: 584.2, boltCircleMm: 635.0, flangeThicknessMm: 42.9, numBolts: 20, studNomDiamMm: 28.58, studTensileAreaMm2: 510,  coldRatingBar: 19.6 },
  { nps: "24", ratingClass: 150, boreIdMm: 574.6, flangeOdMm: 813, raisedFaceOdMm: 692.2, boltCircleMm: 749.3, flangeThicknessMm: 47.8, numBolts: 20, studNomDiamMm: 31.75, studTensileAreaMm2: 645,  coldRatingBar: 19.6 },

  // Class 300 (cold rating ~51.1 bar)
  { nps: "4",  ratingClass: 300, boreIdMm: 102.3, flangeOdMm: 254, raisedFaceOdMm: 157.2, boltCircleMm: 200.2, flangeThicknessMm: 31.8, numBolts: 8,  studNomDiamMm: 19.05, studTensileAreaMm2: 215,  coldRatingBar: 51.1 },
  { nps: "6",  ratingClass: 300, boreIdMm: 154.1, flangeOdMm: 318, raisedFaceOdMm: 215.9, boltCircleMm: 269.9, flangeThicknessMm: 36.6, numBolts: 12, studNomDiamMm: 19.05, studTensileAreaMm2: 215,  coldRatingBar: 51.1 },
  { nps: "8",  ratingClass: 300, boreIdMm: 202.7, flangeOdMm: 381, raisedFaceOdMm: 269.9, boltCircleMm: 330.2, flangeThicknessMm: 41.1, numBolts: 12, studNomDiamMm: 22.23, studTensileAreaMm2: 298,  coldRatingBar: 51.1 },
  { nps: "10", ratingClass: 300, boreIdMm: 254.5, flangeOdMm: 445, raisedFaceOdMm: 323.8, boltCircleMm: 387.4, flangeThicknessMm: 47.8, numBolts: 16, studNomDiamMm: 25.40, studTensileAreaMm2: 391,  coldRatingBar: 51.1 },
  { nps: "12", ratingClass: 300, boreIdMm: 303.2, flangeOdMm: 521, raisedFaceOdMm: 381.0, boltCircleMm: 450.8, flangeThicknessMm: 50.8, numBolts: 16, studNomDiamMm: 28.58, studTensileAreaMm2: 510,  coldRatingBar: 51.1 },
  { nps: "16", ratingClass: 300, boreIdMm: 381.0, flangeOdMm: 648, raisedFaceOdMm: 469.9, boltCircleMm: 571.5, flangeThicknessMm: 57.2, numBolts: 20, studNomDiamMm: 31.75, studTensileAreaMm2: 645,  coldRatingBar: 51.1 },
  { nps: "20", ratingClass: 300, boreIdMm: 477.8, flangeOdMm: 775, raisedFaceOdMm: 584.2, boltCircleMm: 685.8, flangeThicknessMm: 63.5, numBolts: 24, studNomDiamMm: 31.75, studTensileAreaMm2: 645,  coldRatingBar: 51.1 },
  { nps: "24", ratingClass: 300, boreIdMm: 574.6, flangeOdMm: 914, raisedFaceOdMm: 692.2, boltCircleMm: 812.8, flangeThicknessMm: 69.9, numBolts: 24, studNomDiamMm: 38.10, studTensileAreaMm2: 963,  coldRatingBar: 51.1 },

  // Class 600 (cold rating ~102.1 bar)
  { nps: "4",  ratingClass: 600, boreIdMm: 97.2,  flangeOdMm: 273, raisedFaceOdMm: 157.2, boltCircleMm: 215.9, flangeThicknessMm: 38.1, numBolts: 8,  studNomDiamMm: 22.23, studTensileAreaMm2: 298,  coldRatingBar: 102.1 },
  { nps: "6",  ratingClass: 600, boreIdMm: 146.3, flangeOdMm: 356, raisedFaceOdMm: 215.9, boltCircleMm: 292.1, flangeThicknessMm: 47.8, numBolts: 12, studNomDiamMm: 25.40, studTensileAreaMm2: 391,  coldRatingBar: 102.1 },
  { nps: "8",  ratingClass: 600, boreIdMm: 193.7, flangeOdMm: 419, raisedFaceOdMm: 269.9, boltCircleMm: 349.2, flangeThicknessMm: 55.6, numBolts: 12, studNomDiamMm: 28.58, studTensileAreaMm2: 510,  coldRatingBar: 102.1 },
  { nps: "10", ratingClass: 600, boreIdMm: 242.9, flangeOdMm: 508, raisedFaceOdMm: 323.8, boltCircleMm: 431.8, flangeThicknessMm: 63.5, numBolts: 16, studNomDiamMm: 31.75, studTensileAreaMm2: 645,  coldRatingBar: 102.1 },
  { nps: "12", ratingClass: 600, boreIdMm: 288.9, flangeOdMm: 559, raisedFaceOdMm: 381.0, boltCircleMm: 489.0, flangeThicknessMm: 66.5, numBolts: 20, studNomDiamMm: 31.75, studTensileAreaMm2: 645,  coldRatingBar: 102.1 },
  { nps: "16", ratingClass: 600, boreIdMm: 363.5, flangeOdMm: 686, raisedFaceOdMm: 469.9, boltCircleMm: 603.2, flangeThicknessMm: 76.2, numBolts: 20, studNomDiamMm: 38.10, studTensileAreaMm2: 963,  coldRatingBar: 102.1 },
  { nps: "20", ratingClass: 600, boreIdMm: 455.6, flangeOdMm: 813, raisedFaceOdMm: 584.2, boltCircleMm: 723.9, flangeThicknessMm: 88.9, numBolts: 24, studNomDiamMm: 41.28, studTensileAreaMm2: 1148, coldRatingBar: 102.1 },
  { nps: "24", ratingClass: 600, boreIdMm: 547.7, flangeOdMm: 940, raisedFaceOdMm: 692.2, boltCircleMm: 838.2, flangeThicknessMm: 101.6, numBolts: 24, studNomDiamMm: 47.63, studTensileAreaMm2: 1561, coldRatingBar: 102.1 },

  // Class 900 (cold rating ~153.2 bar)
  { nps: "4",  ratingClass: 900, boreIdMm: 97.2,  flangeOdMm: 292, raisedFaceOdMm: 157.2, boltCircleMm: 235.0, flangeThicknessMm: 44.5, numBolts: 8,  studNomDiamMm: 28.58, studTensileAreaMm2: 510,  coldRatingBar: 153.2 },
  { nps: "6",  ratingClass: 900, boreIdMm: 146.3, flangeOdMm: 381, raisedFaceOdMm: 215.9, boltCircleMm: 317.5, flangeThicknessMm: 55.6, numBolts: 12, studNomDiamMm: 28.58, studTensileAreaMm2: 510,  coldRatingBar: 153.2 },
  { nps: "8",  ratingClass: 900, boreIdMm: 193.7, flangeOdMm: 470, raisedFaceOdMm: 269.9, boltCircleMm: 393.7, flangeThicknessMm: 63.5, numBolts: 12, studNomDiamMm: 34.93, studTensileAreaMm2: 795,  coldRatingBar: 153.2 },
  { nps: "10", ratingClass: 900, boreIdMm: 242.9, flangeOdMm: 546, raisedFaceOdMm: 323.8, boltCircleMm: 469.9, flangeThicknessMm: 69.9, numBolts: 16, studNomDiamMm: 34.93, studTensileAreaMm2: 795,  coldRatingBar: 153.2 },
  { nps: "12", ratingClass: 900, boreIdMm: 288.9, flangeOdMm: 610, raisedFaceOdMm: 381.0, boltCircleMm: 533.4, flangeThicknessMm: 79.2, numBolts: 20, studNomDiamMm: 34.93, studTensileAreaMm2: 795,  coldRatingBar: 153.2 },
  { nps: "16", ratingClass: 900, boreIdMm: 363.5, flangeOdMm: 705, raisedFaceOdMm: 469.9, boltCircleMm: 616.0, flangeThicknessMm: 88.9, numBolts: 20, studNomDiamMm: 41.28, studTensileAreaMm2: 1148, coldRatingBar: 153.2 },
];

export function lookupAsmeB165Flange(
  nps: string,
  ratingClass: AsmeFlangeClass
): AsmeB165FlangeEntry | undefined {
  const cleanNps = nps.replace(/[^0-9.]/g, "");
  return ASME_B165_FLANGES.find((f) => f.nps === cleanNps && f.ratingClass === ratingClass);
}

/**
 * Evaluates ASME PCC-1 bolt assembly preload, stud stiffness (E*As / L_grip),
 * and lubricated nut-factor torque T = K * D * F_pre (default K = 0.17 for MoS2-lubed SA-193 B7).
 */
export function evaluateAsmePcc1BoltAssembly(
  entry: AsmeB165FlangeEntry,
  targetBoltStressMpa = 345.0,
  nutFactorK = 0.17
): AsmePcc1BoltAssemblySummary {
  const aStudM2 = entry.studTensileAreaMm2 * 1e-6;
  const fPreN = targetBoltStressMpa * 1e6 * aStudM2;
  // Half-joint effective grip length for 1-flange symmetry model = flangeThickness + 0.5*gasket (2.2 mm) + 0.4*D_stud
  const lHalfGripM = (entry.flangeThicknessMm + 2.2 + 0.4 * entry.studNomDiamMm) * 0.001;
  const kBoltNm = (205e9 * aStudM2) / Math.max(0.015, lHalfGripM);
  const torqueNm = nutFactorK * (entry.studNomDiamMm * 0.001) * fPreN;

  const rIn = 0.5 * entry.boreIdMm;
  const rRf = 0.5 * entry.raisedFaceOdMm;
  const gaskAreaMm2 = Math.PI * (rRf * rRf - rIn * rIn);
  const initGaskMpa = (fPreN * entry.numBolts) / Math.max(1e-6, gaskAreaMm2 * 1e-6) / 1e6;

  return {
    entry,
    targetBoltStressMpa,
    preloadPerBoltKn: Number((fPreN / 1000).toFixed(2)),
    totalBoltLoadKn: Number(((fPreN * entry.numBolts) / 1000).toFixed(1)),
    boltAxialStiffnessMnM: Number((kBoltNm / 1e6).toFixed(1)),
    recommendedTorqueNm: Number(torqueNm.toFixed(1)),
    gasketAreaMm2: Number(gaskAreaMm2.toFixed(0)),
    initialGasketStressMpa: Number(initGaskMpa.toFixed(1)),
  };
}

/** Converts an ASME B16.5 table entry directly into a V2.4 3D Tet10 BoltedFlangeSubmodelSpec. */
export function buildBoltedFlangeSpecFromAsmeB165(
  entry: AsmeB165FlangeEntry,
  operatingPressurePa: number,
  targetBoltStressMpa = 345.0,
  externalAxialTensionN = 0
): BoltedFlangeSubmodelSpec {
  const pcc1 = evaluateAsmePcc1BoltAssembly(entry, targetBoltStressMpa);
  // ASME Sec. VIII Div. 1 spiral-wound gasket m = 3.0 -> min seating stress >= max(20 MPa, 3 * P_op)
  const minSeatingMpa = Math.max(20.0, 3.0 * (operatingPressurePa / 1e6));
  return {
    innerRadiusM: Number((entry.boreIdMm * 0.0005).toFixed(4)),
    outerRadiusM: Number((entry.flangeOdMm * 0.0005).toFixed(4)),
    gasketOuterRadiusM: Number((entry.raisedFaceOdMm * 0.0005).toFixed(4)),
    boltCircleRadiusM: Number((entry.boltCircleMm * 0.0005).toFixed(4)),
    flangeThicknessM: Number((entry.flangeThicknessMm * 0.001).toFixed(4)),
    numBolts: entry.numBolts,
    boltPreloadN: Math.round(pcc1.preloadPerBoltKn * 1000),
    boltStiffnessNm: Math.round(pcc1.boltAxialStiffnessMnM * 1e6),
    gasketStiffnessNm3: 2.2e10, // Spiral-wound stainless + graphite filler
    internalPressurePa: operatingPressurePa,
    externalAxialTensionN,
    minGasketSeatingMpa: Number(minSeatingMpa.toFixed(1)),
  };
}
