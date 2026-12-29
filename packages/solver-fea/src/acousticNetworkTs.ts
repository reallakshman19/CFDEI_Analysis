import type {
  AcousticNetworkResult,
  AcousticNetworkSpec,
  AcousticNetworkSweepPoint,
  AcousticNodePeakResult,
  AcousticReachPeakForce,
  CompressorCylinderSpec,
  CompressorHarmonicOrder,
  CompressorHarmonicResult,
  Vec3,
} from "@g3d/core-contracts";

import { validateAcousticInput, terminationDiameterMm } from "./acousticValidation";

interface Cpx { re: number; im: number; }
const cNew = (re = 0, im = 0): Cpx => ({ re, im });
const cAbs = (a: Cpx) => Math.hypot(a.re, a.im);
const cAdd = (a: Cpx, b: Cpx): Cpx => ({ re: a.re + b.re, im: a.im + b.im });
const cSub = (a: Cpx, b: Cpx): Cpx => ({ re: a.re - b.re, im: a.im - b.im });
const cMul = (a: Cpx, b: Cpx): Cpx => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const cDiv = (a: Cpx, b: Cpx): Cpx => {
  const d = Math.max(1e-30, b.re * b.re + b.im * b.im);
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};
const cCosh = (z: Cpx): Cpx => ({ re: Math.cosh(z.re) * Math.cos(z.im), im: Math.sinh(z.re) * Math.sin(z.im) });
const cSinh = (z: Cpx): Cpx => ({ re: Math.sinh(z.re) * Math.cos(z.im), im: Math.cosh(z.re) * Math.sin(z.im) });

function solveComplexDenseTs(n: number, aIn: Cpx[], bIn: Cpx[]): Cpx[] {
  const a = aIn.map((z) => ({ re: z.re, im: z.im }));
  const b = bIn.map((z) => ({ re: z.re, im: z.im }));
  for (let col = 0; col < n; col += 1) {
    let piv = col, pivMag = cAbs(a[col * n + col]);
    for (let r = col + 1; r < n; r += 1) {
      const m = cAbs(a[r * n + col]);
      if (m > pivMag) { pivMag = m; piv = r; }
    }
    if (pivMag < 1e-24) {
      throw new Error("Singular acoustic admittance; use a physically damped/terminated model or separate frequency.");
    } else if (piv !== col) {
      for (let c = col; c < n; c += 1) {
        const tmp = a[col * n + c]; a[col * n + c] = a[piv * n + c]; a[piv * n + c] = tmp;
      }
      const tb = b[col]; b[col] = b[piv]; b[piv] = tb;
    }
    const diag = a[col * n + col];
    for (let r = col + 1; r < n; r += 1) {
      const f = cDiv(a[r * n + col], diag);
      if (cAbs(f) < 1e-30) continue;
      for (let c = col + 1; c < n; c += 1) a[r * n + c] = cSub(a[r * n + c], cMul(f, a[col * n + c]));
      b[r] = cSub(b[r], cMul(f, b[col]));
    }
  }
  const x: Cpx[] = Array.from({ length: n }, () => cNew());
  for (let r = n - 1; r >= 0; r -= 1) {
    let sum = b[r];
    for (let c = r + 1; c < n; c += 1) sum = cSub(sum, cMul(a[r * n + c], x[c]));
    x[r] = cDiv(sum, a[r * n + r]);
  }
  return x;
}

/** Exact multi-throw reciprocating compressor cylinder harmonic synthesizer (mirrors acoustic_network.rs). */
export function synthesizeCompressorHarmonicsTs(spec: CompressorCylinderSpec): CompressorHarmonicResult {
  const f1 = Math.max(0.1, spec.rpm) / 60;
  const omega = 2 * Math.PI * f1;
  const rCrank = (Math.max(5, spec.strokeMm) * 0.001) * 0.5;
  const lRod = Math.max(rCrank * 2.2, spec.conrodLengthMm * 0.001);
  const lam = rCrank / lRod;

  const dB = Math.max(5, spec.boreMm) * 0.001;
  const dR = Math.min(dB * 0.8, Math.max(0, spec.rodDiameterMm) * 0.001);
  const aHe = 0.25 * Math.PI * dB * dB;
  const aCe = 0.25 * Math.PI * (dB * dB - dR * dR);

  const kPoly = Math.max(1.05, Math.min(1.67, spec.gamma));
  const pr = Math.max(1.05, spec.pressureRatio);
  const cCl = Math.max(0.02, Math.min(0.45, spec.clearanceFraction));
  const etaV = Math.max(0.15, Math.min(0.99, 1 - cCl * (Math.pow(pr, 1 / kPoly) - 1)));
  const xOpenDisc = Math.max(0.05, Math.min(0.95, (1 + cCl) * (1 - Math.pow(pr, -1 / kPoly))));

  const nSamp = 720;
  const qTot = new Float64Array(nSamp);
  for (const deg of spec.throwPhasesDeg) {
    const ph = (deg * Math.PI) / 180;
    for (let s = 0; s < nSamp; s += 1) {
      const th = (2 * Math.PI * s) / nSamp + ph;
      const st = Math.sin(th), ct = Math.cos(th);
      const rad = Math.sqrt(Math.max(1e-6, 1 - lam * lam * st * st));
      const xHe = Math.max(0, Math.min(1, 0.5 * (1 - ct) + (1 - rad) / (2 * lam)));
      const vP = rCrank * omega * (st + (lam * st * ct) / rad);
      if (vP > 0 && xHe >= xOpenDisc) qTot[s] += aHe * vP;
      if (spec.doubleActing && vP < 0 && 1 - xHe >= xOpenDisc) qTot[s] += aCe * -vP;
    }
  }

  let meanQ = 0;
  for (let s = 0; s < nSamp; s += 1) meanQ += qTot[s];
  meanQ /= nSamp;

  const maxOrd = Math.max(1, Math.min(16, Math.round(spec.maxHarmonicOrder)));
  const harmonics: CompressorHarmonicOrder[] = [];
  for (let ord = 1; ord <= maxOrd; ord += 1) {
    let re = 0, im = 0;
    for (let s = 0; s < nSamp; s += 1) {
      const ang = (2 * Math.PI * ord * s) / nSamp;
      re += qTot[s] * Math.cos(ang);
      im -= qTot[s] * Math.sin(ang);
    }
    re *= 2 / nSamp;
    im *= 2 / nSamp;
    harmonics.push({
      order: ord,
      frequencyHz: Number((f1 * ord).toFixed(3)),
      qReM3s: re,
      qImM3s: im,
      amplitudeM3s: Math.hypot(re, im),
    });
  }

  return {
    fundamentalHz: f1,
    meanDischargeFlowM3s: meanQ,
    volumetricEfficiency: etaV,
    harmonics,
  };
}

/** Exact TypeScript mirror of global branched/looped acoustic nodal admittance solver Y(w)*P = Q. */
export function solveBranchedAcousticNetworkTs(spec: AcousticNetworkSpec): AcousticNetworkResult {
  validateAcousticInput(spec);
  const nNodes = spec.nodes.length;
  if (nNodes > 100) throw new Error("Dense TypeScript preview limited to 100 nodes; use Rust WASM.");
  const rho = spec.fluidDensityKgM3;
  const c = spec.speedOfSoundMs;
  const nu = (spec.kinematicViscosityM2s ?? 1.2e-5);
  const pLine = spec.linePressurePa;
  const pBar = Math.max(1, pLine / 1e5);

  let maxIdMm = 50;
  const pipeGeoms = spec.pipes.map((p) => {
    const pa = spec.nodes[p.startNode].positionM;
    const pb = spec.nodes[p.endNode].positionM;
    const dv: Vec3 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    const gLen = Math.hypot(dv[0], dv[1], dv[2]);
    const len = (p.lengthOverrideM ?? gLen);
    const dir: Vec3 = gLen > 1e-6 ? [dv[0] / gLen, dv[1] / gLen, dv[2] / gLen] : [1, 0, 0];
    const dM = p.innerDiameterMm * 0.001;
    const area = 0.25 * Math.PI * dM * dM;
    maxIdMm = Math.max(maxIdMm, p.innerDiameterMm);
    return {
      id: p.id, i: p.startNode, j: p.endNode, len, dir, dM, area,
      zc: (rho * c) / area, damp: (p.dampingFactor ?? 0.012),
    };
  });

  const steps = spec.numFreqSteps;
  const freqs: number[] = [];
  for (let k = 0; k <= steps; k += 1) {
    freqs.push(spec.freqMinHz + (spec.freqMaxHz - spec.freqMinHz) * (k / steps));
  }
  for (const fd of spec.discreteFreqsHz ?? []) {
    if (fd >= spec.freqMinHz && fd <= spec.freqMaxHz) freqs.push(fd);
  }
  freqs.sort((a, b) => a - b);
  const uFreqs: number[] = [];
  for (const f of freqs) {
    if (uFreqs.length === 0 || Math.abs(f - uFreqs[uFreqs.length - 1]) > 1e-5) uFreqs.push(f);
  }

  const spectrum: AcousticNetworkSweepPoint[] = [];
  const nodePeaks: AcousticNodePeakResult[] = spec.nodes.map((n) => ({
    nodeId: n.id, peakFrequencyHz: spec.freqMinHz, peakPulsationPpPa: 0,
    peakPulsationPct: 0, api618LimitPctAtPeak: 7, passesApi618: true,
  }));
  const reachPeaks: AcousticReachPeakForce[] = spec.pipes.map((p) => ({
    pipeId: p.id, peakFrequencyHz: spec.freqMinHz, peakForceN: 0, peakForceVecN: [0, 0, 0],
  }));

  let peakFreq = spec.freqMinHz, peakPp = 0, peakPct = 0, peakForce = 0;
  let allPass = true;

  for (const f of uFreqs) {
    const w = 2 * Math.PI * f;
    const kW = w / c;
    const Y: Cpx[] = Array.from({ length: nNodes * nNodes }, () => cNew());
    const Q: Cpx[] = Array.from({ length: nNodes }, () => cNew());

    for (const pg of pipeGeoms) {
      const alpha = pg.damp * kW + Math.sqrt((nu * w) / (2 * c * c)) / pg.dM;
      const gL = cNew(alpha * pg.len, kW * pg.len);
      const sh = cSinh(gL), ch = cCosh(gL);
      const denom = cMul(cNew(pg.zc), sh);
      const ySelf = cDiv(ch, denom);
      const yMut = cDiv(cNew(-1), denom);
      Y[pg.i * nNodes + pg.i] = cAdd(Y[pg.i * nNodes + pg.i], ySelf);
      Y[pg.j * nNodes + pg.j] = cAdd(Y[pg.j * nNodes + pg.j], ySelf);
      Y[pg.i * nNodes + pg.j] = cAdd(Y[pg.i * nNodes + pg.j], yMut);
      Y[pg.j * nNodes + pg.i] = cAdd(Y[pg.j * nNodes + pg.i], yMut);
    }

    for (const orif of spec.orifices ?? []) {
      const yO = cDiv(cNew(1), cNew(orif.resistancePaSM3, w * (orif.inertanceKgM4 ?? 0)));
      const { startNode: i, endNode: j } = orif;
      Y[i * nNodes + i] = cAdd(Y[i * nNodes + i], yO);
      Y[j * nNodes + j] = cAdd(Y[j * nNodes + j], yO);
      Y[i * nNodes + j] = cSub(Y[i * nNodes + j], yO);
      Y[j * nNodes + i] = cSub(Y[j * nNodes + i], yO);
    }

    const openMask = new Array<boolean>(nNodes).fill(false);
    for (let ni = 0; ni < nNodes; ni += 1) {
      const node = spec.nodes[ni];
      if (node.bottleVolumeM3 && node.bottleVolumeM3 > 0) {
        Y[ni * nNodes + ni] = cAdd(Y[ni * nNodes + ni], cNew(0, (w * node.bottleVolumeM3) / (rho * c * c)));
      }
      if (node.deadLeg && node.deadLeg[0] > 0 && node.deadLeg[1] > 0) {
        const aB = 0.25 * Math.PI * Math.pow(node.deadLeg[1] * 0.001, 2);
        const zcB = (rho * c) / aB;
        const gLb = cNew(0.01 * kW * node.deadLeg[0], kW * node.deadLeg[0]);
        const yDl = cDiv(cDiv(cSinh(gLb), cCosh(gLb)), cNew(zcB));
        Y[ni * nNodes + ni] = cAdd(Y[ni * nNodes + ni], yDl);
      }
      if (node.bcKind === "open") openMask[ni] = true;
      else if (node.bcKind === "anechoic") {
        const aA = 0.25 * Math.PI * Math.pow(terminationDiameterMm(spec, ni) * 0.001, 2);
        Y[ni * nNodes + ni] = cAdd(Y[ni * nNodes + ni], cNew(aA / (rho * c), 0));
      }
    }

    for (const s of spec.sources) {
      Q[s.nodeIndex] = cAdd(Q[s.nodeIndex], cNew(s.qReM3s, s.qImM3s));
    }
    const originalY = Y.slice(), originalQ = Q.slice();
    for (let ni = 0; ni < nNodes; ni += 1) {
      if (!openMask[ni]) continue;
      for (let cI = 0; cI < nNodes; cI += 1) { Y[ni * nNodes + cI] = cNew(); Y[cI * nNodes + ni] = cNew(); }
      Y[ni * nNodes + ni] = cNew(1, 0);
      Q[ni] = cNew();
    }

    const pNodes = solveComplexDenseTs(nNodes, Y, Q);
    if (pNodes.some(p => !Number.isFinite(p.re) || !Number.isFinite(p.im))) throw new Error("Non-finite acoustic solution.");
    let continuityRelError = 0, sourcePowerW = 0, absorbedPowerW = 0;
    for (let i = 0; i < nNodes; i++) {
      let yp = cNew(), scale = 0;
      for (let j = 0; j < nNodes; j++) {const t = cMul(originalY[i*nNodes+j],pNodes[j]); yp = cAdd(yp,t); scale += cAbs(t);}
      const p = pNodes[i], q = originalQ[i];
      if (!openMask[i]) continuityRelError = Math.max(continuityRelError,cAbs(cSub(yp,q))/Math.max(scale,cAbs(q),1e-18));
      sourcePowerW += .5*(p.re*q.re+p.im*q.im); absorbedPowerW += .5*(p.re*yp.re+p.im*yp.im);
    }
    if (!Number.isFinite(continuityRelError) || continuityRelError > 1e-7) throw new Error(`Acoustic continuity residual exceeds tolerance at ${f} Hz.`);
    const nodePpPa = pNodes.map((p) => 2 * cAbs(p));
    const maxPp = Math.max(...nodePpPa);
    const maxPct = (maxPp / pLine) * 100;
    const apiLim = Math.max(0.5, Math.min(7.0, 400 / Math.sqrt(pBar * maxIdMm * Math.max(1, f))));
    if (maxPct > apiLim) allPass = false;
    if (maxPp > peakPp) { peakPp = maxPp; peakPct = maxPct; peakFreq = f; }

    for (let ni = 0; ni < nNodes; ni += 1) {
      const pctN = (nodePpPa[ni] / pLine) * 100;
      if (nodePpPa[ni] > nodePeaks[ni].peakPulsationPpPa) {
        nodePeaks[ni].peakPulsationPpPa = nodePpPa[ni];
        nodePeaks[ni].peakPulsationPct = pctN;
        nodePeaks[ni].peakFrequencyHz = f;
        nodePeaks[ni].api618LimitPctAtPeak = apiLim;
      }
      if (pctN > apiLim) nodePeaks[ni].passesApi618 = false;
    }

    let maxF = 0;
    for (let pi = 0; pi < pipeGeoms.length; pi += 1) {
      const pg = pipeGeoms[pi];
      const fMag = cAbs(cSub(pNodes[pg.i], pNodes[pg.j])) * pg.area;
      if (fMag > maxF) maxF = fMag;
      if (fMag > reachPeaks[pi].peakForceN) {
        reachPeaks[pi].peakForceN = fMag;
        reachPeaks[pi].peakFrequencyHz = f;
        reachPeaks[pi].peakForceVecN = [fMag * pg.dir[0], fMag * pg.dir[1], fMag * pg.dir[2]];
      }
    }
    if (maxF > peakForce) peakForce = maxF;
    spectrum.push({ frequencyHz: f, maxPulsationPpPa: maxPp, maxPulsationPct: maxPct, api618LimitPct: apiLim, maxShakingForceN: maxF, nodePpPa, nodePressureRePa: pNodes.map(p=>p.re), nodePressureImPa: pNodes.map(p=>p.im), continuityRelError, sourcePowerW, absorbedPowerW });
  }

  const acousticModesHz: number[] = [];
  for (let i = 1; i < spectrum.length - 1; i += 1) {
    const v = spectrum[i].maxPulsationPpPa;
    if (v > spectrum[i - 1].maxPulsationPpPa && v > spectrum[i + 1].maxPulsationPpPa && v > peakPp * 0.12) {
      acousticModesHz.push(spectrum[i].frequencyHz);
    }
  }

  return {
    nodeCount: nNodes, pipeCount: spec.pipes.length,
    peakFrequencyHz: peakFreq, peakPulsationPpPa: peakPp, peakPulsationPct: peakPct,
    peakShakingForceN: peakForce, passesApi618: allPass, acousticModesHz,
    nodePeaks, reachPeakForces: reachPeaks, spectrum,
  };
}
