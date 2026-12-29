/** Pure EI AVIFF Jan 2008 Stage 1 screening kernels shared by Piping (EI) and Empirical modules. Zero deps. */

export const T27_LIMITS = { minPwlDb: 155, maxPwlDb: 220, maxOdMm: 610, maxDOverT: 96 } as const;

export const TW_WAKE_CONTAINMENT = {
  version: "R04-TW-wake-domain/1",
  minimumReynolds: 100,
  maximumReynolds: 1e7,
} as const;

export const SBC_FITTING_SCORES: Record<string, number> = {
  "Short Contoured Body": 0.4,
  "Contoured Body": 0.6,
  "Forged Reducing Tee": 0.6,
  "Welded Tee": 0.6,
  Weldolet: 0.9,
  "Threadolet (FBW)": 0.9,
  "Screwed (FBW)": 0.9,
  Threadolet: 0.95,
  Screwed: 0.95,
  Sockolet: 1.0,
  "Threadolet (PBW)": 1.1,
  "Screwed (PBW)": 1.1,
  "Set-on": 1.3,
  "Set-in": 1.3,
  "Set-thru": 1.3,
};

export const SBC_BRANCH_LENGTH_SCORES: Record<string, number> = {
  "< 200 mm": 0.1,
  "200 to < 400 mm": 0.3,
  "400 to < 600 mm": 0.7,
  ">= 600 mm": 0.9,
};

export const SBC_VALVE_COUNT_SCORES: Record<string, number> = {
  "0": 0.2,
  "1": 0.5,
  "2 or more": 0.9,
};

export const SBC_PARENT_SCHEDULE_SCORES: Record<string, number> = {
  "10S": 0.9,
  "20": 0.8,
  "40": 0.7,
  "80": 0.5,
  "160": 0.3,
  "> 160": 0.3,
};

export const SBC_MIN_DIA_SCORES: Record<string, number> = {
  "0.5 in (DN 15)": 0.9,
  "0.75 in (DN 20)": 0.8,
  "1.0 in (DN 25)": 0.7,
  "1.5 in (DN 40)": 0.6,
  "2.0 in (DN 50)": 0.5,
};

export const SBC_LOCATION_SCORES: Record<string, number> = {
  Valve: 0.9,
  Reducer: 0.9,
  Bend: 0.9,
  Tee: 0.9,
  "Mid Span": 0.7,
  "Partial Support": 0.6,
  "Fixed Support": 0.1,
};

export interface Type1SbcMatrixKernelInput {
  fittingType: string;
  branchLengthBand: string;
  valveCount: string;
  parentScheduleSbc: string;
  sbcNominalDia: string;
  locationOnParent: string;
  gs09PartialSupport?: boolean;
  mainLof?: number;
}

export interface Type1SbcMatrixKernelResult {
  fittingScore: number;
  branchLengthScore: number;
  valveCountScore: number;
  parentScheduleScore: number;
  minDiaScore: number;
  locationScoreA: number;
  lofGeom: number;
  lofLoc: number;
  modifier: number;
  lofCap: number;
  lof: number;
  actionTier: string;
}

export function classifySbcActionTier(lof: number | null): string {
  if (lof === null) return "UNASSESSED";
  if (lof < 0.4) return "LOW (Survey)";
  if (lof < 0.7) return "MEDIUM (Brace/Assess)";
  return "HIGH (Mandatory Brace)";
}

export function evaluateType1SbcMatrixKernel(inp: Type1SbcMatrixKernelInput): Type1SbcMatrixKernelResult {
  const required: Array<[string,Record<string,number>,string]> = [["fitting",SBC_FITTING_SCORES,inp.fittingType],["length band",SBC_BRANCH_LENGTH_SCORES,inp.branchLengthBand],["valve count",SBC_VALVE_COUNT_SCORES,inp.valveCount],["parent schedule",SBC_PARENT_SCHEDULE_SCORES,inp.parentScheduleSbc],["nominal diameter",SBC_MIN_DIA_SCORES,inp.sbcNominalDia],["location",SBC_LOCATION_SCORES,inp.locationOnParent]];
  for(const [name,table,key] of required) if(!Object.hasOwn(table,key)) throw new Error(`SBC matrix requires a recognized ${name}; no assumed score.`);
  if(typeof inp.mainLof !== "number" || !Number.isFinite(inp.mainLof)||inp.mainLof<0) throw new Error("SBC matrix requires a declared nonnegative main-line LOF.");
  const fittingScore = SBC_FITTING_SCORES[inp.fittingType];
  const branchLengthScore = SBC_BRANCH_LENGTH_SCORES[inp.branchLengthBand];
  const valveCountScore = SBC_VALVE_COUNT_SCORES[inp.valveCount];
  const parentScheduleScore = SBC_PARENT_SCHEDULE_SCORES[inp.parentScheduleSbc];
  const minDiaScore = SBC_MIN_DIA_SCORES[inp.sbcNominalDia];
  const baseLoc = SBC_LOCATION_SCORES[inp.locationOnParent];
  const locationScoreA = inp.locationOnParent === "Partial Support" && inp.gs09PartialSupport ? 0.4 : baseLoc;
  const mainLof = inp.mainLof;

  const lofGeom = (fittingScore + branchLengthScore + valveCountScore + parentScheduleScore + minDiaScore) / 5;
  const lofLoc = mainLof >= 1 ? 1.0 : (locationScoreA + parentScheduleScore) / 2;
  const modifier = Math.min(lofGeom, lofLoc);
  const lofCap = 1.42 * mainLof;
  const lof = Math.min(modifier, lofCap);

  return {
    fittingScore,
    branchLengthScore,
    valveCountScore,
    parentScheduleScore,
    minDiaScore,
    locationScoreA,
    lofGeom,
    lofLoc,
    modifier,
    lofCap,
    lof,
    actionTier: classifySbcActionTier(lof),
  };
}

export interface CarucciMuellerPwlInput {
  upPa: number;
  downPa: number;
  massFlowKgS: number;
  tempK: number;
  molarMassKgKmol: number;
  sonicFactor?: "nonsonic" | "sonic" | "upper_estimate";
  lowNoiseTrimDb?: number;
}

/** EI AVIFF Jan 2008 §2.2 Carucci-Mueller gas valve source sound power level P_WL (dB re 1e-12 W). */
export function computeCarucciMuellerPwlDb(inp: CarucciMuellerPwlInput): number {
  const drop = inp.upPa - inp.downPa;
  if (!(inp.upPa > 0 && drop > 0 && inp.massFlowKgS > 0 && inp.tempK > 0 && inp.molarMassKgKmol > 0)) {
    throw new Error("Source PWL requires positive P1, pressure drop, mass flow, temperature, and molar mass.");
  }
  const sonicBoost = inp.sonicFactor === undefined || inp.sonicFactor === "nonsonic" ? 0 : 6;
  const trimDb = Math.max(0, inp.lowNoiseTrimDb ?? 0);
  const pwl =
    126.1 +
    36 * (Math.log10(drop) - Math.log10(inp.upPa)) +
    20 * Math.log10(inp.massFlowKgS) +
    12 * (Math.log10(inp.tempK) - Math.log10(inp.molarMassKgKmol)) +
    sonicBoost -
    trimDb;
  if (!Number.isFinite(pwl)) throw new Error("AIV source PWL left finite numerical domain");
  return Math.max(0, pwl);
}

export interface AivFatigueT27Input {
  pwlDb: number;
  mainOdMm: number;
  mainWallMm: number;
  branchOdMm: number;
  weldolet: boolean;
  duplex: boolean;
}

export interface AivFatigueT27Output {
  dOverT: number;
  belowCutoff: boolean;
  lofAtCutoff: number | null;
  log10N: number | null;
  flm1: number | null;
  flm2: number | null;
  flm3: number | null;
  lof: number;
}

/** EI AVIFF Jan 2008 Table 2.7 fatigue S-N LOF for welded branch/support discontinuities under AIV. */
export function computeAivFatigueT27Kernel(input: AivFatigueT27Input): AivFatigueT27Output {
  if (input.mainOdMm <= 2 * input.mainWallMm) throw new Error("Main wall leaves no bore");
  if (input.branchOdMm <= 0 || input.branchOdMm > input.mainOdMm) throw new Error("Branch OD must be >0 and <= Main OD");
  const r = input.mainOdMm / input.mainWallMm;
  if (input.mainOdMm > T27_LIMITS.maxOdMm) {
    throw new Error(`Main line above 24 in (OD ${T27_LIMITS.maxOdMm} mm): outside tested range, not assessed`);
  }
  if (r >= T27_LIMITS.maxDOverT) {
    throw new Error(`Main line D/T ${r.toFixed(1)} >= ${T27_LIMITS.maxDOverT}: outside tested range, not assessed`);
  }
  if (input.pwlDb > T27_LIMITS.maxPwlDb) {
    throw new Error(`Point PWL above ${T27_LIMITS.maxPwlDb} dB: check source calculation, not assessed`);
  }
  if (input.pwlDb < T27_LIMITS.minPwlDb) {
    const atCutoff = computeAivFatigueT27Kernel({ ...input, pwlDb: T27_LIMITS.minPwlDb });
    return { dOverT: r, belowCutoff: true, lofAtCutoff: atCutoff.lof, log10N: null, flm1: null, flm2: null, flm3: null, lof: 0.29 };
  }
  const a = 3.28e-7 * r ** 3 - 8.503e-5 * r ** 2 + 7.063e-3 * r + 0.816;
  const s = 91.9 - r;
  const b = a * (input.pwlDb - 0.112762 * s - 0.001812 * s ** 2 + 4.307277e-5 * s ** 3);
  const log10N = 470711.5155 - 63075.1242 * Math.log10(b) + 183685.4368 / Math.sqrt(b) - 575094.3273 / b ** 0.1;
  const x = input.mainOdMm / input.branchOdMm;
  const knee = Math.tanh((input.pwlDb - 172) / 2.9);
  const flm1 = x < 10 ? -0.07 + 0.91 * x + 1.32 / x - 0.48 * x ** 1.5 + 0.065 * x ** 2 : 0.5;
  const flm2 = input.weldolet ? 0.29 + 0.09 * knee : 1;
  const flm3 = input.duplex ? 0.263 + 0.087 * knee : 1;
  const finalLog10N = log10N + Math.log10(flm1 * flm2 * flm3);
  const lf = Math.min(1, Math.max(0, -0.1303 * finalLog10N * Math.LN10 + 3.1));
  if (![a, b, log10N, flm1, finalLog10N, lf].every(Number.isFinite)) {
    throw new Error("T2.7 fatigue arithmetic left its numeric domain");
  }
  return { dOverT: r, belowCutoff: false, lofAtCutoff: null, log10N: finalLog10N, flm1, flm2, flm3, lof: lf >= 0.5 ? lf : 0.29 };
}

export interface FipT26KernelInput {
  densityKgM3: number;
  velocityMs: number;
  viscosityPaS: number;
  speedOfSoundMs: number;
  mainIdM: number;
  branchIdM: number;
  lengthM: number;
  endCorrectionFactor?: number;
}

export interface FipT26KernelOutput {
  reynolds: number;
  criticalDiameterM: number | null;
  acousticHz: number;
  effectiveLengthM: number;
  quarterWaveHz: number;
  quarterWaveSt: number | null;
  lockinVerdict: string | null;
  qwBandLof: number;
  strouhal: number | null;
  excitationHz: number | null;
  frequencyRatio: number | null;
  lof2008: number;
  basis: string;
}

/** EI AVIFF Jan 2008 Table 2.6 + Rayleigh Quarter-Wave closed sidebranch screening kernel. */
export function computeFipT26Kernel(inp: FipT26KernelInput): FipT26KernelOutput {
  const { densityKgM3: rho, velocityMs: u, viscosityPaS: mu, speedOfSoundMs: c, mainIdM: main, branchIdM: branch, lengthM: len } = inp;
  if (branch > main) throw new Error("OUT_OF_DOMAIN: Branch ID exceeds main-line ID; no EI LOF");
  if (u >= c) throw new Error("OUT_OF_DOMAIN: Velocity at/above sound speed; no EI LOF");
  const re = (rho * u * main) / mu;
  const dcrit = u === 0 ? null : Math.sqrt(400 / (Math.PI * rho * u * u));
  const fa = (0.206 * c) / len;
  if (!Number.isFinite(re) || (u > 0 && !(re > 0)) || (dcrit !== null && (!Number.isFinite(dcrit) || dcrit <= 0)) || !Number.isFinite(fa) || fa <= 0) {
    throw new Error("OUT_OF_DOMAIN: Nonfinite EI T2.6 screening intermediate");
  }
  const endCorr = inp.endCorrectionFactor ?? 0.4;
  const lEffM = len + Math.max(0, endCorr) * branch;
  const qwHz = c / (4 * lEffM);
  const qwSt = u > 0 ? (qwHz * branch) / u : null;
  const inPrimary = qwSt !== null && qwSt >= 0.25 && qwSt <= 0.6;
  const inHarmonic = qwSt !== null && !inPrimary && 3 * qwSt >= 0.25 && 3 * qwSt <= 0.6;
  const lockinVerdict =
    qwSt === null
      ? null
      : qwSt >= 0.3 && qwSt <= 0.6
        ? "HIGH LOCK-IN (0.30-0.60)"
        : (qwSt >= 0.25 && qwSt <= 0.62) || (qwSt >= 0.8 && qwSt <= 1.2)
          ? "CAUTION BAND"
          : "LOW RISK";
  const qwBandLof = qwSt === null ? 0 : inPrimary ? 0.82 : inHarmonic ? 0.62 : qwSt >= 0.18 && qwSt <= 0.72 ? 0.38 : 0.08;

  if (dcrit === null || branch < dcrit) {
    return {
      reynolds: re,
      criticalDiameterM: dcrit,
      acousticHz: fa,
      effectiveLengthM: lEffM,
      quarterWaveHz: qwHz,
      quarterWaveSt: qwSt,
      lockinVerdict,
      qwBandLof,
      strouhal: null,
      excitationHz: null,
      frequencyRatio: null,
      lof2008: 0.2,
      basis: "below critical branch diameter",
    };
  }

  const dr = branch / main;
  const st =
    re > 1.6e7
      ? 0.467 * dr ** 0.316
      : 0.42 * dr ** 0.316 * (u / c) ** -0.083 * (re / 1e6) ** -0.065 * (Math.abs(dr - 1) <= 1e-10 ? 2 : 1);
  const fe = (st * u) / branch;
  const ratio = fe / fa;
  if (![st, fe, ratio].every((x) => Number.isFinite(x) && x > 0)) {
    throw new Error("OUT_OF_DOMAIN: Invalid EI excitation or frequency ratio");
  }
  return {
    reynolds: re,
    criticalDiameterM: dcrit,
    acousticHz: fa,
    effectiveLengthM: lEffM,
    quarterWaveHz: qwHz,
    quarterWaveSt: qwSt,
    lockinVerdict,
    qwBandLof,
    strouhal: st,
    excitationHz: fe,
    frequencyRatio: ratio,
    lof2008: ratio >= 1 ? 1 : 0.29,
    basis: re > 1.6e7 ? "high Reynolds" : "standard Reynolds",
  };
}

export interface EiThermowellT4Input {
  lengthM: number;
  rootOdM: number;
  tipOdM: number;
  boreM: number;
  reducedLengthM?: number;
  youngPa: number;
  solidDensity: number;
  fluidDensity: number;
  viscosityPaS: number;
  velocityMs: number;
  shape: "straight" | "tapered" | "stepped";
  parentSchedule: "160+" | "80-159" | "40-79" | "below40";
  gussets: boolean;
}

export interface EiThermowellT4Output {
  dryStructuralHz: number;
  parentWallModifier: number;
  mountedFrequencyHz: number;
  reynolds: number;
  strouhal: number | null;
  excitationHz: number;
  frequencyRatio: number | null;
  lof: number | null;
  wakeStatus: "NO_DECLARED_FLOW" | "CANDIDATE_SCREEN_ONLY";
}

export function mapScheduleToTwMount(sch: string): "160+" | "80-159" | "40-79" | "below40" {
  const upper = sch.trim().toUpperCase();
  const n = Number(sch);
  if (n >= 160 || upper === "XXS") return "160+";
  if (n >= 80 || upper === "XS") return "80-159";
  if (n >= 40 || upper === "STD") return "below40";
  return "below40";
}

/** Historical EI AVIFF Jan 2008 Table 4.2 thermowell frequency & wake resonance screen. */
export function computeEiThermowellT4Kernel(inp: EiThermowellT4Input): EiThermowellT4Output {
  const { lengthM: L, rootOdM: D, tipOdM: B, boreM: d, youngPa: E, solidDensity: rho, fluidDensity: fRho, viscosityPaS: mu, velocityMs: U } = inp;
  const factors: Record<"160+" | "80-159" | "40-79" | "below40", [number, number]> = {
    "160+": [0.96, 0.98],
    "80-159": [0.93, 0.96],
    "40-79": [0.85, 0.93],
    below40: [0.42, 0.85],
  };
  const fm = factors[inp.parentSchedule][inp.gussets ? 1 : 0];
  if (d >= B || B > D) throw new Error("Invalid thermowell profile: require bore < tip OD <= root OD");

  let fn: number;
  if (inp.shape === "straight") {
    if (D !== B) throw new Error("Straight shape requires equal root and tip OD");
    fn = (3.516 / (2 * Math.PI * L ** 2)) * Math.sqrt((E * (D ** 2 + d ** 2)) / (16 * rho));
  } else if (inp.shape === "tapered") {
    const k = B / D;
    const delta = d / D;
    const a = k ** 4 + 5 * k ** 3 + 15 * k * k + 35 * k + 70 - 126 * delta ** 4;
    const b = 5353 * k * k + 2142 * k + 513 - 8008 * delta * delta;
    if (![a, b].every((x) => Number.isFinite(x) && x > 0)) {
      throw new Error("OUT_OF_DOMAIN: Tapered correlation undefined for this geometry");
    }
    fn = ((1.12 * D) / L ** 2) * Math.sqrt((E / rho) * (a / b));
  } else {
    const step = inp.reducedLengthM;
    if (step === undefined || step <= 0 || step >= L) throw new Error("Supply reduced step length below total length");
    const avg = (D * (L - step) + B * step) / L;
    fn = ((0.14 * avg) / L ** 2) * Math.sqrt((E * (1 + (d / avg) ** 2)) / rho);
  }

  if (![fn, fn * fm].every((x) => Number.isFinite(x) && x > 0)) {
    throw new Error("OUT_OF_DOMAIN: Invalid structural frequency");
  }
  if (U === 0) {
    return {
      dryStructuralHz: fn,
      parentWallModifier: fm,
      mountedFrequencyHz: fn * fm,
      reynolds: 0,
      strouhal: null,
      excitationHz: 0,
      frequencyRatio: null,
      lof: null,
      wakeStatus: "NO_DECLARED_FLOW",
    };
  }
  const re = (fRho * U * B) / mu;
  if (!Number.isFinite(re) || re < TW_WAKE_CONTAINMENT.minimumReynolds || re > TW_WAKE_CONTAINMENT.maximumReynolds) {
    throw new Error(`OUT_OF_DOMAIN: Re=${re.toExponential(2)} is outside R04 containment [1e2, 1e7]`);
  }
  const st = 0.184 + 0.012 * Math.log10(re);
  const fs = (st * U) / B;
  const ratio = fs / (fn * fm);
  if (![st, fs, ratio].every((x) => Number.isFinite(x) && x > 0)) {
    throw new Error("OUT_OF_DOMAIN: Nonfinite wake quantity");
  }
  return {
    dryStructuralHz: fn,
    parentWallModifier: fm,
    mountedFrequencyHz: fn * fm,
    reynolds: re,
    strouhal: st,
    excitationHz: fs,
    frequencyRatio: ratio,
    lof: ratio >= 0.8 ? 1 : 0.29,
    wakeStatus: "CANDIDATE_SCREEN_ONLY",
  };
}
