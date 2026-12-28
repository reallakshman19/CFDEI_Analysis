import {
  computeBelfroidSlugging,
  computeContinuousFitFvFactor,
  type LofBand,
  type PipingSegmentSpec,
  type PipingSupportClass,
  type SegmentScreeningResult,
  type Vec3,
} from "@g3d/core-contracts";
import { computePipeSection } from "./pipeSchedules";

export function classifyLofBand(lof: number): LofBand {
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
  const sec = computePipeSection(seg.outerDiameterMm, seg.wallThicknessMm);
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

  const { fvPa: fvParameter, interpolatedGap, regime } = computeContinuousFitFvFactor(
    seg.outerDiameterMm,
    sec.dOverT,
    seg.supportClass
  );
  const fvf =
    seg.fluidPhase === "gas" && seg.fluidViscosityPaS !== undefined && seg.fluidViscosityPaS > 0
      ? Math.sqrt(seg.fluidViscosityPaS / 1e-3)
      : 1.0;

  // EI Stage 1 LOF_FIT = (rho * v^2 * FVF) / F_v
  const rawLof = (kineticEnergyPa * fvf) / fvParameter;
  const fitLof = Number(Math.min(1.5, Math.max(0, rawLof)).toFixed(3));
  const fitBand = classifyLofBand(fitLof);

  const notes: string[] = [];
  if (interpolatedGap) {
    notes.push(`${regime}: Table T2-2 omits medium/flexible 219.1-273 mm; interpolated linearly.`);
  }
  if (fitBand === "high") {
    notes.push("HIGH FIT risk (LOF >= 0.50): add rigid guides near bends/tees or increase wall schedule.");
  } else if (fitBand === "medium") {
    notes.push("MEDIUM FIT risk (0.30 <= LOF < 0.50): audit SBC attachments and support clearances.");
  }
  if (seg.fluidPhase === "two_phase") {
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
    fitBand,
    notes,
  };
}
