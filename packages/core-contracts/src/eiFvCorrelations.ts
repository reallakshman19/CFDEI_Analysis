export const FIT_SUPPORTS = ["stiff", "medium_stiff", "medium", "flexible"] as const;
export type FitSupportClass = (typeof FIT_SUPPORTS)[number];

export interface BelfroidSluggingInput {
  liquidDensityKgM3: number;
  mixtureVelocityMs: number;
  innerDiameterM: number;
  surfaceTensionNm: number;
  belfroidC?: number;
  pressureBarg?: number;
}

export interface BelfroidSluggingResult {
  weberNumber: number;
  belfroidC: number;
  fRmsN: number;
  vofValidity: "VALID (<=40 barg)" | "CAUTION (>40 barg)" | null;
}

/**
 * EI AVIFF Table T2-1 support arrangement class from OD (mm) and span (m).
 * Supports 60-2032 mm by clamping EI T2-1 span curves at 762 mm for large-bore (>30").
 */
export function supportSpanClass(dMm: number, spanM: number): FitSupportClass {
  if (!Number.isFinite(dMm) || !Number.isFinite(spanM) || dMm < 60 || dMm > 2032 || spanM <= 0) {
    throw new Error("Span correlation: OD 60-2032 mm and positive span required");
  }
  const dSpan = Math.min(dMm, 762);
  const limits = [
    -1.2346e-5 * dSpan * dSpan + 0.02 * dSpan + 2.0563,
    -1.1886e-5 * dSpan * dSpan + 0.025262 * dSpan + 3.3601,
    -1.5968e-5 * dSpan * dSpan + 0.033583 * dSpan + 4.429,
  ];
  const idx = limits.findIndex((x) => spanM <= x + 4 * Number.EPSILON * Math.max(Math.abs(x), spanM));
  return idx >= 0 ? FIT_SUPPORTS[idx] : "flexible";
}

/**
 * EI AVIFF Table T2-2 (60-762 mm), Section T2.2.4 (1-3 Hz), and Shell GS 09 54405 (>762-2032 mm)
 * Fv parameter in Pa (kg/(m*s^2)). Preserves strict EI T2-2 domain guardrails.
 */
export function fitFvFactor(dMm: number, dOverT: number, support: FitSupportClass, fnHz?: number): number {
  if (dMm < 60 || dMm > 2032 || dOverT <= 2) {
    throw new Error("FIT correlation outside geometry range (OD 60-2032 mm, D/t > 2)");
  }
  if ((support === "medium" || support === "flexible") && dMm > 219.1 && dMm < 273) {
    throw new Error("No medium/flexible correlation for OD >219.1 and <273 mm");
  }
  if (fnHz !== undefined) {
    if (support !== "flexible" || !(fnHz > 1 && fnHz <= 3)) {
      throw new Error("Advanced flexible correlation requires 1 < fn <= 3 Hz");
    }
    if (dMm > 762) {
      throw new Error("Advanced flexible 1-3 Hz correlation applies to OD 60-762 mm");
    }
    if (dMm <= 219.1) {
      const a = (0.000013175 * dMm * dMm - 0.0044213 * dMm + 12.217) * (0.0529 * Math.log(fnHz) + 1);
      const b = (-0.0000004622 * dMm * dMm + 0.0002835 * dMm - 0.164) * (-0.1407 * Math.log(fnHz) + 1);
      return Math.exp(a * dOverT ** b);
    }
    return (
      (41.21 * dMm + 49397) *
      fnHz ** (0.0001665 * dMm + 0.84615) *
      dOverT ** (0.0815 * Math.log(dMm) - 1.3842 + 0.0191 * (fnHz - 1))
    );
  }
  if (dMm > 762) {
    if (support === "stiff") {
      return (
        (419373.9 + 859.398 * dMm + 0.4803 * dMm * dMm - 1.624e-4 * dMm ** 3) *
        dOverT ** (0.1001 * Math.log(dMm) - 1.3577)
      );
    }
    if (support === "medium_stiff") {
      return (
        (246340 + 502.1626 * dMm - 0.1218 * dMm * dMm + 3.3195e-5 * dMm ** 3) *
        dOverT ** (0.0916 * Math.log(dMm) - 1.2502e-5 * dMm - 1.3797)
      );
    }
    if (support === "medium") {
      return (195015 + 179.1321 * dMm) * dOverT ** (0.1533 * Math.log(dMm) - 7.0013e-5 * dMm - 1.7675);
    }
    return (52778 + 42.2095 * dMm) * dOverT ** (0.06965 * Math.log(dMm) - 1.3229);
  }
  if (support === "stiff") {
    return (446187 + 646 * dMm + 0.000917 * dMm ** 3) * dOverT ** (0.1 * Math.log(dMm) - 1.3739);
  }
  if (support === "medium_stiff") {
    return (283921 + 370 * dMm) * dOverT ** (0.1106 * Math.log(dMm) - 1.501);
  }
  if (dMm <= 219.1) {
    const a =
      support === "medium"
        ? 13.1 - 0.00475 * dMm + 0.0000141 * dMm * dMm
        : 12.22 - 0.00442 * dMm + 0.0000132 * dMm * dMm;
    const b =
      support === "medium"
        ? -0.132 + 0.000228 * dMm - 0.000000372 * dMm * dMm
        : -0.164 + 0.000284 * dMm - 0.000000462 * dMm * dMm;
    return Math.exp(a * dOverT ** b);
  }
  return (
    (support === "medium" ? 150412 + 209 * dMm : 49397 + 41.21 * dMm) *
    dOverT ** (0.0815 * Math.log(dMm) - (support === "medium" ? 1.3269 : 1.3842))
  );
}

/**
 * Network-safe Fv evaluator for 3D piping graphs: exact Table T2-2 + GS 09 54405 across all ASME
 * NPS sizes (2"-80"), smoothly interpolating only non-ASME metric bores inside the (219.1, 273) gap.
 */
export function computeContinuousFitFvFactor(
  dMm: number,
  dOverT: number,
  support: FitSupportClass
): { fvPa: number; interpolatedGap: boolean; regime: string } {
  const dClamped = Math.min(2032, Math.max(60, dMm));
  const dtClamped = Math.max(2.01, dOverT);
  if ((support === "medium" || support === "flexible") && dClamped > 219.1 && dClamped < 273) {
    const fLow = fitFvFactor(219.1, dtClamped, support);
    const fHigh = fitFvFactor(273, dtClamped, support);
    const w = (dClamped - 219.1) / (273 - 219.1);
    return {
      fvPa: fLow + w * (fHigh - fLow),
      interpolatedGap: true,
      regime: "EI T2-2 Interpolated (219.1-273 mm gap)",
    };
  }
  const fvPa = fitFvFactor(dClamped, dtClamped, support);
  const regime =
    dClamped > 762
      ? "GS 09 54405 (>762 mm)"
      : dClamped <= 219.1 && (support === "medium" || support === "flexible")
        ? "EI Exp (60-219 mm)"
        : "EI Power (<=762 mm)";
  return { fvPa, interpolatedGap: false, regime };
}

/**
 * Belfroid (2016) / OMAE 2021 Weber-scaled multiphase slug bend RMS force model.
 */
export function computeBelfroidSlugging(input: BelfroidSluggingInput): BelfroidSluggingResult {
  const rhoL = Math.max(1e-6, input.liquidDensityKgM3);
  const vm = Math.abs(input.mixtureVelocityMs);
  const d = Math.max(1e-4, input.innerDiameterM);
  const sigma = Math.max(1e-6, input.surfaceTensionNm);
  const weberNumber = (rhoL * vm * vm * d) / sigma;
  const belfroidC = input.belfroidC && input.belfroidC > 0 ? input.belfroidC : d * 1000 >= 150 ? 25 : 10;
  const areaM2 = (Math.PI * d * d) / 4;
  const fRmsN = vm === 0 ? 0 : belfroidC * (rhoL * vm * vm * areaM2) * weberNumber ** -0.4;
  const vofValidity =
    input.pressureBarg === undefined || !Number.isFinite(input.pressureBarg)
      ? null
      : input.pressureBarg <= 40
        ? "VALID (<=40 barg)"
        : "CAUTION (>40 barg)";
  return { weberNumber, belfroidC, fRmsN, vofValidity };
}

/** Eisinger (1996) ASME PVP allowable PWL curve: PWL_allow = 173.6 - 0.125 * (D2/t2). */
export function computeEisingerAllowablePwlDb(dOverT: number): number {
  return 173.6 - 0.125 * Math.max(1, dOverT);
}
