import {solvePressureControlledFlash} from "./pressureControlledFlash";
import {runCompressibleCavityControl} from "./compressibleCavityClient";
import type {EquilibriumFlashSource,EquilibriumFlashSettings,CompressibleCavityControlSpec} from "@g3d/core-contracts";
import {createPulseTransferControl} from "./pulseTransferControl";
import {auditTractionImpulse} from "./tractionImpulse";
import {solvePulseBeamControl} from "./pulseBeamControl";
import {solveSolidTransient} from "./solidTransient";
import type {SolidTransientInput} from "@g3d/core-contracts";
import {solveWetStraightPipeModal} from "./wetStraightPipeModal";
import type {WetStraightPipeSettings} from "@g3d/core-contracts";
import {compareTractionSampling} from "./tractionSampling";
import {solveDynamicShellModal} from "./dynamicShellModal";
import {evaluateDynamicGaugeFatigue} from "./dynamicGaugeFatigue";
import type {SurfaceTractionDynamicResult,DynamicGaugeFatigueSettings} from "@g3d/core-contracts";
import {solveSurfaceTractionDynamic} from "./surfaceTractionDynamic";
import type {SurfaceTractionHistory,SurfaceTractionDynamicSettings} from "@g3d/core-contracts";
import {extrapolateSignedWeldGauge} from "./signedWeldGauge";
import type {SignedWeldGaugeSource} from "@g3d/core-contracts";
import {transferSurfaceTraction} from "./surfaceTractionTransfer";
import {solveSurfaceTractionShell} from "./surfaceTractionShell";
import type {SurfaceTractionSource,SurfaceTractionShellSettings} from "@g3d/core-contracts";
import {reviewPressureField} from "./reviewedPressureField";
import type {ReviewedPressureFieldSpec} from "@g3d/core-contracts";
import {solveReviewedForceSpectrum} from "./reviewedForceSpectrum";
import type {ReviewedForceHistorySpec} from "@g3d/core-contracts";
import {solveElbowPlugMomentum} from "./elbowPlugMomentum";
import type {ElbowPlugMomentumSpec} from "@g3d/core-contracts";
import type {
  AcousticElementSpec,
  AcousticFreqPoint,
  AcousticTmmResult,
  AcousticTmmSpec,
  FluidDynamicsPort,
  ModalTransientPoint,
  ModalTransientResult,
  ModalTransientSpec,
  PipeSpanModalResult,
  PipeSpanModalSpec,
  WaterHammerMocResult,
  WaterHammerMocSpec,
  WaterHammerTimePoint,
} from "@g3d/core-contracts";
interface Cpx { re: number; im: number; }
const cNew = (re: number, im = 0): Cpx => ({ re, im });
const cAdd = (a: Cpx, b: Cpx): Cpx => ({ re: a.re + b.re, im: a.im + b.im });
const cSub = (a: Cpx, b: Cpx): Cpx => ({ re: a.re - b.re, im: a.im - b.im });
const cMul = (a: Cpx, b: Cpx): Cpx => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const cDiv = (a: Cpx, b: Cpx): Cpx => {
  const d = Math.max(1e-30, b.re * b.re + b.im * b.im);
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};
const cAbs = (a: Cpx): number => Math.hypot(a.re, a.im);
const cCosh = (z: Cpx): Cpx => ({ re: Math.cosh(z.re) * Math.cos(z.im), im: Math.sinh(z.re) * Math.sin(z.im) });
const cSinh = (z: Cpx): Cpx => ({ re: Math.sinh(z.re) * Math.cos(z.im), im: Math.cosh(z.re) * Math.sin(z.im) });
interface Tm2 { a: Cpx; b: Cpx; c: Cpx; d: Cpx; }
const tmId = (): Tm2 => ({ a: cNew(1), b: cNew(0), c: cNew(0), d: cNew(1) });
const tmMul = (x: Tm2, y: Tm2): Tm2 => ({
  a: cAdd(cMul(x.a, y.a), cMul(x.b, y.c)),
  b: cAdd(cMul(x.a, y.b), cMul(x.b, y.d)),
  c: cAdd(cMul(x.c, y.a), cMul(x.d, y.c)),
  d: cAdd(cMul(x.c, y.b), cMul(x.d, y.d)),
});
function buildElementMatrix(el: AcousticElementSpec, rho: number, c: number, omega: number): { tm: Tm2; area: number } {
  if (el.kind === "pipe") {
    const d = Math.max(0.005, el.innerDiameterMm * 0.001);
    const area = 0.25 * Math.PI * d * d;
    const zc = (rho * c) / area;
    const k = omega / c;
    const alpha = Math.max(1e-4, el.dampingFactor ?? 0.015) * k;
    const gl = cNew(alpha * el.lengthM, k * el.lengthM);
    const ch = cCosh(gl);
    const sh = cSinh(gl);
    return {
      tm: { a: ch, b: cMul(cNew(-zc), sh), c: cMul(cNew(-1 / zc), sh), d: ch },
      area,
    };
  }
  if (el.kind === "orifice") {
    return { tm: { a: cNew(1), b: cNew(-Math.max(0, el.resistancePaSM3)), c: cNew(0), d: cNew(1) }, area: 0 };
  }
  if (el.kind === "closed_side_branch") {
    const d = Math.max(0.005, el.innerDiameterMm * 0.001);
    const area = 0.25 * Math.PI * d * d;
    const zc = (rho * c) / area;
    const k = omega / c;
    const gl = cNew(0.012 * k * el.lengthM, k * el.lengthM);
    const y = cDiv(cDiv(cSinh(gl), cCosh(gl)), cNew(zc));
    return { tm: { a: cNew(1), b: cNew(0), c: cNew(-y.re, -y.im), d: cNew(1) }, area: 0 };
  }
  const yIm = (omega * Math.max(1e-6, el.volumeM3)) / (rho * c * c);
  return { tm: { a: cNew(1), b: cNew(0), c: cNew(0, -yIm), d: cNew(1) }, area: 0 };
}
export function solveAcousticTmmTs(spec: AcousticTmmSpec): AcousticTmmResult {
  const rho = Math.max(0.1, spec.fluidDensityKgM3);
  const c = Math.max(20, spec.speedOfSoundMs);
  const pLine = Math.max(1e4, spec.linePressurePa);
  const q0 = cNew(spec.sourceFlowAmplitudeM3S);

  const firstPipe = spec.elements.find((e) => e.kind === "pipe");
  const lastPipe = [...spec.elements].reverse().find((e) => e.kind === "pipe");
  const refIdMm = firstPipe?.kind === "pipe" ? firstPipe.innerDiameterMm : 150;
  const lastD = (lastPipe?.kind === "pipe" ? lastPipe.innerDiameterMm : 150) * 0.001;
  const zAnechoic = (rho * c) / Math.max(1e-6, 0.25 * Math.PI * lastD * lastD);
  const pBar = Math.max(1, pLine / 1e5);

  const steps = Math.max(20, Math.min(1200, Math.round(spec.numFreqSteps)));
  const spectrum: AcousticFreqPoint[] = [];
  let peakPp = 0, peakPct = 0, peakFreq = spec.freqMinHz, peakForce = 0;
  let allPass = true;

  for (let i = 0; i <= steps; i += 1) {
    const f = spec.freqMinHz + (spec.freqMaxHz - spec.freqMinHz) * (i / steps);
    const omega = 2 * Math.PI * Math.max(0.05, f);
    const mats = spec.elements.map((el) => buildElementMatrix(el, rho, c, omega));
    let tot = tmId();
    for (const m of mats) tot = tmMul(m.tm, tot);

    let p0: Cpx;
    if (spec.outletBc === "open") {
      p0 = cDiv(cSub(cNew(0), cMul(tot.b, q0)), tot.a);
    } else if (spec.outletBc === "closed") {
      p0 = cDiv(cSub(cNew(0), cMul(tot.d, q0)), tot.c);
    } else {
      const z = cNew(zAnechoic);
      p0 = cDiv(cMul(cSub(cMul(z, tot.d), tot.b), q0), cSub(tot.a, cMul(z, tot.c)));
    }

    let curP = p0, curQ = q0;
    let maxAmp = cAbs(curP), maxF = 0;
    for (const m of mats) {
      const nextP = cAdd(cMul(m.tm.a, curP), cMul(m.tm.b, curQ));
      const nextQ = cAdd(cMul(m.tm.c, curP), cMul(m.tm.d, curQ));
      maxAmp = Math.max(maxAmp, cAbs(nextP));
      if (m.area > 0) maxF = Math.max(maxF, cAbs(cSub(curP, nextP)) * m.area);
      curP = nextP;
      curQ = nextQ;
    }

    const ppPa = 2 * maxAmp;
    const ppPct = (ppPa / pLine) * 100;
    const apiLim = Math.max(0.5, Math.min(7.0, 400 / Math.sqrt(pBar * refIdMm * Math.max(1, f))));
    if (ppPct > apiLim) allPass = false;
    if (ppPa > peakPp) { peakPp = ppPa; peakPct = ppPct; peakFreq = f; }
    if (maxF > peakForce) peakForce = maxF;

    spectrum.push({
      frequencyHz: Number(f.toFixed(3)),
      maxPulsationPpPa: ppPa,
      maxPulsationPctLine: ppPct,
      api618LimitPct: apiLim,
      maxShakingForceN: maxF,
    });
  }

  const acousticModesHz: number[] = [];
  for (let i = 1; i < spectrum.length - 1; i += 1) {
    const cVal = spectrum[i].maxPulsationPpPa;
    if (cVal > spectrum[i - 1].maxPulsationPpPa && cVal > spectrum[i + 1].maxPulsationPpPa && cVal > peakPp * 0.15) {
      acousticModesHz.push(spectrum[i].frequencyHz);
    }
  }

  return {
    spectrum,
    acousticModesHz,
    peakFrequencyHz: peakFreq,
    peakPulsationPpPa: peakPp,
    peakPulsationPct: peakPct,
    peakShakingForceN: peakForce,
    passesApi618: allPass,
  };
}

export function solveWaterHammerMocTs(spec: WaterHammerMocSpec): WaterHammerMocResult {
  const d = Math.max(0.005, spec.innerDiameterMm * 0.001);
  const t = Math.max(0.0005, spec.wallThicknessMm * 0.001);
  const area = 0.25 * Math.PI * d * d;
  const rho = Math.max(1, spec.fluidDensityKgM3);
  const g = 9.80665;

  const waveSpeed =
    spec.waveSpeedOverrideMs ??
    Math.sqrt(
      spec.fluidBulkModulusPa /
        (rho * (1 + (spec.fluidBulkModulusPa / Math.max(1e6, spec.pipeYoungsModulusPa)) * (d / t) * 0.91))
    );

  const nReaches = Math.max(8, Math.min(120, Math.round(spec.numReaches)));
  const dx = Math.max(0.1, spec.pipeLengthM) / nReaches;
  const dt = dx / waveSpeed;
  const nSteps = Math.max(10, Math.min(3000, Math.ceil(Math.max(dt * 4, spec.simulationTimeS) / dt)));

  const bImp = waveSpeed / (g * area);
  const rFric = (Math.max(0, spec.darcyFriction) * dx) / (2 * g * d * area * area);
  const hRes = spec.reservoirPressurePa / (rho * g);
  const hVap = (spec.vaporPressurePa ?? 2339) / (rho * g);
  const q0 = spec.initialVelocityMs * area;

  let h = new Float64Array(nReaches + 1);
  let q = new Float64Array(nReaches + 1);
  for (let i = 0; i <= nReaches; i += 1) {
    h[i] = Math.max(hVap, hRes - i * rFric * q0 * Math.abs(q0));
    q[i] = q0;
  }

  const hValve0 = Math.max(hVap + 0.1, h[nReaches]);
  const cv0 = Math.abs(q0) > 1e-12 ? (q0 * q0) / hValve0 : 0;

  let hNext = new Float64Array(nReaches + 1);
  let qNext = new Float64Array(nReaches + 1);
  const midIdx = Math.floor(nReaches / 2);
  const strideOut = Math.max(1, Math.floor(nSteps / 240));

  const history: WaterHammerTimePoint[] = [];
  let peakP = spec.reservoirPressurePa, minP = spec.reservoirPressurePa, peakThrust = 0;
  let cavitation = false;

  for (let step = 0; step <= nSteps; step += 1) {
    const pValve = h[nReaches] * rho * g;
    const pMid = h[midIdx] * rho * g;
    const pInlet = h[0] * rho * g;
    const thrust = (pValve - pInlet) * area;

    if (pValve > peakP) peakP = pValve;
    if (pMid > peakP) peakP = pMid;
    if (pValve < minP) minP = pValve;
    if (pMid < minP) minP = pMid;
    if (Math.abs(thrust) > peakThrust) peakThrust = Math.abs(thrust);

    if (step % strideOut === 0 || step === nSteps) {
      history.push({
        timeS: step * dt,
        valvePressurePa: pValve,
        midpointPressurePa: pMid,
        valveVelocityMs: q[nReaches] / area,
        unbalancedThrustN: thrust,
      });
    }
    if (step === nSteps) break;

    const cm0 = h[1] - bImp * q[1] + rFric * q[1] * Math.abs(q[1]);
    hNext[0] = hRes;
    qNext[0] = (hRes - cm0) / bImp;

    for (let i = 1; i < nReaches; i += 1) {
      const cp = h[i - 1] + bImp * q[i - 1] - rFric * q[i - 1] * Math.abs(q[i - 1]);
      const cm = h[i + 1] - bImp * q[i + 1] + rFric * q[i + 1] * Math.abs(q[i + 1]);
      let hi = 0.5 * (cp + cm);
      if (hi <= hVap) { hi = hVap; cavitation = true; }
      hNext[i] = hi;
      qNext[i] = (cp - cm) / (2 * bImp);
    }

    const tNext = (step + 1) * dt;
    const tau = spec.valveClosureTimeS <= 1e-9 ? 0 : Math.max(0, Math.min(1, 1 - tNext / spec.valveClosureTimeS));
    const cpV = h[nReaches - 1] + bImp * q[nReaches - 1] - rFric * q[nReaches - 1] * Math.abs(q[nReaches - 1]);
    if (tau <= 1e-9 || cv0 <= 1e-18) {
      qNext[nReaches] = 0;
      let hv = cpV;
      if (hv <= hVap) { hv = hVap; cavitation = true; }
      hNext[nReaches] = hv;
    } else {
      const cv = tau * tau * cv0;
      const coeffB = cv * bImp;
      const qv = 0.5 * (-coeffB + Math.sqrt(coeffB * coeffB + 4 * cv * Math.max(0, cpV)));
      let hv = cpV - bImp * qv;
      if (hv <= hVap) { hv = hVap; cavitation = true; }
      qNext[nReaches] = qv;
      hNext[nReaches] = hv;
    }

    [h, hNext] = [hNext, h];
    [q, qNext] = [qNext, q];
  }

  return {
    waveSpeedMs: waveSpeed,
    criticalTime2LaS: (2 * spec.pipeLengthM) / waveSpeed,
    joukowskySurgePa: rho * waveSpeed * Math.abs(spec.initialVelocityMs),
    peakPressurePa: peakP,
    minPressurePa: minP,
    peakThrustN: peakThrust,
    cavitationOccurred: cavitation,
    dtS: dt,
    history,
  };
}

export function solveModalTransientTs(spec: ModalTransientSpec): ModalTransientResult {
  const dt = Math.max(1e-6, spec.dtS);
  const nModes = spec.modes.length;
  const nSteps = spec.forceHistoryN.length;
  const a0 = 4 / (dt * dt), a1 = 2 / dt, a2 = 4 / dt;

  const q = new Float64Array(nModes);
  const qd = new Float64Array(nModes);
  const qdd = new Float64Array(nModes);
  const mArr = new Float64Array(nModes);
  const cArr = new Float64Array(nModes);
  const kArr = new Float64Array(nModes);
  const kEffInv = new Float64Array(nModes);

  for (let r = 0; r < nModes; r += 1) {
    const m = spec.modes[r];
    const mr = Math.max(1e-12, m.modalMassKg);
    const wr = 2 * Math.PI * Math.max(1e-4, m.frequencyHz);
    const kr = mr * wr * wr;
    const cr = 2 * Math.max(0, Math.min(0.99, m.dampingRatio)) * mr * wr;
    mArr[r] = mr; cArr[r] = cr; kArr[r] = kr;
    kEffInv[r] = 1 / (kr + a0 * mr + a1 * cr);
    qdd[r] = (m.forceParticipation * (spec.forceHistoryN[0] ?? 0)) / mr;
  }

  const history: ModalTransientPoint[] = [];
  let peakDisp = 0, peakVel = 0, peakStress = 0, peakForce = 0;

  for (let step = 0; step < nSteps; step += 1) {
    const fApp = spec.forceHistoryN[step];
    if (Math.abs(fApp) > peakForce) peakForce = Math.abs(fApp);

    if (step > 0) {
      for (let r = 0; r < nModes; r += 1) {
        const fr = spec.modes[r].forceParticipation * fApp;
        const rhs = fr + mArr[r] * (a0 * q[r] + a2 * qd[r] + qdd[r]) + cArr[r] * (a1 * q[r] + qd[r]);
        const qNew = rhs * kEffInv[r];
        const qddNew = a0 * (qNew - q[r]) - a2 * qd[r] - qdd[r];
        qd[r] = qd[r] + 0.5 * dt * (qdd[r] + qddNew);
        q[r] = qNew;
        qdd[r] = qddNew;
      }
    }

    let uT = 0, vT = 0, sT = 0;
    for (let r = 0; r < nModes; r += 1) {
      uT += spec.modes[r].dispScale * q[r];
      vT += spec.modes[r].dispScale * qd[r];
      sT += spec.modes[r].stressScalePa * q[r];
    }
    if (Math.abs(uT) > peakDisp) peakDisp = Math.abs(uT);
    if (Math.abs(vT) > peakVel) peakVel = Math.abs(vT);
    if (Math.abs(sT) > peakStress) peakStress = Math.abs(sT);

    history.push({ timeS: step * dt, forceN: fApp, displacementM: uT, velocityMs: vT, stressPa: sT });
  }

  let statEq = 0;
  for (let r = 0; r < nModes; r += 1) {
    statEq += spec.modes[r].dispScale * (spec.modes[r].forceParticipation * peakForce) / kArr[r];
  }
  const statAbs = Math.abs(statEq);
  return {
    peakDisplacementM: peakDisp,
    peakVelocityMs: peakVel,
    peakStressPa: peakStress,
    staticEquivDisplacementM: statAbs,
    dynamicAmplificationFactor: statAbs > 1e-18 ? peakDisp / statAbs : 1,
    history,
  };
}

export function evaluatePipeSpanModalTs(spec: PipeSpanModalSpec): PipeSpanModalResult {
  const L = Math.max(0.1, spec.spanLengthM);
  const ro = (spec.outerDiameterMm * 0.001) * 0.5;
  const t = Math.min(ro * 0.9, Math.max(0.0005, spec.wallThicknessMm * 0.001));
  const ri = Math.max(1e-4, ro - t);
  const aMetal = Math.PI * (ro * ro - ri * ri);
  const aFluid = Math.PI * ri * ri;
  const I = (Math.PI / 4) * (Math.pow(ro, 4) - Math.pow(ri, 4));
  const mMetal = spec.metalDensityKgM3 * aMetal;
  const mFluid = spec.fluidDensityKgM3 * aFluid;
  const mPerM = mMetal + mFluid + Math.max(0, spec.insulationMassKgM ?? 0);

  const m = ri / ro;
  const m2 = m * m;
  const oneM2Sq = (1 + m2) * (1 + m2);
  const kappa = (6 * (1 + spec.poissonsRatio) * oneM2Sq) /
    ((7 + 6 * spec.poissonsRatio) * oneM2Sq + (20 + 12 * spec.poissonsRatio) * m2);

  // Eigenvalue roots beta_n * L for classical beam end conditions
  const betas: Record<PipeSpanModalSpec["boundaryType"], [number, number, number]> = {
    cantilever:    [1.875104, 4.694091, 7.854757],
    pinned_pinned: [Math.PI, 2 * Math.PI, 3 * Math.PI],
    fixed_pinned:  [3.926602, 7.068583, 10.210176],
    fixed_fixed:   [4.730041, 7.853205, 10.995608],
  };

  const gMod = spec.youngsModulusPa / (2 * (1 + spec.poissonsRatio));
  const baseCoeff = Math.sqrt((spec.youngsModulusPa * I) / mPerM) / (2 * Math.PI * L * L);

  // Timoshenko rotary inertia + shear frequency reduction factor: 1 / sqrt(1 + (beta*r_g)^2 * (1 + E/(kappa*G)))
  const rgSq = I / aMetal;
  const shearRatio = spec.youngsModulusPa / (kappa * gMod);
  const freqs = betas[spec.boundaryType].map((bL) => {
    const beta = bL / L;
    const timoFactor = 1 / Math.sqrt(1 + beta * beta * rgSq * (1 + shearRatio));
    return Number((bL * bL * baseCoeff * timoFactor).toFixed(2));
  });

  let b313CharacteristicH: number | undefined;
  let b313FlexibilityK: number | undefined;
  let b313SifInPlane: number | undefined;
  let b313SifOutOfPlane: number | undefined;
  if (spec.bendRadiusM && spec.bendRadiusM > 0) {
    const rm = 0.5 * (ro + ri);
    b313CharacteristicH = Number(((t * spec.bendRadiusM) / (rm * rm)).toFixed(4));
    b313FlexibilityK = Number(Math.max(1, 1.65 / b313CharacteristicH).toFixed(2));
    b313SifInPlane = Number(Math.max(1, 0.9 / Math.pow(b313CharacteristicH, 2 / 3)).toFixed(2));
    b313SifOutOfPlane = Number(Math.max(1, 0.75 / Math.pow(b313CharacteristicH, 2 / 3)).toFixed(2));
  }

  return {
    mode1Hz: freqs[0],
    mode2Hz: freqs[1],
    mode3Hz: freqs[2],
    massPerMeterKgM: Number(mPerM.toFixed(2)),
    fluidMassRatio: Number((mFluid / Math.max(1e-9, mPerM)).toFixed(3)),
    timoshenkoShearFactor: Number(kappa.toFixed(3)),
    b313CharacteristicH,
    b313FlexibilityK,
    b313SifInPlane,
    b313SifOutOfPlane,
  };
}

export class FluidDynamicsEngine implements FluidDynamicsPort {
 solvePressureControlledFlash(source:EquilibriumFlashSource,settings:EquilibriumFlashSettings){return solvePressureControlledFlash(source,settings);}
 solveCompressibleCavityControl(spec:CompressibleCavityControlSpec){return runCompressibleCavityControl(spec);}
 extrapolateSignedWeldGauge(spec:SignedWeldGaugeSource){return extrapolateSignedWeldGauge(spec);}
 transferSurfaceTraction(spec:SurfaceTractionSource){return transferSurfaceTraction(spec);}
 solveSurfaceTractionShell(spec:SurfaceTractionSource,settings:SurfaceTractionShellSettings){return solveSurfaceTractionShell(spec,settings);}
 solveSurfaceTractionDynamic(history:SurfaceTractionHistory,settings:SurfaceTractionDynamicSettings){return solveSurfaceTractionDynamic(history,settings);}
 solveSolidTransient(input:SolidTransientInput){return solveSolidTransient(input);}
 createPulseTransferControl(orientation:1|-1,originX:number,steps:number){return createPulseTransferControl(orientation,originX,steps);}
 auditTractionImpulse(history:SurfaceTractionHistory){return auditTractionImpulse(history);}
 solvePulseBeamControl(orientation:1|-1,steps:number){return solvePulseBeamControl(orientation,steps);}
 solveWetStraightPipeModal(settings:WetStraightPipeSettings){return solveWetStraightPipeModal(settings);}
 compareTractionSampling(history:SurfaceTractionHistory){return compareTractionSampling(history);}
 solveDynamicShellModal(history:SurfaceTractionHistory,settings:SurfaceTractionDynamicSettings){return solveDynamicShellModal(history,settings);}
 evaluateDynamicGaugeFatigue(result:SurfaceTractionDynamicResult,settings:DynamicGaugeFatigueSettings){return evaluateDynamicGaugeFatigue(result,settings);}
  reviewPressureField(spec:ReviewedPressureFieldSpec){return reviewPressureField(spec);}
  solveReviewedForceSpectrum(spec:ReviewedForceHistorySpec){return solveReviewedForceSpectrum(spec);}
  solveElbowPlugMomentum(spec:ElbowPlugMomentumSpec){return solveElbowPlugMomentum(spec);}
  solveAcousticTmm(spec: AcousticTmmSpec): AcousticTmmResult { return solveAcousticTmmTs(spec); }
  solveWaterHammerMoc(spec: WaterHammerMocSpec): WaterHammerMocResult { return solveWaterHammerMocTs(spec); }
  solveModalTransient(spec: ModalTransientSpec): ModalTransientResult { return solveModalTransientTs(spec); }
  evaluatePipeSpanModal(spec: PipeSpanModalSpec): PipeSpanModalResult { return evaluatePipeSpanModalTs(spec); }
}
