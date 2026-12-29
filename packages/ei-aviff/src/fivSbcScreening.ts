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
  sigma: number | null;
  lof: number | null;
  status: "diagnostic" | "held";
  physicalRegime?: string;
  note?: string;
}

/** Liquid diagnostic only. Common absolute pressures and fluid Pv at operating temperature.
 * The legacy sigma score does not establish IEC/EI code compliance or local vena-contracta pressure.
 */
export function evaluateLiquidCavitation(src: AcousticSourceSpec): CavitationScreenOutput {
  const {p1Pa:p1,p2Pa:p2,vaporPressurePa:pv,flFactor:fl} = src;
  if(![p1,p2,pv,fl].every(v=>typeof v==="number"&&Number.isFinite(v)) || p1<=pv! || pv!<=0 || p2<0 || p2>p1 || fl!<=0 || fl!>1){return {sigma:null,lof:null,status:"held",note:"Require P1 > Pv > 0, 0 <= P2 <= P1, and declared valve FL in (0,1]. No assumed fluid."};}
  const dp=p1-p2;
  if(dp===0) return {sigma:null,lof:null,status:"diagnostic",physicalRegime:"NO_PRESSURE_DROP",note:"No declared pressure drop; no cavitation score."};
  const sigma=(p1-pv!)/dp;
  const choked=1/(fl!*fl!),incipient=choked*1.85;
  const physicalRegime=p2<pv! ? "POSSIBLE_FLASHING" : p2===pv! ? "AT_SATURATION" : "LOCAL_MINIMUM_UNKNOWN";
  let diagnosticScore:number;
  if(p2<=pv!)diagnosticScore=.95;else if(sigma<=choked)diagnosticScore=.85;else if(sigma<=incipient)diagnosticScore=.25+(incipient-sigma)/(incipient-choked)*.45;else diagnosticScore=.08;
  return {sigma:Number(sigma.toFixed(3)),lof:Number(diagnosticScore.toFixed(3)),status:"diagnostic",physicalRegime,note:`${physicalRegime}: legacy sigma screening score only; local pressure and fatigue not qualified.`};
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
  naturalFreqHz?: number;
  lof: number | null;
  status: "assessed" | "diagnostic" | "held";
  note?: string;
}

/**
 * Small Bore Connection (SBC <= 2") screening per EI AVIFF:
 * Uses exact EI Type-1 / GS 09 matrix lookup when mode="ei_matrix", or cantilever Rayleigh screening otherwise.
 */
export function evaluateSbcRisk(
  sbc: SbcAttachmentSpec,
  mainlineGoverningLof: number | null
): SbcScreenOutput {
  if(sbc.mode==="source_scores"){
    const g=sbc.sourceGeometryScore,l=sbc.sourceLocationScore,m=sbc.mainLofOverride;
    if(![g,l,m].every(x=>typeof x==="number"&&Number.isFinite(x)&&x>=0))return {lof:null,status:"held",note:"Reported geometry, location and main-line scores required."};
    return {lof:Math.min(g!,l!,1.42*m!),status:"assessed",note:"Reported source score reproduction only; matrix category and physical fatigue not independently qualified."};
  }
  if (![sbc.branchOdMm,sbc.branchWallMm,sbc.overhangLengthM,sbc.cantileverMassKg].every(Number.isFinite)||sbc.branchOdMm<=2*sbc.branchWallMm||sbc.branchWallMm<=0||sbc.overhangLengthM<=0||sbc.cantileverMassKg<0) return {lof:null,status:"held",note:"Invalid SBC geometry or mass."};
  const sec = computePipeSection(sbc.branchOdMm, sbc.branchWallMm);
  const E = 200e9;
  const L = Math.max(0.05, sbc.overhangLengthM);
  const pipeMass = sec.metalAreaM2 * L * 7850;
  const mEff = Math.max(0.1, sbc.cantileverMassKg + 0.236 * pipeMass);
  const kCantilever = (3 * E * sec.momentOfInertiaM4) / Math.pow(L, 3);
  let fn = (1 / (2 * Math.PI)) * Math.sqrt(kCantilever / mEff);
  if (sbc.bracedTwoPlanes) fn *= 2.8;

  if (sbc.mode === "ei_matrix") {
    try { const mat = evaluateType1SbcMatrixKernel({
      fittingType: sbc.fittingType ?? "",
      branchLengthBand: sbc.branchLengthBand ?? "",
      valveCount: sbc.valveCount ?? "",
      parentScheduleSbc: sbc.parentScheduleSbc ?? "",
      sbcNominalDia: sbc.sbcNominalDia ?? "",
      locationOnParent: sbc.locationOnParent ?? "",
      mainLof: sbc.mainLofOverride ?? mainlineGoverningLof ?? undefined,
    });
    const tier = classifySbcActionTier(mat.lof);
    return {
      naturalFreqHz: Number(fn.toFixed(1)),
      lof: mat.lof,
      status:"assessed",
      note: `EI Type-1 SBC Matrix (${sbc.fittingType}): ${tier} (LOF ${mat.lof.toFixed(2)}).`,
    }; } catch(error) { return {naturalFreqHz:Number(fn.toFixed(1)),lof:null,status:"held",note:String(error)}; }
  }
  if(mainlineGoverningLof===null) return {naturalFreqHz:Number(fn.toFixed(1)),lof:null,status:"held",note:"Mainline screening not assessed."};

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
    status:"diagnostic",
    note: `Cantilever diagnostic; not EI Type-1 matrix or weld fatigue qualification. ${note??""}`,
  };
}

export function evaluateThermowellRisk(
  tw: PipingThermowellSpec,
  hostSeg: PipingSegmentSpec
): { mountedHz?: number; freqRatio?: number; lof: number | null; status:"assessed"|"held"; note?: string } {
  try {
    if(hostSeg.fitInputBasis === "provisional" || ![tw.youngPa,tw.solidDensityKgM3,hostSeg.fluidDensityKgM3,hostSeg.fluidViscosityPaS].every(x=>typeof x==="number"&&Number.isFinite(x)&&x>0)) throw new Error("Explicit material E/density and reviewed host fluid density/viscosity required.");
    const out = computeEiThermowellT4Kernel({
      lengthM: tw.lengthMm * 0.001,
      rootOdM: tw.rootOdMm * 0.001,
      tipOdM: tw.tipOdMm * 0.001,
      boreM: tw.boreMm * 0.001,
      reducedLengthM: tw.reducedLengthMm !== undefined ? tw.reducedLengthMm * 0.001 : undefined,
      youngPa: tw.youngPa!,
      solidDensity: tw.solidDensityKgM3!,
      fluidDensity: hostSeg.fluidDensityKgM3,
      viscosityPaS: hostSeg.fluidViscosityPaS!,
      velocityMs: tw.designVelocityMs ?? hostSeg.fluidVelocityMs,
      shape: tw.shape,
      parentSchedule: mapScheduleToTwMount(hostSeg.schedule),
      gussets: Boolean(tw.gussets),
    });
    return {
      mountedHz: Number(out.mountedFrequencyHz.toFixed(2)),
      freqRatio: out.frequencyRatio !== null ? Number(out.frequencyRatio.toFixed(4)) : undefined,
      lof: out.lof,
      status:out.lof===null?"held":"assessed",
      note: out.lof !== null && out.lof >= 0.8
        ? `HIGH Thermowell EI T4.2 wake risk (fs/fn=${(out.frequencyRatio ?? 0).toFixed(2)} >= 0.80).`
        : out.lof===null ? "No assessed wake excitation; distinct from PTC 19.3 TW." : undefined,
    };
  } catch (err) {
    return { lof: null, status:"held", note: `TW unassessed: ${err instanceof Error ? err.message : String(err)}` };
  }
}
