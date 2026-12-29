import type {
  AivJunctionPsdInput,
  AivJunctionPsdOutput,
  Bs7608WeldClass,
  CylinderShellModalResult,
  CylinderShellModeEntry,
  CylinderShellSpec,
  HotspotExtrapInput,
  HotspotExtrapOutput,
  ModalPsdFatigueResult,
  ModalPsdFatigueSpec,
  PsdAnchorPoint,
  PsdModeSpec,
  PsdResponsePoint,
  ShellPsdPort,
} from "@g3d/core-contracts";

import {validateCylinderShell,validateModalPsd,validateAivPsd} from "./psdValidation";
const BS7608_PARAMS: Record<Bs7608WeldClass, readonly [m1: number, log10C1: number, s0Mpa: number]> = {
  B:  [4.0, 15.0056, 100.0],
  C:  [3.5, 13.6263, 78.0],
  D:  [3.0, 12.1818, 53.0],
  E:  [3.0, 12.0170, 47.0],
  F:  [3.0, 11.7993, 40.0],
  F2: [3.0, 11.6335, 35.0],
  G:  [3.0, 11.3979, 29.0],
  W:  [3.0, 11.1987, 25.0],
};

/** Lanczos approximation of Gamma(z) for z > 0 (mirrors crates/fea-kernel-rs/src/psd.rs). */
export function gammaFnTs(zIn: number): number {
  const P = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  const z = zIn - 1;
  let x = P[0];
  for (let i = 1; i < P.length; i += 1) x += P[i] / (z + i);
  const t = z + 7.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}

/**
 * Evaluates thin-walled circular cylinder circumferential shell modes (n >= 2, m >= 1)
 * using Donnell-Mushtari / Blevins thin-shell frequency formula (simply-supported shear diaphragm ends).
 */
export function evaluateCylinderShellModesTs(spec: CylinderShellSpec): CylinderShellModalResult {
  validateCylinderShell(spec);
  const odM=spec.outerDiameterMm*.001;
  const tM = spec.wallThicknessMm*.001;
  const rm = 0.5 * (odM - tM);
  const L = spec.unsupportedLengthM;
  const E = spec.youngsModulusPa;
  const nu = spec.poissonsRatio;
  const rho = spec.densityKgM3;

  const cLong = Math.sqrt(E / (rho * (1 - nu * nu)));
  const ringFreqHz = cLong / (2 * Math.PI * rm);
  const beta2 = (tM * tM) / (12 * rm * rm);

  const maxN = Math.max(2, Math.min(10, spec.maxCircOrder ?? 6));
  const maxM = Math.max(1, Math.min(5, spec.maxAxialOrder ?? 3));
  const modes: CylinderShellModeEntry[] = [];

  for (let n = 2; n <= maxN; n += 1) {
    for (let m = 1; m <= maxM; m += 1) {
      const lam = (m * Math.PI * rm) / L;
      const lam2 = lam * lam;
      const n2 = n * n;
      const denom2 = (lam2 + n2) * (lam2 + n2);
      // Blevins / Arnold-Warburton thin-shell dimensionless frequency squared Omega^2
      const memTerm = ((1 - nu * nu) * lam2 * lam2) / Math.max(1e-12, denom2);
      const bendTerm = beta2 * Math.pow(lam2 + n2 - 1, 2);
      const inertiaDiv = 1 + (lam2 + n2) / Math.max(1, denom2);
      const omegaSq = (memTerm + bendTerm) / inertiaDiv;
      const fHz = ringFreqHz * Math.sqrt(Math.max(1e-12, omegaSq));
      modes.push({
        circOrderN: n,
        axialOrderM: m,
        frequencyHz: Number(fHz.toFixed(1)),
        inAivBand: fHz >= 500 && fHz <= 2500,
      });
    }
  }

  modes.sort((a, b) => a.frequencyHz - b.frequencyHz);
  return {
    meanRadiusM: Number(rm.toFixed(4)),
    dOverT: Number((odM / tM).toFixed(2)),
    ringFrequencyHz: Number(ringFreqHz.toFixed(1)),
    modes,
    aivBandModeCount: modes.filter((m) => m.inAivBand).length,
  };
}

function interpPsd(table: PsdAnchorPoint[], f: number): number {
  if (table.length === 0) return 0;
  if (f <= table[0].frequencyHz) return Math.max(0, table[0].psdValue);
  const last = table[table.length - 1];
  if (f >= last.frequencyHz) return Math.max(0, last.psdValue);
  for (let i = 0; i < table.length - 1; i += 1) {
    const a = table[i], b = table[i + 1];
    if (f >= a.frequencyHz && f <= b.frequencyHz) {
      const frac = (f - a.frequencyHz) / Math.max(1e-12, b.frequencyHz - a.frequencyHz);
      return Math.max(0, a.psdValue + frac * (b.psdValue - a.psdValue));
    }
  }
  return 0;
}

/**
 * Broadband Modal PSD Random Vibration + Narrow-Band Rayleigh & Dirlik (1985) Rainflow Fatigue
 * (exact TypeScript mirror of crates/fea-kernel-rs/src/psd.rs).
 */
export function solveModalPsdFatigueTs(spec: ModalPsdFatigueSpec): ModalPsdFatigueResult {
  validateModalPsd(spec);
  const scf=spec.scf??1;
  const tMm = spec.wallThicknessMm;
  const thicknessFactor = tMm > 16.0 ? Math.pow(tMm / 16.0, 0.25) : 1.0;
  const stressMult = scf * thicknessFactor;

  const nBase = Math.max(40, Math.min(2000, Math.round(spec.numFreqSteps)));
  const freqs: number[] = [];
  for (let i = 0; i <= nBase; i += 1) {
    freqs.push(spec.freqMinHz + (spec.freqMaxHz - spec.freqMinHz) * (i / nBase));
  }
  for (const m of spec.modes) {
    const bw = Math.max(0.25, 2 * Math.max(0.002, m.dampingRatio) * m.frequencyHz);
    for (let k = -14; k <= 14; k += 1) {
      const fp = m.frequencyHz + k * 0.25 * bw;
      if (fp >= spec.freqMinHz && fp <= spec.freqMaxHz) freqs.push(fp);
    }
  }
  for(const p of spec.inputPsd)if(p.frequencyHz>=spec.freqMinHz&&p.frequencyHz<=spec.freqMaxHz)freqs.push(p.frequencyHz);
  freqs.sort((a,b)=>a-b);
  const uniqueFreqs: number[] = [];
  for (const f of freqs) {
    if (uniqueFreqs.length === 0 || Math.abs(f - uniqueFreqs[uniqueFreqs.length - 1]) > 1e-6) {
      uniqueFreqs.push(f);
    }
  }

  const sortedInput = [...spec.inputPsd].sort((a, b) => a.frequencyHz - b.frequencyHz);
  const spectrum: PsdResponsePoint[] = new Array(uniqueFreqs.length);

  for (let i = 0; i < uniqueFreqs.length; i += 1) {
    const f = uniqueFreqs[i];
    const w = 2 * Math.PI * f;
    const wSq = w * w;
    const sIn = interpPsd(sortedInput, f);

    let hRe = 0, hIm = 0;
    for (const m of spec.modes) {
      const wr = 2 * Math.PI * m.frequencyHz;
      const mr = m.modalMassKg;
      const num = (m.modalStressPa * stressMult) * m.modalParticipation / mr;
      const denRe = wr * wr - wSq;
      const denIm = 2 * m.dampingRatio * wr * w;
      const den = Math.max(1e-30, denRe * denRe + denIm * denIm);
      hRe += (num * denRe) / den;
      hIm -= (num * denIm) / den;
    }
    const sSigMpa2Hz = ((hRe * hRe + hIm * hIm) * sIn) / 1e12;
    spectrum[i] = { frequencyHz: f, inputPsd: sIn, stressPsdMpa2Hz: sSigMpa2Hz };
  }

  let m0 = 0, m1 = 0, m2 = 0, m4 = 0;
  for (let i = 0; i < spectrum.length - 1; i += 1) {
    const a = spectrum[i], b = spectrum[i + 1];
    const df = b.frequencyHz - a.frequencyHz;
    const f0 = a.frequencyHz, s0 = a.stressPsdMpa2Hz;
    const f1 = b.frequencyHz, s1 = b.stressPsdMpa2Hz;
    m0 += 0.5 * (s0 + s1) * df;
    m1 += 0.5 * (f0 * s0 + f1 * s1) * df;
    m2 += 0.5 * (f0 * f0 * s0 + f1 * f1 * s1) * df;
    m4 += 0.5 * (Math.pow(f0, 4) * s0 + Math.pow(f1, 4) * s1) * df;
  }

  const rmsMpa = Math.sqrt(Math.max(0, m0));
  const e0Hz = m0 > 1e-30 ? Math.sqrt(m2 / m0) : 0;
  const epHz = m2 > 1e-30 ? Math.sqrt(m4 / m2) : e0Hz;
  const gamma = m0 > 1e-30 && m4 > 1e-30 ? Math.max(0.01, Math.min(1, m2 / Math.sqrt(m0 * m4))) : 1;
  const epsilon = Math.sqrt(Math.max(0, 1 - gamma * gamma));

  const [mSlope, log10C1] = BS7608_PARAMS[spec.weldClass];
  const cSn = Math.pow(10, log10C1);
  const exposureS = spec.exposureHours * 3600;

  const rayleighRate =
    rmsMpa > 1e-9
      ? (e0Hz / cSn) * Math.pow(2 * Math.SQRT2 * rmsMpa, mSlope) * gammaFnTs(1 + 0.5 * mSlope)
      : 0;
  const rayleighDamage = rayleighRate * exposureS;
  const rayleighLifeHours = rayleighRate > 1e-24 ? 1 / rayleighRate / 3600 : 1e12;

  const xm = m0 > 1e-30 && m4 > 1e-30 ? (m1 / m0) * Math.sqrt(m2 / m4) : gamma;
  const d1 = (2 * (xm - gamma * gamma)) / Math.max(1e-9, 1 + gamma * gamma);
  const rDir = Math.max(0, Math.min(1, (gamma - xm - d1 * d1) / Math.max(1e-9, 1 - gamma - d1 + d1 * d1)));
  const d2 = (1 - gamma - d1 + d1 * d1) / Math.max(1e-9, 1 - rDir);
  const d3 = Math.max(0, 1 - d1 - d2);
  const qDir = Math.max(1e-6, (1.25 * (gamma - d3 - d2 * rDir)) / Math.max(1e-9, d1));

  const dirlikRate =
    rmsMpa > 1e-9
      ? (epHz / cSn) *
        Math.pow(2 * rmsMpa, mSlope) *
        Math.max(
          0,
          d1 * Math.pow(qDir, mSlope) * gammaFnTs(1 + mSlope) +
            Math.pow(2, 0.5 * mSlope) * gammaFnTs(1 + 0.5 * mSlope) * (d2 * Math.pow(Math.abs(rDir), mSlope) + d3)
        )
      : 0;
  const dirlikDamage = dirlikRate * exposureS;
  const dirlikLifeHours = dirlikRate > 1e-24 ? 1 / dirlikRate / 3600 : 1e12;

  // Keep the integration grid rather than dropping resonance/source breakpoints.

  return {
    rmsStressMpa: rmsMpa,
    peak3SigmaStressMpa: 3 * rmsMpa,
    m0Mpa2: m0,
    m1Mpa2Hz: m1,
    m2Mpa2Hz2: m2,
    m4Mpa2Hz4: m4,
    zeroCrossingFreqHz: e0Hz,
    peakRateHz: epHz,
    irregularityFactorGamma: gamma,
    bandwidthEpsilon: epsilon,
    rayleighDamage,
    rayleighLifeHours,
    dirlikDamage,
    dirlikLifeHours,
    passesDirlik: dirlikDamage <= 1.0,
    spectrum,
  };
}

/**
 * End-to-end AIV Thin-Wall Pipe Junction PSD Fatigue assessment:
 * Converts internal sound power P_WL (dB) -> internal acoustic wall pressure PSD (500-2500 Hz)
 * -> couples to thin-cylinder circumferential shell modes -> computes Dirlik & Rayleigh weld fatigue.
 */
export function evaluateAivJunctionPsdTs(input: AivJunctionPsdInput): AivJunctionPsdOutput {
  validateAivPsd(input);
  const shellModes = evaluateCylinderShellModesTs({
    outerDiameterMm: input.outerDiameterMm,
    wallThicknessMm: input.wallThicknessMm,
    unsupportedLengthM: input.unsupportedLengthM,
    youngsModulusPa: 200e9,
    poissonsRatio: 0.3,
    densityKgM3: 7850,
    maxCircOrder: 6,
    maxAxialOrder: 3,
  });

  const idM = (input.outerDiameterMm-2*input.wallThicknessMm)*.001;
  const flowArea = 0.25 * Math.PI * idM * idM;
  const acousticPowerW = 1e-12 * Math.pow(10, input.soundPowerPwlDb / 10);
  const intensityWm2 = acousticPowerW / flowArea;
  // Plane/higher-order acoustic wall RMS pressure: p_rms = sqrt(rho * c * I)
  const pRmsPa = Math.sqrt(Math.max(0, input.gasDensityKgM3 * input.speedOfSoundMs * intensityWm2));

  // Broadband shaped AIV acoustic PSD peaking around 800-1800 Hz (integrates to pRmsPa^2)
  const fMin = 200, fMax = 2600;
  const basePsd = (pRmsPa * pRmsPa) / (fMax - fMin);
  const inputPsd: PsdAnchorPoint[] = [
    { frequencyHz: 200,  psdValue: basePsd * 0.25 },
    { frequencyHz: 500,  psdValue: basePsd * 0.9 },
    { frequencyHz: 1100, psdValue: basePsd * 1.65 },
    { frequencyHz: 1800, psdValue: basePsd * 1.25 },
    { frequencyHz: 2600, psdValue: basePsd * 0.35 },
  ];

  const integral=inputPsd.slice(1).reduce((v,p,i)=>v+.5*(p.psdValue+inputPsd[i].psdValue)*(p.frequencyHz-inputPsd[i].frequencyHz),0);
  if(!Number.isFinite(integral)||integral<0)throw Error("Non-finite acoustic source variance.");
  if(integral>0)for(const p of inputPsd)p.psdValue*=pRmsPa*pRmsPa/integral;
  const acousticPsdVariancePa2=inputPsd.slice(1).reduce((v,p,i)=>v+.5*(p.psdValue+inputPsd[i].psdValue)*(p.frequencyHz-inputPsd[i].frequencyHz),0);
  // Build shell modal stress factors: thin-wall circumferential ovaling bending stress scales with (D/t)^2
  const dt = shellModes.dOverT;
  const activeModes = shellModes.modes.filter((m) => m.frequencyHz >= 200 && m.frequencyHz <= 2600).slice(0, 18);
  const modesForPsd: PsdModeSpec[] = (activeModes.length > 0 ? activeModes : shellModes.modes.slice(0, 6)).map((m) => {
    const wr = 2 * Math.PI * m.frequencyHz;
    // Normalized stiffness-scaled modal stress factor: inextensional shell ovaling bending scales ~ (D/t)^2
    const modeCoupling = m.circOrderN === 2 ? 1.0 : m.circOrderN === 3 ? 0.82 : 0.55;
    return {
      frequencyHz: m.frequencyHz,
      dampingRatio: input.dampingRatio,
      modalMassKg: 1.0,
      modalParticipation: modeCoupling,
      modalStressPa: wr * wr * 0.004 * dt * dt,
    };
  });

  const psdFatigue = solveModalPsdFatigueTs({
    modes: modesForPsd,
    inputPsd,
    freqMinHz: fMin,
    freqMaxHz: fMax,
    numFreqSteps: 220,
    weldClass: input.weldClass,
    scf: input.scf,
    wallThicknessMm: input.wallThicknessMm,
    exposureHours: input.exposureHours,
  });

  return {
    shellModes,
    acousticRmsPressurePa:Number(pRmsPa.toFixed(1)), acousticPsdVariancePa2, acousticTargetVariancePa2:pRmsPa*pRmsPa, modelAuthority:"analytical-shell-heuristic-fatigue-screen",
    psdFatigue,
  };
}

/** IIW / DNV-RP-C203 weld-toe structural hot-spot stress extrapolation. */
export function extrapolateHotspotStressTs(input: HotspotExtrapInput): HotspotExtrapOutput {
  if(!Number.isFinite(input.sigma04tMpa)||!Number.isFinite(input.sigma10tMpa)||[input.sigma09tMpa,input.sigma14tMpa].some(v=>v!==undefined&&!Number.isFinite(v)))throw Error("Hot-spot stress components must be finite."); const linear=1.67*input.sigma04tMpa-0.67*input.sigma10tMpa;
  const quad =
    input.sigma09tMpa !== undefined && input.sigma14tMpa !== undefined
      ? (2.52*input.sigma04tMpa-2.24*input.sigma09tMpa+.72*input.sigma14tMpa)
      : undefined;
  return {
    linearHotspotMpa: Number(linear.toFixed(3)),
    quadraticHotspotMpa: quad !== undefined ? Number(quad.toFixed(3)) : undefined,
    governingHotspotMpa: Number((quad !== undefined ? (Math.abs(quad)>Math.abs(linear)?quad:linear) : linear).toFixed(3)),
  };
}

export class ShellPsdEngine implements ShellPsdPort {
  evaluateCylinderShellModes(spec: CylinderShellSpec): CylinderShellModalResult {
    return evaluateCylinderShellModesTs(spec);
  }
  solveModalPsdFatigue(spec: ModalPsdFatigueSpec): ModalPsdFatigueResult {
    return solveModalPsdFatigueTs(spec);
  }
  evaluateAivJunctionPsd(input: AivJunctionPsdInput): AivJunctionPsdOutput {
    return evaluateAivJunctionPsdTs(input);
  }
  extrapolateHotspotStress(input: HotspotExtrapInput): HotspotExtrapOutput {
    return extrapolateHotspotStressTs(input);
  }
}
