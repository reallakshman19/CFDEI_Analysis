import type { AirValveSpec, PumpTripSpec, ReliefValveSpec } from "@g3d/core-contracts";

const SUTER_WH = [
  1.28, 0.92, 0.50, -0.05, -0.58, -0.62, -0.30, 0.20, 0.65, 0.75, 0.72, 0.78, 0.85, 1.02, 1.18, 1.26, 1.28,
];
const SUTER_WB = [
  0.44, 0.48, 0.50,  0.22, -0.22, -0.68, -0.95, -0.82, -0.45, -0.20, 0.02, 0.35, 0.72, 0.92, 1.05, 0.78, 0.44,
];

/** Wylie & Streeter 4-quadrant Suter dimensionless (H/Hr, T/Tr) evaluator (mirrors surge_network.rs). */
export function evalSuter4QuadrantTs(alpha: number, v: number): [number, number] {
  let th = Math.atan2(v, alpha);
  if (th < 0) th += 2 * Math.PI;
  const idxF = (th / (2 * Math.PI)) * 16;
  const i0 = Math.floor(idxF) % 16;
  const i1 = (i0 + 1) % 16;
  const f = idxF - Math.floor(idxF);
  const wh = SUTER_WH[i0] + f * (SUTER_WH[i1] - SUTER_WH[i0]);
  const wb = SUTER_WB[i0] + f * (SUTER_WB[i1] - SUTER_WB[i0]);
  const r2 = alpha * alpha + v * v;
  return [r2 * wh, r2 * wb];
}

export function stepSuterPumpNodeTs(
  pump: PumpTripSpec,
  omegaPrev: number,
  qPrevPipeIntoPump: number,
  tNext: number,
  dt: number,
  z: number,
  rhoG: number,
  sumCoB: number,
  sumInvB: number
): { hNode: number; qExtOut: number; omegaNext: number; cvClosed: boolean } {
  const wR = (2 * Math.PI * pump.ratedRpm) / 60;
  const hSuct = z + pump.suctionPressurePa / rhoG;
  const qR = Math.max(1e-6, pump.ratedFlowM3s);
  const tR = (rhoG * qR * pump.ratedHeadM) / Math.max(1, 0.8 * wR);
  const qPrevP = -qPrevPipeIntoPump;

  let omegaNext = omegaPrev;
  if (tNext > pump.tripTimeS) {
    const [, tb] = evalSuter4QuadrantTs(omegaPrev / wR, qPrevP / qR);
    const nextW = omegaPrev - ((tR * tb) / Math.max(0.05, pump.inertiaKgM2)) * dt;
    omegaNext = pump.hasCheckValve ? Math.max(0, nextW) : Math.max(-1.8 * wR, Math.min(1.5 * wR, nextW));
  }

  const alpha = omegaNext / wR;
  const hNoFlow = sumInvB > 1e-18 ? sumCoB / sumInvB : hSuct;
  let vCur = Math.max(-2.5, Math.min(2.5, qPrevP / qR));
  for (let it = 0; it < 14; it += 1) {
    const [hRat] = evalSuter4QuadrantTs(alpha, vCur);
    const f = hSuct + pump.ratedHeadM * hRat - (sumCoB + vCur * qR) / Math.max(1e-12, sumInvB);
    if (Math.abs(f) < 1e-5) break;
    const dv = 1e-3;
    const [hP] = evalSuter4QuadrantTs(alpha, vCur + dv);
    const fp = hSuct + pump.ratedHeadM * hP - (sumCoB + (vCur + dv) * qR) / Math.max(1e-12, sumInvB);
    const df = (fp - f) / dv;
    if (Math.abs(df) < 1e-9) break;
    vCur = Math.max(-2.5, Math.min(2.5, vCur - Math.max(-0.35, Math.min(0.35, f / df))));
  }

  if (pump.hasCheckValve && vCur <= 0) {
    return { hNode: hNoFlow, qExtOut: 0, omegaNext, cvClosed: true };
  }
  const qp = vCur * qR;
  return { hNode: (sumCoB + qp) / Math.max(1e-12, sumInvB), qExtOut: -qp, omegaNext, cvClosed: false };
}

export function stepAirValveNodeTs(
  av: AirValveSpec,
  airMassPrev: number,
  airVolPrev: number,
  hPrev: number,
  hVapN: number,
  z: number,
  rhoG: number,
  dt: number,
  sumCoB: number,
  sumInvB: number
): { hNode: number; qExtOut: number; airMassNext: number; airVolNext: number } {
  const cd = Math.max(0.2, Math.min(0.95, av.cd ?? 0.65));
  const aIn = 0.25 * Math.PI * Math.pow(Math.max(2, av.inflowOrificeMm) * 0.001, 2);
  const aOut = 0.25 * Math.PI * Math.pow(Math.max(1, av.outflowOrificeMm) * 0.001, 2);
  const pAtm = 101_325;
  const rAirT = 287.05 * 293.15;
  const rhoAtm = pAtm / rAirT;
  const hTry = sumInvB > 1e-18 ? sumCoB / sumInvB : hPrev;

  if (airMassPrev <= 1e-9 && hTry >= z) {
    return { hNode: hTry, qExtOut: 0, airMassNext: 0, airVolNext: 0 };
  }
  const pPrevAbs = Math.max(15_000, Math.min(20e6, (hPrev - z) * rhoG + pAtm));
  const mDot =
    pPrevAbs < pAtm
      ? cd * aIn * Math.sqrt(2 * rhoAtm * Math.min(0.47 * pAtm, pAtm - pPrevAbs))
      : -cd * aOut * Math.sqrt(2 * (pPrevAbs / rAirT) * Math.min(0.47 * pPrevAbs, pPrevAbs - pAtm));
  const mNew = Math.max(0, airMassPrev + mDot * dt);
  if (mNew <= 1e-9) {
    return { hNode: Math.max(z, hTry), qExtOut: 0, airMassNext: 0, airVolNext: 0 };
  }

  let hSol = Math.max(hVapN + 0.5, hPrev);
  const vPrev = Math.max(1e-6, airVolPrev);
  for (let it = 0; it < 14; it += 1) {
    const qIn = sumCoB - sumInvB * hSol;
    const vg = Math.max(1e-6, vPrev - dt * qIn);
    const hGas = z + ((mNew * rAirT) / vg - pAtm) / rhoG;
    const f = hSol - hGas;
    if (Math.abs(f) < 1e-5) break;
    const df = 1 + (mNew * rAirT * dt * sumInvB) / (rhoG * vg * vg);
    hSol -= f / Math.max(1, df);
  }
  const qInFin = sumCoB - sumInvB * hSol;
  return { hNode: hSol, qExtOut: qInFin, airMassNext: mNew, airVolNext: Math.max(1e-6, vPrev - dt * qInFin) };
}

export function stepReliefValveNodeTs(
  rv: ReliefValveSpec,
  z: number,
  rhoG: number,
  sumCoB: number,
  sumInvB: number,
  hPrev: number
): { hNode: number; qExtOut: number } {
  const hSet = z + rv.setPressurePa / rhoG;
  const hFull = z + Math.max(rv.setPressurePa + 1e4, rv.fullOpenPressurePa) / rhoG;
  const hTry = sumInvB > 1e-18 ? sumCoB / sumInvB : hPrev;
  if (hTry <= hSet || sumInvB <= 1e-18) return { hNode: hTry, qExtOut: 0 };

  let hSol = Math.min(hTry, hFull);
  for (let it = 0; it < 14; it += 1) {
    const lift = Math.max(0, Math.min(1, (hSol - hSet) / Math.max(1e-3, hFull - hSet)));
    const qRv = rv.fullOpenFlowM3s * lift * Math.sqrt(Math.max(0.01, hSol - z) / Math.max(0.1, hFull - z));
    const f = hSol - (sumCoB - qRv) / sumInvB;
    if (Math.abs(f) < 1e-5) break;
    hSol -= f / (1 + rv.fullOpenFlowM3s / Math.max(1e-3, hFull - hSet) / sumInvB);
  }
  const lift = Math.max(0, Math.min(1, (hSol - hSet) / Math.max(1e-3, hFull - hSet)));
  const qRv = rv.fullOpenFlowM3s * lift * Math.sqrt(Math.max(0.01, hSol - z) / Math.max(0.1, hFull - z));
  return { hNode: (sumCoB - qRv) / sumInvB, qExtOut: qRv };
}
