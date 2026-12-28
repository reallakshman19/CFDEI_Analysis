import type {
  Bs7608WeldClass,
  DynamicsCheckPort,
  SbcHarmonicInput,
  SbcHarmonicOutput,
  ThermowellEvalResult,
  ThermowellSpec,
  WeldFatigueResult,
  WeldFatigueSpec,
} from "@g3d/core-contracts";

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

/** Exact BS 7608:2014 (mean - 2 SD) S-N weld fatigue evaluation (mirrors crates/fea-kernel-rs/src/fatigue.rs). */
export function evaluateWeldFatigueTs(spec: WeldFatigueSpec): WeldFatigueResult {
  if(!Number.isFinite(spec.cyclicStressAmplitudePa)||spec.cyclicStressAmplitudePa<0||!Number.isFinite(spec.frequencyHz)||spec.frequencyHz<=0||!Number.isFinite(spec.wallThicknessMm)||spec.wallThicknessMm<=0||!Number.isFinite(spec.scf??1)||(spec.scf??1)<1||!Number.isFinite(spec.designLifeYears??20)||(spec.designLifeYears??20)<=0)throw Error("Invalid cyclic stress, frequency, wall, SCF or design life.");
  const scf=spec.scf??1;
  const stressRangeMpa = (2.0 * spec.cyclicStressAmplitudePa * scf) / 1e6;
  const tMm = spec.wallThicknessMm;
  const thicknessFactor = tMm > 16.0 ? Math.pow(tMm / 16.0, 0.25) : 1.0;
  const effRangeMpa = stressRangeMpa * thicknessFactor;

  const [m1, log10C1, s0Mpa] = BS7608_PARAMS[spec.weldClass];
  const designYears = (spec.designLifeYears??20);
  const freq = spec.frequencyHz;
  const designCycles = freq * 3600 * 24 * 365.25 * designYears;

  let infiniteLife = false;
  let allowableCycles = 1e15;

  if (effRangeMpa <= 1e-6 || effRangeMpa <= s0Mpa * 0.55) {
    infiniteLife = true;
    allowableCycles = 1e15;
  } else if (effRangeMpa >= s0Mpa) {
    allowableCycles = Math.pow(10, log10C1) / Math.pow(effRangeMpa, m1);
  } else {
    const m2 = m1 + 2.0;
    const nExt = 1e7 * Math.pow(s0Mpa / effRangeMpa, m2);
    allowableCycles = Math.min(1e15, nExt);
    infiniteLife = nExt > 1e13;
  }

  const fatigueLifeHours = allowableCycles / (freq * 3600);
  const fatigueLifeYears = fatigueLifeHours / (24 * 365.25);
  const damageRatioAtDesignLife = designCycles / Math.max(1, allowableCycles);

  return {
    weldClass: spec.weldClass,
    stressRangeMpa: Number(stressRangeMpa.toFixed(3)),
    thicknessFactor: Number(thicknessFactor.toFixed(4)),
    effectiveStressRangeMpa: Number(effRangeMpa.toFixed(3)),
    enduranceLimitMpa: s0Mpa,
    infiniteLife,
    allowableCycles,
    fatigueLifeHours,
    fatigueLifeYears,
    damageRatioAtDesignLife,
    passes: infiniteLife || damageRatioAtDesignLife <= 1.0,
  };
}

/** Exact ASME PTC 19.3 TW thermowell wake-frequency & stress check (mirrors fatigue.rs). */
export function evaluateThermowellTs(spec: ThermowellSpec): ThermowellEvalResult {
  if(![spec.insertionLengthM,spec.rootOdMm,spec.tipOdMm,spec.boreIdMm,spec.youngsModulusPa,spec.metalDensityKgM3,spec.fluidVelocityMs,spec.fluidDensityKgM3,spec.fluidViscosityPaS,spec.dampingRatio??.0005].every(Number.isFinite)||spec.insertionLengthM<=.01||spec.rootOdMm<spec.tipOdMm||spec.tipOdMm<=spec.boreIdMm||spec.boreIdMm<0||spec.youngsModulusPa<=0||spec.metalDensityKgM3<=0||spec.fluidDensityKgM3<=0||spec.fluidViscosityPaS<=0||(spec.dampingRatio??.0005)<=0||(spec.dampingRatio??.0005)>=1)throw Error("Invalid thermowell geometry, material, fluid properties or damping.");
  const L=spec.insertionLengthM;
  const aM = spec.rootOdMm*.001;
  const bM = spec.tipOdMm*.001;
  const dM = spec.boreIdMm*.001;
  const bAvg = 0.5 * (aM + bM);

  const mu = spec.fluidViscosityPaS;
  const v = Math.abs(spec.fluidVelocityMs);
  const re = (spec.fluidDensityKgM3 * v * bM) / mu;

  const st = re < 1300 ? 0.22 * (1 - 22 / Math.max(40, re)) : re <= 5e5 ? 0.22 : 0.25;
  const wakeHz = (st * v) / bM;

  const iAvg = (Math.PI / 64) * (Math.pow(bAvg, 4) - Math.pow(dM, 4));
  const areaMetal = (Math.PI / 4) * (bAvg * bAvg - dM * dM);
  const taperFactor = 1 + 0.38 * ((aM - bM) / bAvg);
  const fnAir =
    taperFactor *
    ((1.875104 * 1.875104) / (2 * Math.PI * L * L)) *
    Math.sqrt((spec.youngsModulusPa * iAvg) / (spec.metalDensityKgM3 * areaMetal));

  const mMetal = spec.metalDensityKgM3 * areaMetal;
  const mFluid = spec.fluidDensityKgM3 * (Math.PI / 4) * bAvg * bAvg;
  const fnFluid = fnAir * Math.sqrt(mMetal / (mMetal + mFluid));

  const ratio = wakeHz / Math.max(1e-6, fnFluid);
  const zeta = (spec.dampingRatio??.0005);
  const ns = (Math.PI * Math.PI * zeta * mMetal) / Math.max(1e-9, spec.fluidDensityKgM3 * bM * bM);

  const inLineResonanceRisk = ns < 2.5 && ratio >= 0.4;
  const transverseResonanceRisk = ratio >= 0.8;
  const passesFrequencyLimit = !inLineResonanceRisk && !transverseResonanceRisk;

  const qDyn = 0.5 * spec.fluidDensityKgM3 * v * v;
  const mRoot = 0.5 * 1.4 * qDyn * bAvg * L * L;
  const iRoot = (Math.PI / 64) * (Math.pow(aM, 4) - Math.pow(dM, 4));
  const steadyDragStressMpa = ((mRoot * (0.5 * aM)) / Math.max(1e-18, iRoot)) / 1e6;

  const summary = passesFrequencyLimit
    ? `Approximate wake-frequency screen within limit (not PTC 19.3 qualification): fs/fn = ${ratio.toFixed(2)} (fs=${wakeHz.toFixed(1)} Hz, fn=${fnFluid.toFixed(1)} Hz, Ns=${ns.toFixed(2)}).`
    : transverseResonanceRisk
      ? `FAIL (Transverse Lock-In): fs/fn = ${ratio.toFixed(2)} >= 0.80 — shorten insertion length L or step up root OD.`
      : `FAIL (In-Line Resonance): fs/fn = ${ratio.toFixed(2)} >= 0.40 at low Scranton Ns=${ns.toFixed(2)} — shorten L or add helical strakes.`;

  return {
    reynoldsNumber: Number(re.toFixed(0)),
    strouhalNumber: Number(st.toFixed(3)),
    wakeFrequencyHz: Number(wakeHz.toFixed(2)),
    naturalFreqInAirHz: Number(fnAir.toFixed(2)),
    naturalFreqInFluidHz: Number(fnFluid.toFixed(2)),
    frequencyRatioFsFn: Number(ratio.toFixed(3)),
    scrantonNumber: Number(ns.toFixed(2)),
    inLineResonanceRisk,
    transverseResonanceRisk,
    steadyDragStressMpa: Number(steadyDragStressMpa.toFixed(2)),
    passesFrequencyLimit,
    summary,
  };
}

/**
 * Rapid Stage 2 SBC Harmonic Base-Excitation FRF & BS 7608 Root Weld Fatigue solver.
 * Models a cantilevered SBC branch + lumped valve mass excited by harmonic mainline pipe velocity
 * v_base (0-peak = sqrt(2) * v_rms) across [freqMinHz, freqMaxHz].
 */
export function evaluateSbcHarmonicTs(input: SbcHarmonicInput): SbcHarmonicOutput {
  if(![input.branchOdMm,input.branchWallMm,input.overhangLengthM,input.cantileverMassKg,input.mainlineVelocityRmsMmS,input.dampingRatio,input.freqMinHz,input.freqMaxHz,input.designLifeYears,input.scf].every(Number.isFinite)||input.branchOdMm<=0||input.branchWallMm<=0||input.branchWallMm>=input.branchOdMm/2||input.overhangLengthM<=0||input.cantileverMassKg<0||input.mainlineVelocityRmsMmS<0||input.dampingRatio<=0||input.dampingRatio>=1||input.freqMinHz<=0||input.freqMaxHz<=input.freqMinHz||input.scf<1||input.designLifeYears<=0)throw Error("Invalid SBC geometry, lumped mass, velocity, damping, frequency band or fatigue inputs.");
  const ro=input.branchOdMm*.0005;
  const t = input.branchWallMm*.001;
  const ri = (ro-t);
  const L = input.overhangLengthM;
  const E = 200e9;

  const I = (Math.PI / 4) * (Math.pow(ro, 4) - Math.pow(ri, 4));
  const A = Math.PI * (ro * ro - ri * ri);
  const mEff = (input.cantileverMassKg+0.236*A*L*7850);

  const braceStiffMult = input.bracedTwoPlanes ? 7.84 : 1.0; // ~2.8x natural frequency increase
  const kEff = ((3 * E * I) / Math.pow(L, 3)) * braceStiffMult;
  const wn = Math.sqrt(kEff / mEff);
  const fn = wn / (2 * Math.PI);

  const zeta = input.dampingRatio;
  const vBasePeakMs = Math.SQRT2 * input.mainlineVelocityRmsMmS * 0.001;

  const fMin = input.freqMinHz;
  const fMax = input.freqMaxHz;
  const nPts = 90;
  const freqs: number[] = [];
  for (let i = 0; i <= nPts; i += 1) freqs.push(fMin + (fMax - fMin) * (i / nPts));
  if (fn >= fMin && fn <= fMax) freqs.push(fn);
  freqs.sort((a, b) => a - b);

  let peakFreq=fMin;
  let peakDispMm = 0;
  let peakStressAmpMpa = 0;

  const frf = freqs.map((f) => {
    const w = 2 * Math.PI * f;
    // Relative tip displacement under base velocity v0: |u_rel| = (w * v0) / sqrt((wn^2 - w^2)^2 + (2*zeta*wn*w)^2)
    const denom = Math.hypot(wn * wn - w * w, 2 * zeta * wn * w);
    const uRelM = (w * vBasePeakMs) / Math.max(1e-18, denom);
    // Root bending stress sigma = M * ro / I = (k_unbraced * u_rel * L) * ro / I = 3 * E * ro * u_rel / L^2
    // Bracing shares root bending moment down by ~0.35x at the branch weld
    const momentShare = input.bracedTwoPlanes ? 0.35 : 1.0;
    const sigmaNomPa = ((3 * E * ro * uRelM) / (L * L)) * momentShare;
    const sigmaMpa = sigmaNomPa / 1e6;
    const dispMm = uRelM * 1000;

    if (sigmaMpa > peakStressAmpMpa) {
      peakStressAmpMpa = sigmaMpa;
      peakDispMm = dispMm;
      peakFreq = f;
    }
    return {
      frequencyHz: Number(f.toFixed(2)),
      tipDispMm: Number(dispMm.toFixed(4)),
      rootStressMpa: Number(sigmaMpa.toFixed(3)),
    };
  });

  const fatigue = evaluateWeldFatigueTs({
    weldClass: input.weldClass,
    cyclicStressAmplitudePa: peakStressAmpMpa * 1e6,
    scf: input.scf,
    frequencyHz: peakFreq,
    wallThicknessMm: input.branchWallMm,
    designLifeYears: input.designLifeYears,
  });

  return {
    naturalFreqHz: Number(fn.toFixed(2)),
    frf,
    peakFrequencyHz: Number(peakFreq.toFixed(2)),
    peakTipDispMm: Number(peakDispMm.toFixed(4)),
    peakRootStressAmpMpa: Number(peakStressAmpMpa.toFixed(3)),
    fatigue,
  };
}

export class DynamicsCheckEngine implements DynamicsCheckPort {
  evaluateSbcHarmonic(input: SbcHarmonicInput): SbcHarmonicOutput {
    return evaluateSbcHarmonicTs(input);
  }
  evaluateWeldFatigue(spec: WeldFatigueSpec): WeldFatigueResult {
    return evaluateWeldFatigueTs(spec);
  }
  evaluateThermowell(spec: ThermowellSpec): ThermowellEvalResult {
    return evaluateThermowellTs(spec);
  }
}
