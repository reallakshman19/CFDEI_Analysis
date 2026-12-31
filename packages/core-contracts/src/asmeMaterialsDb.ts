export type AsmeMaterialFamily =
  | "carbon_steel"
  | "alloy_steel"
  | "stainless_304_316"
  | "duplex"
  | "nickel_alloy";

export interface AsmeTempRow {
  tempC: number;
  /** Young's modulus E(T) in GPa (ASME II-D Table TM-1) */
  eGpa: number;
  /** Mean coefficient of thermal expansion from 20 C in 10^-6 / C (ASME II-D Table TE-1) */
  alphaMeanMicroC: number;
  /** Minimum yield strength Sy(T) in MPa (ASME II-D Table Y-1) */
  syMpa: number;
  /** Minimum tensile strength Su(T) in MPa (ASME II-D Table U) */
  suMpa: number;
  /** ASME B31.3 Basic Allowable Stress S(T) in MPa (Table A-1) */
  b313AllowMpa: number;
  /** ASME Section VIII Div. 2 Allowable Stress Sm(T) in MPa (Table 5A) */
  viii2AllowMpa: number;
}

export interface AsmeMaterialGrade {
  id: string;
  specName: string;
  commonName: string;
  family: AsmeMaterialFamily;
  pNumber: string;
  uns: string;
  densityKgM3: number;
  poissonsRatio: number;
  thermalConductivityWmK: number;
  minDesignTempC: number;
  maxCodeTempC: number;
  /** Base room-temperature B31.3 Sc (MPa) */
  coldAllowableScMpa: number;
  rows: ReadonlyArray<AsmeTempRow>;
}

export interface EvaluatedAsmeMaterial {
  grade: AsmeMaterialGrade;
  evalTempC: number;
  youngsModulusPa: number;
  alphaMeanPerK: number;
  yieldStrengthPa: number;
  tensileStrengthPa: number;
  b313ColdScPa: number;
  b313HotShPa: number;
  viii2AllowablePa: number;
  tempWarning?: string;
}

/**
 * Curated industrial piping & pressure-vessel material tables aligned with
 * ASME Section II Part D (Tables TM-1, TE-1, Y-1, U, 5A) and ASME B31.3 Table A-1.
 */
export const ASME_MATERIALS_DB: ReadonlyArray<AsmeMaterialGrade> = [
  {
    id: "SA_106_B",
    specName: "ASME SA-106 Gr. B",
    commonName: "Seamless Carbon Steel Pipe (Process Piping)",
    family: "carbon_steel",
    pNumber: "P-1 Gr. 1",
    uns: "K03006",
    densityKgM3: 7850,
    poissonsRatio: 0.30,
    thermalConductivityWmK: 50.0,
    minDesignTempC: -29,
    maxCodeTempC: 427,
    coldAllowableScMpa: 138.0,
    rows: [
      { tempC: 20,  eGpa: 203.4, alphaMeanMicroC: 11.5, syMpa: 241, suMpa: 414, b313AllowMpa: 138.0, viii2AllowMpa: 138.0 },
      { tempC: 100, eGpa: 199.0, alphaMeanMicroC: 12.1, syMpa: 221, suMpa: 414, b313AllowMpa: 138.0, viii2AllowMpa: 138.0 },
      { tempC: 200, eGpa: 192.4, alphaMeanMicroC: 12.8, syMpa: 200, suMpa: 414, b313AllowMpa: 138.0, viii2AllowMpa: 133.1 },
      { tempC: 300, eGpa: 184.5, alphaMeanMicroC: 13.4, syMpa: 179, suMpa: 414, b313AllowMpa: 123.4, viii2AllowMpa: 119.3 },
      { tempC: 375, eGpa: 176.8, alphaMeanMicroC: 13.8, syMpa: 165, suMpa: 396, b313AllowMpa: 110.3, viii2AllowMpa: 109.6 },
      { tempC: 427, eGpa: 168.9, alphaMeanMicroC: 14.1, syMpa: 155, suMpa: 372, b313AllowMpa: 89.6,  viii2AllowMpa: 89.6 },
    ],
  },
  {
    id: "SA_516_70",
    specName: "ASME SA-516 Gr. 70",
    commonName: "Pressure Vessel Carbon Steel Plate",
    family: "carbon_steel",
    pNumber: "P-1 Gr. 2",
    uns: "K02700",
    densityKgM3: 7850,
    poissonsRatio: 0.30,
    thermalConductivityWmK: 48.0,
    minDesignTempC: -46,
    maxCodeTempC: 427,
    coldAllowableScMpa: 160.6,
    rows: [
      { tempC: 20,  eGpa: 203.4, alphaMeanMicroC: 11.5, syMpa: 262, suMpa: 483, b313AllowMpa: 160.6, viii2AllowMpa: 160.6 },
      { tempC: 100, eGpa: 199.0, alphaMeanMicroC: 12.1, syMpa: 240, suMpa: 483, b313AllowMpa: 160.6, viii2AllowMpa: 160.0 },
      { tempC: 200, eGpa: 192.4, alphaMeanMicroC: 12.8, syMpa: 217, suMpa: 483, b313AllowMpa: 151.0, viii2AllowMpa: 144.8 },
      { tempC: 300, eGpa: 184.5, alphaMeanMicroC: 13.4, syMpa: 195, suMpa: 483, b313AllowMpa: 134.4, viii2AllowMpa: 129.6 },
      { tempC: 375, eGpa: 176.8, alphaMeanMicroC: 13.8, syMpa: 180, suMpa: 458, b313AllowMpa: 119.3, viii2AllowMpa: 119.3 },
      { tempC: 427, eGpa: 168.9, alphaMeanMicroC: 14.1, syMpa: 169, suMpa: 427, b313AllowMpa: 95.8,  viii2AllowMpa: 95.8 },
    ],
  },
  {
    id: "SA_312_304L",
    specName: "ASME SA-312 TP304L",
    commonName: "304L Low-Carbon Austenitic Stainless Pipe",
    family: "stainless_304_316",
    pNumber: "P-8 Gr. 1",
    uns: "S30403",
    densityKgM3: 8000,
    poissonsRatio: 0.29,
    thermalConductivityWmK: 16.2,
    minDesignTempC: -196,
    maxCodeTempC: 538,
    coldAllowableScMpa: 115.1,
    rows: [
      { tempC: 20,  eGpa: 195.1, alphaMeanMicroC: 15.3, syMpa: 172, suMpa: 483, b313AllowMpa: 115.1, viii2AllowMpa: 115.1 },
      { tempC: 100, eGpa: 189.6, alphaMeanMicroC: 16.2, syMpa: 147, suMpa: 441, b313AllowMpa: 115.1, viii2AllowMpa: 115.1 },
      { tempC: 200, eGpa: 182.7, alphaMeanMicroC: 17.0, syMpa: 125, suMpa: 398, b313AllowMpa: 108.9, viii2AllowMpa: 108.9 },
      { tempC: 300, eGpa: 175.8, alphaMeanMicroC: 17.5, syMpa: 111, suMpa: 382, b313AllowMpa: 97.9,  viii2AllowMpa: 97.9 },
      { tempC: 425, eGpa: 166.2, alphaMeanMicroC: 18.0, syMpa: 100, suMpa: 372, b313AllowMpa: 88.9,  viii2AllowMpa: 88.9 },
      { tempC: 538, eGpa: 156.5, alphaMeanMicroC: 18.4, syMpa: 92,  suMpa: 348, b313AllowMpa: 82.0,  viii2AllowMpa: 82.0 },
    ],
  },
  {
    id: "SA_312_316L",
    specName: "ASME SA-312 TP316L",
    commonName: "316L Moly-Bearing Austenitic Stainless Pipe",
    family: "stainless_304_316",
    pNumber: "P-8 Gr. 1",
    uns: "S31603",
    densityKgM3: 8000,
    poissonsRatio: 0.29,
    thermalConductivityWmK: 15.0,
    minDesignTempC: -196,
    maxCodeTempC: 538,
    coldAllowableScMpa: 115.1,
    rows: [
      { tempC: 20,  eGpa: 195.1, alphaMeanMicroC: 15.3, syMpa: 172, suMpa: 483, b313AllowMpa: 115.1, viii2AllowMpa: 115.1 },
      { tempC: 100, eGpa: 189.6, alphaMeanMicroC: 16.2, syMpa: 147, suMpa: 450, b313AllowMpa: 115.1, viii2AllowMpa: 115.1 },
      { tempC: 200, eGpa: 182.7, alphaMeanMicroC: 17.0, syMpa: 125, suMpa: 416, b313AllowMpa: 111.7, viii2AllowMpa: 111.7 },
      { tempC: 300, eGpa: 175.8, alphaMeanMicroC: 17.5, syMpa: 111, suMpa: 405, b313AllowMpa: 99.3,  viii2AllowMpa: 99.3 },
      { tempC: 425, eGpa: 166.2, alphaMeanMicroC: 18.0, syMpa: 100, suMpa: 395, b313AllowMpa: 90.3,  viii2AllowMpa: 90.3 },
      { tempC: 538, eGpa: 156.5, alphaMeanMicroC: 18.4, syMpa: 93,  suMpa: 374, b313AllowMpa: 83.4,  viii2AllowMpa: 83.4 },
    ],
  },
  {
    id: "SA_335_P11",
    specName: "ASME SA-335 P11",
    commonName: "1.25Cr-0.5Mo High-Temp Chrome-Moly Pipe",
    family: "alloy_steel",
    pNumber: "P-4 Gr. 1",
    uns: "K11597",
    densityKgM3: 7850,
    poissonsRatio: 0.30,
    thermalConductivityWmK: 38.0,
    minDesignTempC: -29,
    maxCodeTempC: 593,
    coldAllowableScMpa: 138.0,
    rows: [
      { tempC: 20,  eGpa: 204.8, alphaMeanMicroC: 11.6, syMpa: 207, suMpa: 414, b313AllowMpa: 138.0, viii2AllowMpa: 138.0 },
      { tempC: 200, eGpa: 194.4, alphaMeanMicroC: 12.6, syMpa: 181, suMpa: 414, b313AllowMpa: 126.2, viii2AllowMpa: 120.7 },
      { tempC: 350, eGpa: 182.0, alphaMeanMicroC: 13.4, syMpa: 163, suMpa: 414, b313AllowMpa: 115.8, viii2AllowMpa: 108.9 },
      { tempC: 480, eGpa: 168.2, alphaMeanMicroC: 14.0, syMpa: 146, suMpa: 388, b313AllowMpa: 101.4, viii2AllowMpa: 97.2 },
      { tempC: 540, eGpa: 160.0, alphaMeanMicroC: 14.2, syMpa: 135, suMpa: 345, b313AllowMpa: 57.2,  viii2AllowMpa: 57.2 },
      { tempC: 593, eGpa: 151.0, alphaMeanMicroC: 14.4, syMpa: 120, suMpa: 285, b313AllowMpa: 27.6,  viii2AllowMpa: 27.6 },
    ],
  },
  {
    id: "SA_335_P22",
    specName: "ASME SA-335 P22",
    commonName: "2.25Cr-1Mo High-Temp Steam/Refinery Pipe",
    family: "alloy_steel",
    pNumber: "P-5A Gr. 1",
    uns: "K21590",
    densityKgM3: 7850,
    poissonsRatio: 0.30,
    thermalConductivityWmK: 36.0,
    minDesignTempC: -29,
    maxCodeTempC: 593,
    coldAllowableScMpa: 138.0,
    rows: [
      { tempC: 20,  eGpa: 211.0, alphaMeanMicroC: 11.6, syMpa: 207, suMpa: 414, b313AllowMpa: 138.0, viii2AllowMpa: 138.0 },
      { tempC: 200, eGpa: 200.6, alphaMeanMicroC: 12.6, syMpa: 182, suMpa: 414, b313AllowMpa: 128.9, viii2AllowMpa: 121.3 },
      { tempC: 350, eGpa: 188.9, alphaMeanMicroC: 13.4, syMpa: 170, suMpa: 414, b313AllowMpa: 122.0, viii2AllowMpa: 113.1 },
      { tempC: 480, eGpa: 175.1, alphaMeanMicroC: 14.0, syMpa: 158, suMpa: 396, b313AllowMpa: 111.7, viii2AllowMpa: 105.5 },
      { tempC: 540, eGpa: 166.9, alphaMeanMicroC: 14.2, syMpa: 145, suMpa: 348, b313AllowMpa: 64.1,  viii2AllowMpa: 64.1 },
      { tempC: 593, eGpa: 157.9, alphaMeanMicroC: 14.4, syMpa: 128, suMpa: 290, b313AllowMpa: 35.8,  viii2AllowMpa: 35.8 },
    ],
  },
  {
    id: "SA_790_S31803",
    specName: "ASME SA-790 S31803",
    commonName: "2205 Duplex Stainless Pipe (Sour / Offshore)",
    family: "duplex",
    pNumber: "P-10H Gr. 1",
    uns: "S31803",
    densityKgM3: 7805,
    poissonsRatio: 0.30,
    thermalConductivityWmK: 19.0,
    minDesignTempC: -50,
    maxCodeTempC: 316,
    coldAllowableScMpa: 206.8,
    rows: [
      { tempC: 20,  eGpa: 200.0, alphaMeanMicroC: 12.8, syMpa: 448, suMpa: 621, b313AllowMpa: 206.8, viii2AllowMpa: 206.8 },
      { tempC: 100, eGpa: 193.7, alphaMeanMicroC: 13.5, syMpa: 386, suMpa: 598, b313AllowMpa: 206.8, viii2AllowMpa: 206.8 },
      { tempC: 200, eGpa: 186.2, alphaMeanMicroC: 14.1, syMpa: 345, suMpa: 562, b313AllowMpa: 196.5, viii2AllowMpa: 196.5 },
      { tempC: 260, eGpa: 181.3, alphaMeanMicroC: 14.4, syMpa: 329, suMpa: 545, b313AllowMpa: 191.0, viii2AllowMpa: 191.0 },
      { tempC: 316, eGpa: 176.5, alphaMeanMicroC: 14.7, syMpa: 316, suMpa: 530, b313AllowMpa: 184.8, viii2AllowMpa: 184.8 },
    ],
  },
  {
    id: "SB_444_625",
    specName: "ASME SB-444 N06625",
    commonName: "Inconel 625 Nickel-Chromium-Moly Alloy Pipe",
    family: "nickel_alloy",
    pNumber: "P-43",
    uns: "N06625",
    densityKgM3: 8440,
    poissonsRatio: 0.31,
    thermalConductivityWmK: 10.8,
    minDesignTempC: -196,
    maxCodeTempC: 649,
    coldAllowableScMpa: 275.8,
    rows: [
      { tempC: 20,  eGpa: 207.5, alphaMeanMicroC: 12.8, syMpa: 414, suMpa: 827, b313AllowMpa: 275.8, viii2AllowMpa: 275.8 },
      { tempC: 150, eGpa: 200.0, alphaMeanMicroC: 13.1, syMpa: 379, suMpa: 805, b313AllowMpa: 265.4, viii2AllowMpa: 265.4 },
      { tempC: 300, eGpa: 191.0, alphaMeanMicroC: 13.5, syMpa: 356, suMpa: 785, b313AllowMpa: 249.6, viii2AllowMpa: 249.6 },
      { tempC: 450, eGpa: 181.3, alphaMeanMicroC: 13.9, syMpa: 344, suMpa: 760, b313AllowMpa: 237.2, viii2AllowMpa: 237.2 },
      { tempC: 600, eGpa: 170.3, alphaMeanMicroC: 14.5, syMpa: 332, suMpa: 710, b313AllowMpa: 221.3, viii2AllowMpa: 221.3 },
      { tempC: 649, eGpa: 165.5, alphaMeanMicroC: 14.8, syMpa: 324, suMpa: 660, b313AllowMpa: 186.2, viii2AllowMpa: 186.2 },
    ],
  },
];

export function findAsmeMaterialGrade(id: string): AsmeMaterialGrade | undefined {
  return ASME_MATERIALS_DB.find((g) => g.id === id);
}

/**
 * Evaluates exact linearly-interpolated ASME II-D temperature-dependent properties at `tempC`,
 * flagging a code-limit warning if `tempC` falls outside `[minDesignTempC, maxCodeTempC]`.
 */
export function evaluateAsmeMaterialAtTemp(
  gradeId: string,
  tempC: number
): EvaluatedAsmeMaterial {
  const grade = findAsmeMaterialGrade(gradeId) ?? ASME_MATERIALS_DB[0];
  const rows = grade.rows;
  let tempWarning: string | undefined;

  if (tempC > grade.maxCodeTempC) {
    tempWarning = `Operating temp (${tempC.toFixed(0)}°C) exceeds ASME max code limit (${grade.maxCodeTempC}°C) for ${grade.specName}; properties clamped at max table row.`;
  } else if (tempC < grade.minDesignTempC) {
    tempWarning = `Operating temp (${tempC.toFixed(0)}°C) is below MDMT (${grade.minDesignTempC}°C) for ${grade.specName}; impact testing required.`;
  }

  let r0 = rows[0];
  let r1 = rows[rows.length - 1];
  let frac = 0;

  if (tempC <= rows[0].tempC) {
    r0 = rows[0]; r1 = rows[0]; frac = 0;
  } else if (tempC >= rows[rows.length - 1].tempC) {
    r0 = rows[rows.length - 1]; r1 = rows[rows.length - 1]; frac = 0;
  } else {
    for (let i = 0; i < rows.length - 1; i += 1) {
      if (tempC >= rows[i].tempC && tempC <= rows[i + 1].tempC) {
        r0 = rows[i];
        r1 = rows[i + 1];
        frac = (tempC - r0.tempC) / Math.max(1e-6, r1.tempC - r0.tempC);
        break;
      }
    }
  }

  const lerp = (a: number, b: number) => a + frac * (b - a);
  return {
    grade,
    evalTempC: tempC,
    youngsModulusPa: lerp(r0.eGpa, r1.eGpa) * 1e9,
    alphaMeanPerK: lerp(r0.alphaMeanMicroC, r1.alphaMeanMicroC) * 1e-6,
    yieldStrengthPa: lerp(r0.syMpa, r1.syMpa) * 1e6,
    tensileStrengthPa: lerp(r0.suMpa, r1.suMpa) * 1e6,
    b313ColdScPa: grade.coldAllowableScMpa * 1e6,
    b313HotShPa: lerp(r0.b313AllowMpa, r1.b313AllowMpa) * 1e6,
    viii2AllowablePa: lerp(r0.viii2AllowMpa, r1.viii2AllowMpa) * 1e6,
    tempWarning,
  };
}
