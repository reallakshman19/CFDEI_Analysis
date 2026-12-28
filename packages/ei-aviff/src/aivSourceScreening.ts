import { computeCarucciMuellerPwlDb, type AcousticSourceSpec } from "@g3d/core-contracts";

export interface AivSourceAssessment {
  status: "assessed" | "provisional" | "no_excitation" | "held";
  powerDb: number | null;
  note?: string;
}

/** Absolute pressure and gas-device source power only; no fatigue or route prediction. */
export function assessAivSource(src: AcousticSourceSpec): AivSourceAssessment {
  const {p1Pa:p1,p2Pa:p2,massFlowKgS:w,tempK:t,molecularWeight:mw} = src;
  const trim = src.lowNoiseTrimDb ?? 0;
  if (![p1,p2,w,t,mw,trim].every(Number.isFinite) || p1 <= 0 || p2 <= 0 || p2 > p1 || w < 0 || t <= 0 || mw <= 0 || trim < 0) {
    return {status:"held",powerDb:null,note:"Positive absolute P1/P2, P2 <= P1, finite flow, temperature, molecular weight and nonnegative trim required."};
  }
  if (p1 === p2 || w === 0) return {status:"no_excitation",powerDb:null,note:"Declared zero pressure drop or mass flow: no source excitation."};
  const sonic = src.sonicFactor;
  if (sonic && !["nonsonic","sonic","upper_estimate"].includes(sonic)) return {status:"held",powerDb:null,note:"Invalid sonic source factor."};
  try {
    const powerDb = computeCarucciMuellerPwlDb({upPa:p1,downPa:p2,massFlowKgS:w,tempK:t,molarMassKgKmol:mw,sonicFactor:sonic ?? "nonsonic",lowNoiseTrimDb:trim});
    return {status:sonic === undefined || sonic === "upper_estimate" ? "provisional" : "assessed",powerDb,note:sonic === undefined ? "Legacy nonsonic assumption; select the source factor explicitly." : sonic === "upper_estimate" ? "Sonic state unknown: upper estimate." : undefined};
  } catch(error) { return {status:"held",powerDb:null,note:String(error)}; }
}

/** Compatibility scalar: reject invalid source rather than silently inventing zero power. */
export function computeSourceAivPwlDb(src: AcousticSourceSpec,_downstreamOdMm:number,_downstreamWallMm:number): number {
  const r=assessAivSource(src);
  if (r.status === "held") throw new Error(r.note ?? "Source held");
  return r.powerDb === null ? 0 : Number(r.powerDb.toFixed(2));
}
