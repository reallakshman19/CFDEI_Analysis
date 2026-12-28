import type { Vec3 } from "./math3d";

export type EquipmentNozzleStandard = "API_610" | "API_617" | "NEMA_SM23";

export interface Api610Table5Row {
  nps: string;
  npsInches: number;
  /** Allowable component forces (N) per API 610 11th/12th Ed. Table 5 (top/end nozzle baseline) */
  fxAllowN: number;
  fyAllowN: number;
  fzAllowN: number;
  frAllowN: number;
  /** Allowable component moments (N*m) per API 610 Table 5 */
  mxAllowNm: number;
  myAllowNm: number;
  mzAllowNm: number;
  mrAllowNm: number;
}

/** Standard API 610 Table 5 SI allowable nozzle loads (N and N*m) for centrifugal pump nozzles. */
export const API_610_TABLE_5: ReadonlyArray<Api610Table5Row> = [
  { nps: "2",  npsInches: 2,  fxAllowN: 710,   fyAllowN: 890,   fzAllowN: 580,   frAllowN: 1280,  mxAllowNm: 460,  myAllowNm: 230,  mzAllowNm: 350,  mrAllowNm: 620 },
  { nps: "3",  npsInches: 3,  fxAllowN: 1070,  fyAllowN: 1330,  fzAllowN: 890,   frAllowN: 1930,  mxAllowNm: 950,  myAllowNm: 470,  mzAllowNm: 720,  mrAllowNm: 1280 },
  { nps: "4",  npsInches: 4,  fxAllowN: 1420,  fyAllowN: 1780,  fzAllowN: 1160,  frAllowN: 2560,  mxAllowNm: 1330, myAllowNm: 680,  mzAllowNm: 1000, mrAllowNm: 1800 },
  { nps: "6",  npsInches: 6,  fxAllowN: 2490,  fyAllowN: 3110,  fzAllowN: 2050,  frAllowN: 4480,  mxAllowNm: 2300, myAllowNm: 1180, mzAllowNm: 1760, mrAllowNm: 3130 },
  { nps: "8",  npsInches: 8,  fxAllowN: 3780,  fyAllowN: 4890,  fzAllowN: 3110,  frAllowN: 6910,  mxAllowNm: 3530, myAllowNm: 1760, mzAllowNm: 2580, mrAllowNm: 4710 },
  { nps: "10", npsInches: 10, fxAllowN: 5340,  fyAllowN: 6670,  fzAllowN: 4450,  frAllowN: 9630,  mxAllowNm: 5020, myAllowNm: 2440, mzAllowNm: 3800, mrAllowNm: 6750 },
  { nps: "12", npsInches: 12, fxAllowN: 6670,  fyAllowN: 8010,  fzAllowN: 5340,  frAllowN: 11710, mxAllowNm: 6100, myAllowNm: 2980, mzAllowNm: 4610, mrAllowNm: 8210 },
  { nps: "14", npsInches: 14, fxAllowN: 7120,  fyAllowN: 8900,  fzAllowN: 5780,  frAllowN: 12800, mxAllowNm: 6370, myAllowNm: 3120, mzAllowNm: 4750, mrAllowNm: 8540 },
  { nps: "16", npsInches: 16, fxAllowN: 8450,  fyAllowN: 10230, fzAllowN: 6670,  frAllowN: 14850, mxAllowNm: 7320, myAllowNm: 3660, mzAllowNm: 5420, mrAllowNm: 9820 },
];

export interface NozzleQualificationResult {
  standard: EquipmentNozzleStandard;
  nps: string;
  appliedForceN: Vec3;
  appliedMomentNm: Vec3;
  resultantForceN: number;
  resultantMomentNm: number;
  allowableForceN: number;
  allowableMomentNm: number;
  /** Governing utilization ratio (<= 1.0 passes; API 610 Annex F 2x interaction is normalized by / 2.0) */
  utilizationRatio: number;
  passes: boolean;
  clauseNote: string;
}

export function lookupApi610Nozzle(nps: string): Api610Table5Row {
  const clean = nps.replace(/[^0-9.]/g, "");
  return API_610_TABLE_5.find((r) => r.nps === clean) ?? API_610_TABLE_5[4]; // default 8"
}

/**
 * Evaluates 6-DOF piping anchor reactions [Fx, Fy, Fz] (N) & [Mx, My, Mz] (N*m) against:
 * - API 610 Table 5 + Annex F 2x interaction: (F_R / F_R,allow) + (M_R / M_R,allow) <= 2.0 (component max <= 2.0x Table 5)
 * - NEMA SM23 Steam Turbine: 3*F_R_lbf + M_R_ftlbf <= 500 * D_e_in
 * - API 617 Centrifugal Compressor: 1.85 * NEMA SM23 allowable
 */
export function evaluateEquipmentNozzleLoad(
  standard: EquipmentNozzleStandard,
  nps: string,
  forceN: Vec3,
  momentNm: Vec3
): NozzleQualificationResult {
  const row = lookupApi610Nozzle(nps);
  const fR = Math.hypot(forceN[0], forceN[1], forceN[2]);
  const mR = Math.hypot(momentNm[0], momentNm[1], momentNm[2]);

  if (standard === "API_610") {
    // API 610 Annex F allows up to 2x Table 5 individual components provided F_R/F_R5 + M_R/M_R5 <= 2.0
    const compRatios = [
      Math.abs(forceN[0]) / (2 * row.fxAllowN),
      Math.abs(forceN[1]) / (2 * row.fyAllowN),
      Math.abs(forceN[2]) / (2 * row.fzAllowN),
      Math.abs(momentNm[0]) / (2 * row.mxAllowNm),
      Math.abs(momentNm[1]) / (2 * row.myAllowNm),
      Math.abs(momentNm[2]) / (2 * row.mzAllowNm),
    ];
    const annexFInteraction = (fR / row.frAllowN + mR / row.mrAllowNm) / 2.0;
    const util = Math.max(annexFInteraction, ...compRatios);
    return {
      standard,
      nps: row.nps,
      appliedForceN: forceN,
      appliedMomentNm: momentNm,
      resultantForceN: fR,
      resultantMomentNm: mR,
      allowableForceN: row.frAllowN,
      allowableMomentNm: row.mrAllowNm,
      utilizationRatio: Number(util.toFixed(3)),
      passes: util <= 1.0,
      clauseNote: `API 610 Table 5 (${row.nps}") Annex F: (F_R/${row.frAllowN} + M_R/${row.mrAllowNm}) = ${(annexFInteraction * 2).toFixed(2)} <= 2.00`,
    };
  }

  // NEMA SM23 & API 617 (1.85x NEMA SM23):
  // Effective nozzle diameter D_e = NPS for <= 8", else (16 + NPS) / 3 inches
  const dIn = row.npsInches <= 8 ? row.npsInches : (16 + row.npsInches) / 3;
  const multiplier = standard === "API_617" ? 1.85 : 1.0;
  const limitLbfEq = 500 * dIn * multiplier;

  const fLbf = fR / 4.4482216152605;
  const mFtLbf = mR / 1.3558179483314;
  const combinedLbfEq = 3 * fLbf + mFtLbf;
  const util = combinedLbfEq / Math.max(1, limitLbfEq);

  // Equivalent standalone force/moment reference ceilings for display
  const fAllowN = (limitLbfEq / 3) * 4.4482216152605;
  const mAllowNm = limitLbfEq * 1.3558179483314;

  return {
    standard,
    nps: row.nps,
    appliedForceN: forceN,
    appliedMomentNm: momentNm,
    resultantForceN: fR,
    resultantMomentNm: mR,
    allowableForceN: Number(fAllowN.toFixed(0)),
    allowableMomentNm: Number(mAllowNm.toFixed(0)),
    utilizationRatio: Number(util.toFixed(3)),
    passes: util <= 1.0,
    clauseNote: `${standard === "API_617" ? "API 617 (1.85× NEMA)" : "NEMA SM23"} (${row.nps}", D_e=${dIn.toFixed(1)}"): 3F_R + M_R = ${combinedLbfEq.toFixed(0)} vs ${limitLbfEq.toFixed(0)} lbf-eq`,
  };
}
