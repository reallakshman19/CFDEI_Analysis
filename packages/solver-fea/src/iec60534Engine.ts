import type {
  DuctCutOnMode,
  Iec60534AcousticSpec,
  Iec60534SpectrumResult,
  IecBandPoint,
} from "@g3d/core-contracts";

export const ONE_THIRD_OCTAVE_HZ: readonly number[] = [
  200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000,
];

export const DUCT_WAVEGUIDE_MODES: ReadonlyArray<readonly [m: number, n: number, alphaPrime: number]> = [
  [0, 0, 0.0],
  [1, 0, 1.8412],
  [2, 0, 3.0542],
  [0, 1, 3.8317],
  [3, 0, 4.2012],
  [4, 0, 5.3176],
  [1, 1, 5.3314],
  [5, 0, 6.4156],
  [2, 1, 6.7061],
];

/** Exact Preumont / Segalman multiaxial Equivalent Von Mises PSD unit operator (mirrors aiv_3d_psd.rs). */
export function preumontSegalmanVmPsdUnitTs(
  sRe: readonly [number, number, number],
  sIm: readonly [number, number, number]
): number {
  const sxx2 = sRe[0] * sRe[0] + sIm[0] * sIm[0];
  const syy2 = sRe[1] * sRe[1] + sIm[1] * sIm[1];
  const reXy = sRe[0] * sRe[1] + sIm[0] * sIm[1];
  const txy2 = sRe[2] * sRe[2] + sIm[2] * sIm[2];
  return Math.max(0, sxx2 + syy2 - reXy + 3 * txy2);
}

/**
 * Exact TypeScript mirror of Rust `compute_iec60534_8_3_spectrum` for instant live preview
 * of 1/3-octave sound power bands and cylindrical duct cut-on modes as the engineer edits valve parameters.
 */
export function computeIec60534SpectrumTs(spec: Iec60534AcousticSpec): Iec60534SpectrumResult {
  if (spec.p1Pa <= spec.p2Pa || spec.p2Pa <= 1e3 || spec.massFlowKgS <= 1e-6) {
    throw new Error("IEC 60534-8-3 requires P1 > P2 > 1 kPa and positive mass flow.");
  }
  const gamma = Math.max(1.05, Math.min(1.67, spec.gamma ?? 1.3));
  const fl = Math.max(0.4, Math.min(0.98, spec.flFactor ?? 0.85));
  const fd = Math.max(0.05, Math.min(1.0, spec.fdModifier ?? 0.45));
  const mw = Math.max(2.0, spec.molecularWeight);
  const t1 = Math.max(120.0, spec.tempK);
  const rSpec = 8314.46 / mw;

  const c2 = Math.sqrt(gamma * rSpec * t1);
  const rho1 = spec.p1Pa / (rSpec * t1);
  const rho2 = spec.p2Pa / (rSpec * t1);
  const riM = 0.5 * Math.max(0.02, spec.pipeIdMm * 0.001);
  const area = Math.PI * riM * riM;

  const pr = spec.p1Pa / spec.p2Pa;
  const prCrit = Math.pow(0.5 * (gamma + 1), gamma / (gamma - 1));
  const prVcCrit = prCrit / Math.max(0.05, 1 - fl * fl * (1 - 1 / prCrit));
  const prBreak = Math.max(1 / 0.34, prVcCrit * 1.45);
  const prMachDisk = prBreak * 2.4;
  const prReg5 = 22.0;

  const alphaEff = 1 / (fl * fl);
  const etaIBase = 1e-4;
  const mjFromPr = (pRat: number) =>
    Math.sqrt(Math.max(1, (2 / (gamma - 1)) * (Math.pow(pRat, (gamma - 1) / gamma) - 1)));
  const etaBreak = etaIBase * Math.pow(prBreak / prVcCrit, 3.6 * fl * fl) * fl * fl;
  const mBreak = mjFromPr(prBreak);
  const mMach = mjFromPr(prMachDisk);
  const mReg5 = mjFromPr(prReg5);
  const eta5 = Math.min(0.015, etaIBase * 0.85 * fl * fl * 6.6 * 6.6);
  const etaMach = eta5 * Math.pow(mMach / mReg5, 2);

  let regime = 1;
  let uVc = c2;
  let eta = etaIBase;

  if (pr < prVcCrit) {
    regime = 1;
    const dpVc = (spec.p1Pa - spec.p2Pa) / (fl * fl);
    const pVc = Math.max(spec.p2Pa * 0.5, spec.p1Pa - dpVc);
    uVc = Math.sqrt(Math.max(1, ((2 * gamma) / (gamma - 1)) * rSpec * t1 * (1 - Math.pow(pVc / spec.p1Pa, (gamma - 1) / gamma))));
    const maVc = Math.min(0.99, uVc / c2);
    eta = etaIBase * fl * fl * Math.pow(maVc, 3.6);
  } else if (pr < prBreak) {
    regime = 2;
    uVc = c2;
    eta = etaIBase * Math.pow(pr / prVcCrit, 3.6 * fl * fl) * fl * fl;
  } else if (pr < prMachDisk) {
    regime = 3;
    const mj = mjFromPr(pr);
    uVc = c2 * Math.min(2.2, mj);
    const tRel = Math.max(0, Math.min(1, (mj - mBreak) / Math.max(1e-6, mMach - mBreak)));
    eta = etaBreak * Math.pow(etaMach / Math.max(1e-12, etaBreak), tRel);
  } else if (pr < prReg5) {
    regime = 4;
    const mj = mjFromPr(pr);
    uVc = c2 * Math.min(2.6, mj);
    eta = eta5 * Math.pow(mj / mReg5, 2);
  } else {
    regime = 5;
    uVc = c2 * 2.6;
    eta = eta5;
  }

  const etaClamped = Math.max(1e-9, Math.min(0.02, eta * Math.min(1.6, Math.sqrt(alphaEff))));
  const wMech = 0.5 * spec.massFlowKgS * uVc * uVc;
  const wAcoustSrc = etaClamped * wMech;
  const attenDb = Math.max(0, spec.upstreamAttenuationDb ?? 0);
  const pwlTotalDb = Math.max(0, 10 * Math.log10(Math.max(1, wAcoustSrc / 1e-12)) - attenDb);
  const wAcoustLocal = 1e-12 * Math.pow(10, pwlTotalDb / 10);

  const dJet = Math.max(0.005, Math.sqrt((4 * spec.massFlowKgS) / (Math.PI * Math.max(0.1, rho1) * Math.max(10, uVc))));
  const stPeak = regime === 1 ? 0.2 : 0.22;
  const fPeak = Math.max(250, Math.min(3800, (stPeak * uVc) / (fd * dJet)));

  const cutOnModes: DuctCutOnMode[] = DUCT_WAVEGUIDE_MODES.map(([m, n, az]) => ({
    circM: m,
    radialN: n,
    besselZero: az,
    cutOnFreqHz: (az * c2) / (2 * Math.PI * riM),
  }));

  const bwFactor = Math.pow(2, 1 / 6) - Math.pow(2, -1 / 6);
  const rawW = ONE_THIRD_OCTAVE_HZ.map((fc) => {
    const ratio = fc / fPeak;
    const shape = 1 / (1 + Math.pow(ratio * 0.5, 2.5) + Math.pow(0.5 / ratio, 3.5));
    const bw = fc * bwFactor;
    return { fc, bw, ew: shape * bw };
  });
  const wSum = Math.max(1e-30, rawW.reduce((acc, r) => acc + r.ew, 0));

  let pSqTot = 0;
  const bands: IecBandPoint[] = rawW.map(({ fc, bw, ew }) => {
    const wBand = wAcoustLocal * (ew / wSum);
    const bandPwlDb = 10 * Math.log10(Math.max(1, wBand / 1e-12));
    const pSqBand = 2 * rho2 * c2 * (wBand / area);
    pSqTot += pSqBand;
    return {
      centerFreqHz: fc,
      bandwidthHz: bw,
      bandPwlDb,
      wallPressurePsdPa2Hz: pSqBand / Math.max(1e-6, bw),
      cutOnModeCount: cutOnModes.filter((m) => m.cutOnFreqHz <= fc).length,
    };
  });

  return {
    regime,
    pressureRatioP1P2: pr,
    gasDensityDownstreamKgM3: rho2,
    speedOfSoundMs: c2,
    mechanicalStreamPowerW: wMech,
    acousticEfficiency: etaClamped,
    totalInternalPwlDb: pwlTotalDb,
    peakFrequencyHz: fPeak,
    totalWallRmsPressurePa: Math.sqrt(Math.max(0, pSqTot)),
    cutOnModes,
    bands,
  };
}
