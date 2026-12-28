import {
  computeBelfroidSlugging,
  FIT_SUPPORTS,
  computeContinuousFitFvFactor,
  type LofBand,
  type PipingSegmentSpec,
  type PipingSupportClass,
  type SegmentScreeningResult,
  type Vec3,
} from "@g3d/core-contracts";
import { computePipeSection } from "./pipeSchedules";

export function classifyLofBand(lof: number): LofBand {
  if (!Number.isFinite(lof) || lof < 0) return "unassessed";
  if (lof >= 0.5) return "high";
  if (lof >= 0.3) return "medium";
  return "low";
}

/**
 * Exact EI AVIFF Table T2-2 (60-762 mm) and Shell GS 09 54405 (>762-2032 mm) Fv parameter (Pa).
 */
export function computeFitFvParameter(
  odMm: number,
  wallMm: number,
  supportClass: PipingSupportClass
): number {
  const sec = computePipeSection(odMm, wallMm);
  return computeContinuousFitFvFactor(odMm, sec.dOverT, supportClass).fvPa;
}

export function evaluateSegmentFit(
  seg: PipingSegmentSpec,
  startPos: Vec3,
  endPos: Vec3
): SegmentScreeningResult {
  const validSection = Number.isFinite(seg.outerDiameterMm) && Number.isFinite(seg.wallThicknessMm) && seg.outerDiameterMm >= 60 && seg.outerDiameterMm <= 2032 && seg.wallThicknessMm > 0 && 2 * seg.wallThicknessMm < seg.outerDiameterMm;
  const sec = { idMm: validSection ? seg.outerDiameterMm - 2 * seg.wallThicknessMm : 0, dOverT: validSection ? seg.outerDiameterMm / seg.wallThicknessMm : 0 };
  const lengthM = Math.hypot(
    endPos[0] - startPos[0],
    endPos[1] - startPos[1],
    endPos[2] - startPos[2]
  );

  const rho = Math.max(0, seg.fluidDensityKgM3);
  const v = Math.abs(seg.fluidVelocityMs);
  const c = Math.max(10, seg.speedOfSoundMs);
  const kineticEnergyPa = rho * v * v;
  const machNumber = v / c;

  const validSupport = FIT_SUPPORTS.includes(seg.supportClass);
  const validFlow = Number.isFinite(seg.fluidDensityKgM3) && seg.fluidDensityKgM3 > 0 && Number.isFinite(seg.fluidVelocityMs) && ["gas", "liquid", "two_phase"].includes(seg.fluidPhase);
  const validGasMu = seg.fluidPhase !== "gas" || (Number.isFinite(seg.fluidViscosityPaS) && seg.fluidViscosityPaS! > 0);
  const valid = validSection && validSupport && validFlow && validGasMu && Number.isFinite(lengthM) && lengthM > 0;
  const { fvPa: fvParameter, interpolatedGap, regime } = validSection && validSupport
    ? computeContinuousFitFvFactor(seg.outerDiameterMm, seg.outerDiameterMm / seg.wallThicknessMm, seg.supportClass)
    : { fvPa: 0, interpolatedGap: false, regime: "Not assessed" };
  const fvf =
    seg.fluidPhase === "gas" && seg.fluidViscosityPaS !== undefined && seg.fluidViscosityPaS > 0
      ? Math.sqrt(seg.fluidViscosityPaS / 1e-3)
      : 1.0;

  // EI Stage 1 LOF_FIT = (rho * v^2 * FVF) / F_v
  const rawLof = (kineticEnergyPa * fvf) / fvParameter;
  const fitLof = valid && fvParameter > 0 && Number.isFinite(rawLof) && rawLof >= 0 ? rawLof : null;
  const fitStatus = fitLof === null ? "held" : interpolatedGap || seg.fitInputBasis === "provisional" ? "provisional" : "assessed";
  const fitBand = fitStatus === "held" || (fitStatus === "provisional" && fitLof! < 0.3) ? "unassessed" : classifyLofBand(fitLof!);
  const notes: string[] = [];
  if (fitLof === null) notes.push("FIT NOT ASSESSED: requires valid OD/wall, positive density, finite velocity/span, valid support class and positive gas viscosity.");
  if (seg.fitInputBasis === "provisional") notes.push("Provisional imported process/support inputs: review before accepting screening values.");
  if (interpolatedGap) {
    notes.push(`${regime}: Table T2-2 omits medium/flexible 219.1-273 mm; interpolated linearly.`);
  }
  if (fitBand === "high") {
    notes.push("HIGH FIT risk (LOF >= 0.50): add rigid guides near bends/tees or increase wall schedule.");
  } else if (fitBand === "medium") {
    notes.push("MEDIUM FIT risk (0.30 <= LOF < 0.50): audit SBC attachments and support clearances.");
  }
  if (valid && seg.fluidPhase === "two_phase") {
    const pBarg = seg.operatingPressurePa / 1e5 - 1.01325;
    const slug = computeBelfroidSlugging({
      liquidDensityKgM3: rho,
      mixtureVelocityMs: v,
      innerDiameterM: sec.idMm / 1000,
      surfaceTensionNm: 0.03,
      pressureBarg: pBarg,
    });
    notes.push(
      `Two-phase Belfroid slug estimate: We=${Math.round(slug.weberNumber)}, F_rms=${slug.fRmsN.toFixed(1)} N (${slug.vofValidity ?? ""}).`
    );
  }
  if (seg.fluidPhase === "gas" && machNumber > 0.3) {
    notes.push(`Elevated gas Mach number (Ma=${machNumber.toFixed(2)} > 0.30): check acoustic/erosion limits.`);
  }

  return {
    segmentId: seg.id,
    lengthM: Number(lengthM.toFixed(3)),
    innerDiameterMm: Number(sec.idMm.toFixed(2)),
    dOverT: Number(sec.dOverT.toFixed(2)),
    kineticEnergyPa: Number(kineticEnergyPa.toFixed(1)),
    machNumber: Number(machNumber.toFixed(3)),
    fvParameter: Number(fvParameter.toFixed(1)),
    fitLof,
    fitStatus,
    fitBand,
    notes,
  };
}
