import { computeEisingerAllowablePwlDb, type BranchWeldType, type PipingNetworkSpec } from "@g3d/core-contracts";
import { computePipeSection } from "./pipeSchedules";
import { diagnoseAivTransport } from "./aivTransport";
export { computeSourceAivPwlDb, assessAivSource } from "./aivSourceScreening";
export { diagnoseAivTransport } from "./aivTransport";

/**
 * EI AVIFF weld geometry derating (dB) relative to an unreinforced fabricated stub-in.
 * Positive values increase allowable P_WL limit (lower LOF).
 */
const WELD_ALLOWANCE_DB: Record<BranchWeldType, number> = {
  unreinforced_stub: 0.0,
  weldolet: 6.0,
  forged_tee: 8.5,
  full_encirclement_saddle: 11.0,
};

/**
 * Computes allowable sound power limit P_WL_limit (dB) for a header discontinuity using
 * Eisinger's (1996) industrial relief curve PWL_allow = 173.6 - 0.125*(D2/t2) plus EI weld bonus.
 */
export function computeAivAllowablePwlDb(
  headerOdMm: number,
  headerWallMm: number,
  weldType: BranchWeldType = "unreinforced_stub",
  _branchOdMm?: number
): number {
  const sec = computePipeSection(headerOdMm, headerWallMm);
  const baseLimit = computeEisingerAllowablePwlDb(sec.dOverT);
  const weldBonus = WELD_ALLOWANCE_DB[weldType];
  return Number((baseLimit + weldBonus).toFixed(2));
}

/**
 * Converts diagnostic route power and Eisinger limit into an unqualified risk score:
 * - Score = 0.50 right at the allowable limit (P_WL == limit)
 * - LOF = 0.30 at (limit - 4 dB)
 * - LOF >= 0.80 at (limit + 5 dB)
 */
export function computeAivLofFromMargin(pwlDb: number, limitDb: number): number {
  if (pwlDb < 110) return 0;
  const marginDb = pwlDb - limitDb;
  const lof = 0.5 * Math.pow(10, marginDb / 18.0);
  return Number(Math.min(1.5,Math.max(0,lof)).toFixed(3)); // bounded diagnostic score, not EI T2.7
}

/** Compatibility view of the common route diagnostic. */
export function propagateAivSoundPower(spec:PipingNetworkSpec):Map<string,number> {return diagnoseAivTransport(spec).combined;}
