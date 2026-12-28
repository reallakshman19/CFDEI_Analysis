import {
  classifySbcActionTier,
  computeEiThermowellT4Kernel,
  computeFipT26Kernel,
  evaluateType1SbcMatrixKernel,
  mapScheduleToTwMount,
  type AcousticSourceSpec,
  type DeadLegSpec,
  type PipingSegmentSpec,
  type PipingThermowellSpec,
  type SbcAttachmentSpec,
} from "@g3d/core-contracts";
import { computePipeSection } from "./pipeSchedules";

export function resolveNodeHostSegment(
  incidentSegs: ReadonlyArray<PipingSegmentSpec>,
  explicitHostId?: string
): PipingSegmentSpec | undefined {
  if (explicitHostId) {
    return incidentSegs.find((s) => s.id === explicitHostId);
  }
  return incidentSegs.reduce<PipingSegmentSpec | undefined>(
    (best, cur) => (!best || cur.outerDiameterMm > best.outerDiameterMm ? cur : best),
    undefined
  );
}

export interface CavitationScreenOutput {
  sigma: number;
  lof: number;
  note?: string;
}

/**
 * Liquid valve/orifice cavitation screening per IEC 60534-7 / ISA-RP75.23:
 * sigma = (P1 - Pv) / (P1 - P2), compared against choking limit sigma_choked = 1 / FL^2.
 */
export function evaluateLiquidCavitation(src: AcousticSourceSpec): CavitationScreenOutput {
  const p1 = src.p1Pa;
  const p2 = src.p2Pa;
  const pv = src.vaporPressurePa ?? 2339; // default water @ 20 C
  const dp = p1 - p2;
  if (dp <= 1e3) return { sigma: 99, lof: 0 };

  const fl = Math.max(0.2, Math.min(0.98, src.flFactor ?? 0.72));
  const sigma = (p1 - pv) / dp;
  const sigmaChoked = 1 / (fl * fl);
  const sigmaIncipient = sigmaChoked * 1.85;

  if (p2 <= pv) {
    return {
      sigma: Number(sigma.toFixed(3)),
      lof: 0.95,
      note: "Flashing detected (P2 <= Pv): severe two-phase expansion and vibration risk.",
    };
  }
  if (sigma <= sigmaChoked) {
    return {
      sigma: Number(sigma.toFixed(3)),
      lof: 0.85,
      note: `Choked cavitation (sigma=${sigma.toFixed(2)} <= ${sigmaChoked.toFixed(2)}): install multi-stage trim or raise P2.`,
    };
  }
  if (sigma <= sigmaIncipient) {
    const frac = (sigmaIncipient - sigma) / Math.max(1e-6, sigmaIncipient - sigmaChoked);
    const lof = Number((0.25 + frac * 0.45).toFixed(3));
    return {
      sigma: Number(sigma.toFixed(3)),
      lof,
      note: `Incipient-to-constant cavitation band (sigma=${sigma.toFixed(2)}): monitor noise and trim wear.`,
    };
  }
  return { sigma: Number(sigma.toFixed(3)), lof: 0.08 };
}

export interface DeadLegScreenOutput {
  quarterWaveHz: number;
  strouhal: number;
  lof: number;
  t26Lof?: number;
  t26Ratio?: number;
  t26Status: "assessed" | "held";
  qwLof?: number;
  t26Reason?: string;
  note?: string;
}

export interface DeadLegHostContext {
  densityKgM3: number;
  viscosityPaS?: number;
  mainIdMm: number;
}

/**
 * Closed Side-Branch (Dead-Leg) High-Frequency Acoustic Excitation (HFAE) screening:
 * Combines shared Layer-0 EI 2008 Table 2.6 (fe/fa) and Rayleigh Quarter-Wave shear-layer Strouhal lock-in.
 */
export function evaluateDeadLegResonance(
  deadLeg: DeadLegSpec,
  mainVelocityMs: number,
  speedOfSoundMs: number,
  hostContext?: DeadLegHostContext
): DeadLegScreenOutput {
  const dM = deadLeg.branchIdMm * 0.001;
  const c = speedOfSoundMs;
  const v = Math.abs(mainVelocityMs);
  if (![dM,c,v,deadLeg.lengthM].every(Number.isFinite) || dM <= 0 || c <= 0 || deadLeg.lengthM <= 0 || v >= c) return {quarterWaveHz:0,strouhal:0,lof:0,t26Status:"held",t26Reason:"Invalid branch length, diameter, or subsonic flow."};
  const lEff = deadLeg.lengthM + 0.4 * dM;
  const f1 = c / (4 * lEff);

  const st1 = v > 0 ? (f1 * dM) / v : 0;
  const st3 = 3 * st1;
  const inBand = (st: number) => st >= 0.25 && st <= 0.6;
  const nearBand = (st: number) => st >= 0.18 && st <= 0.72;
  const chamferRelief = deadLeg.chamferedEntrance ? 0.65 : 1.0;

  let qwLof = v === 0 ? 0 : 0.08;
  let note: string | undefined;
  if (inBand(st1)) {
    qwLof = 0.82 * chamferRelief;
    note = `Quarter-wave lock-in (f1=${f1.toFixed(1)} Hz, St=${st1.toFixed(2)} in [0.25, 0.60]): shorten dead leg or chamfer tee mouth.`;
  } else if (inBand(st3)) {
    qwLof = 0.62 * chamferRelief;
    note = `Quarter-wave 3rd-harmonic lock-in (3*f1=${(3 * f1).toFixed(1)} Hz, St=${st3.toFixed(2)}).`;
  } else if (nearBand(st1)) {
    qwLof = 0.38 * chamferRelief;
    note = `Dead-leg approaching quarter-wave Strouhal margin (St=${st1.toFixed(2)}).`;
  }

  let t26Lof: number | undefined;
  let t26Ratio: number | undefined;
  let t26Reason = "EI T2.6 requires explicit valid host density, viscosity and main bore.";
  if (hostContext && [hostContext.densityKgM3,hostContext.mainIdMm,hostContext.viscosityPaS].every(x=>typeof x === "number" && Number.isFinite(x) && x > 0)) {
    try {
      const t26 = computeFipT26Kernel({
        densityKgM3: hostContext.densityKgM3,
        velocityMs: v,
        viscosityPaS: hostContext.viscosityPaS!,
        speedOfSoundMs: c,
        mainIdM: hostContext.mainIdMm * 0.001,
        branchIdM: dM,
        lengthM: deadLeg.lengthM,
        endCorrectionFactor: 0.4,
      });
      t26Lof = t26.lof2008;
      t26Ratio = t26.frequencyRatio ?? undefined;
      if (t26.lof2008 >= 1 && !inBand(st1)) {
        note = `EI T2.6 lock-in (fe/fa=${(t26.frequencyRatio ?? 0).toFixed(2)} >= 1.0; St_qw=${st1.toFixed(3)}).`;
      }
    } catch (error) {
      t26Reason = error instanceof Error ? error.message : String(error);
    }
  }

  // Distinct methods: chamfer factor applies only to diagnostic quarter-wave, not EI T2.6.
  const lof = Math.max(qwLof, t26Lof ?? 0);
  return {
    quarterWaveHz: Number(f1.toFixed(1)),
    strouhal: Number(st1.toFixed(3)),
    lof: Number(lof.toFixed(3)),
    t26Lof,
    t26Ratio,
    qwLof,
    t26Status: t26Lof === undefined ? "held" : "assessed",
    t26Reason: t26Lof === undefined ? t26Reason : undefined,
    note,
  };
}

export interface SbcScreenOutput {
  naturalFreqHz: number;
  lof: number;
  note?: string;
}

/**
 * Small Bore Connection (SBC <= 2") screening per EI AVIFF:
 * Uses exact EI Type-1 / GS 09 matrix lookup when mode="ei_matrix", or cantilever Rayleigh screening otherwise.
 */
export function evaluateSbcRisk(
  sbc: SbcAttachmentSpec,
  mainlineGoverningLof: number
): SbcScreenOutput {
  const sec = computePipeSection(sbc.branchOdMm, sbc.branchWallMm);
  const E = 200e9;
  const L = Math.max(0.05, sbc.overhangLengthM);
  const pipeMass = sec.metalAreaM2 * L * 7850;
  const mEff = Math.max(0.1, sbc.cantileverMassKg + 0.236 * pipeMass);
  const kCantilever = (3 * E * sec.momentOfInertiaM4) / Math.pow(L, 3);
  let fn = (1 / (2 * Math.PI)) * Math.sqrt(kCantilever / mEff);
  if (sbc.bracedTwoPlanes) fn *= 2.8;

  if (sbc.mode === "ei_matrix" && sbc.fittingType) {
    const mat = evaluateType1SbcMatrixKernel({
      fittingType: sbc.fittingType,
      branchLengthBand: sbc.branchLengthBand ?? "400 to < 600 mm",
      valveCount: sbc.valveCount ?? "1",
      parentScheduleSbc: sbc.parentScheduleSbc ?? "80",
      sbcNominalDia: sbc.sbcNominalDia ?? "1.0 in (DN 25)",
      locationOnParent: sbc.locationOnParent ?? "Mid Span",
      mainLof: sbc.mainLofOverride ?? Math.max(0.1, mainlineGoverningLof),
    });
    const tier = classifySbcActionTier(mat.lof);
    return {
      naturalFreqHz: Number(fn.toFixed(1)),
      lof: Number(mat.lof.toFixed(3)),
      note: `EI Type-1 SBC Matrix (${sbc.fittingType}): ${tier} (LOF ${mat.lof.toFixed(2)}).`,
    };
  }

  const freqFactor = fn < 25 ? 1.45 : fn < 45 ? 1.15 : fn < 80 ? 0.85 : 0.45;
  const massFactor = Math.min(1.6, 0.55 + sbc.cantileverMassKg / 12.0);
  const weldFactor = sbc.socketWelded ? 1.25 : 0.9;
  const braceFactor = sbc.bracedTwoPlanes ? 0.28 : 1.0;
  const mainlineFactor = Math.max(0.45, Math.min(1.6, 0.55 + mainlineGoverningLof * 1.1));

  const lof = Math.min(1.4, 0.42 * freqFactor * massFactor * weldFactor * braceFactor * mainlineFactor);
  let note: string | undefined;
  if (lof >= 0.5) {
    note = `HIGH SBC fatigue risk (fn~${fn.toFixed(1)} Hz, unbraced=${!sbc.bracedTwoPlanes}): install 2-plane diagonal brace back to mainline or switch to butt-welded weldolet.`;
  } else if (lof >= 0.3) {
    note = `MEDIUM SBC risk (fn~${fn.toFixed(1)} Hz): inspect weld quality and verify vibration velocity < 12 mm/s RMS.`;
  }

  return {
    naturalFreqHz: Number(fn.toFixed(1)),
    lof: Number(lof.toFixed(3)),
    note,
  };
}

export function evaluateThermowellRisk(
  tw: PipingThermowellSpec,
  hostSeg: PipingSegmentSpec
): { mountedHz?: number; freqRatio?: number; lof: number; note?: string } {
  try {
    const out = computeEiThermowellT4Kernel({
      lengthM: tw.lengthMm * 0.001,
      rootOdM: tw.rootOdMm * 0.001,
      tipOdM: tw.tipOdMm * 0.001,
      boreM: tw.boreMm * 0.001,
      reducedLengthM: tw.reducedLengthMm !== undefined ? tw.reducedLengthMm * 0.001 : undefined,
      youngPa: tw.youngPa ?? 207e9,
      solidDensity: tw.solidDensityKgM3 ?? 7850,
      fluidDensity: Math.max(0.1, hostSeg.fluidDensityKgM3),
      viscosityPaS: Math.max(1e-6, hostSeg.fluidViscosityPaS ?? 1.5e-5),
      velocityMs: tw.designVelocityMs ?? hostSeg.fluidVelocityMs,
      shape: tw.shape,
      parentSchedule: mapScheduleToTwMount(hostSeg.schedule),
      gussets: Boolean(tw.gussets),
    });
    return {
      mountedHz: Number(out.mountedFrequencyHz.toFixed(2)),
      freqRatio: out.frequencyRatio !== null ? Number(out.frequencyRatio.toFixed(4)) : undefined,
      lof: out.lof ?? 0,
      note: out.lof !== null && out.lof >= 0.8
        ? `HIGH Thermowell EI T4.2 wake risk (fs/fn=${(out.frequencyRatio ?? 0).toFixed(2)} >= 0.80).`
        : undefined,
    };
  } catch (err) {
    return { lof: 0, note: `TW unassessed: ${err instanceof Error ? err.message : String(err)}` };
  }
}
