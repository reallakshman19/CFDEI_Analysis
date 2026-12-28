import type { EmpiricalFieldMap, EmpiricalResult } from "@g3d/core-contracts";
import { numField, optField, selectField } from "./numericHelpers";

type CavPhysicalRegime =
  | "POSSIBLE_FLASHING"
  | "POSSIBLE_RECOVERY_CAVITATION"
  | "SATURATION_BOUNDARY_UNCERTAIN"
  | "LOCAL_MINIMUM_UNKNOWN"
  | "NO_SUBSATURATION_AT_DECLARED_STATIONS";

type TransientPhaseDisposition =
  | "WITHIN_DECLARED_LIQUID_PHASE_BOUND"
  | "DIAGNOSTIC_ONLY"
  | "REVIEW_REQUIRED"
  | "DOMAIN_INVALID";

export function evaluateCavitation(v: EmpiricalFieldMap): EmpiricalResult {
  try {
    if (
      (v.pressure_basis !== undefined && v.pressure_basis !== "" && v.pressure_basis !== "absolute") ||
      (v.phase !== undefined && v.phase !== "" && v.phase !== "liquid")
    ) {
      throw new Error("Cavitation model requires declared liquid phase and common absolute pressures");
    }
    const up = numField(v, "p_up_abs_pa", 0, true);
    const down = numField(v, "p_down_abs_pa", 0);
    const pv = numField(v, "p_vapor_pa", 0, true);
    const local = optField(v, "p_local_abs_pa", 0);
    const fl = optField(v, "valve_fl", 0, true);
    const uncertainty = optField(v, "pressure_uncertainty_pa", 0);

    if (fl !== undefined && fl > 1) throw new Error("Valve recovery factor FL must be <= 1");
    const restriction = v.device_kind === "restriction";
    if (restriction && fl !== undefined) throw new Error("Restriction orifice cannot carry valve FL");
    if (
      up <= pv ||
      down > up ||
      (local !== undefined && local > down) ||
      (uncertainty !== undefined && uncertainty < 0)
    ) {
      throw new Error("Require consistent absolute pressures: P1 > Pv, P2 <= P1, and P_local <= P2");
    }

    const threshold = restriction ? up - pv : fl === undefined ? null : fl ** 2 * (up - 0.96 * pv);
    const ratio = threshold === null ? null : (up - down) / threshold;
    if (ratio !== null && (!Number.isFinite(ratio) || threshold! <= 0)) {
      throw new Error("Invalid critical pressure drop");
    }
    const historical = ratio === null ? null : ratio < 1 - 1e-12 ? 0 : down >= pv * (1 - 1e-12) ? 0.7 : 1;

    const u = uncertainty ?? 0;
    let physicalRegime: CavPhysicalRegime;
    let reason: string;
    if (down < pv - u) {
      physicalRegime = "POSSIBLE_FLASHING";
      reason = "Declared downstream pressure is below vapor pressure.";
    } else if (Math.abs(down - pv) <= u || up - pv <= u) {
      physicalRegime = "SATURATION_BOUNDARY_UNCERTAIN";
      reason = "Declared pressure sits at saturation or within stated pressure uncertainty.";
    } else if (local === undefined) {
      physicalRegime = "LOCAL_MINIMUM_UNKNOWN";
      reason = "Local vena-contracta minimum not supplied; recovery cavitation cannot be excluded.";
    } else if (local < pv - u) {
      physicalRegime = "POSSIBLE_RECOVERY_CAVITATION";
      reason = "Declared sub-saturation vena-contracta minimum with downstream recovery.";
    } else if (Math.abs(local - pv) <= u) {
      physicalRegime = "SATURATION_BOUNDARY_UNCERTAIN";
      reason = "Local minimum is at saturation or within stated pressure uncertainty.";
    } else {
      physicalRegime = "NO_SUBSATURATION_AT_DECLARED_STATIONS";
      reason = "No sub-saturation at the declared stations; latent conditions not excluded.";
    }

    const review = physicalRegime !== "NO_SUBSATURATION_AT_DECLARED_STATIONS" || historical === null || historical >= 0.3;
    const state =
      physicalRegime === "POSSIBLE_FLASHING"
        ? "FLASHING_POSSIBLE"
        : physicalRegime === "POSSIBLE_RECOVERY_CAVITATION"
          ? "RECOVERY_CAVITATION_POSSIBLE"
          : physicalRegime === "SATURATION_BOUNDARY_UNCERTAIN"
            ? "AT_SATURATION"
            : physicalRegime === "NO_SUBSATURATION_AT_DECLARED_STATIONS"
              ? "ABOVE_SATURATION"
              : null;

    const fullReason =
      reason +
      (uncertainty === undefined ? " Pressure uncertainty not supplied; nominal comparison only." : "") +
      (historical === 0 && review ? " Historical zero score is non-governing." : "");

    return {
      methodId: "cavitation",
      domainStatus: review ? "review_required" : "in_domain",
      lof: null,
      band: "UNASSESSED",
      values: {
        state,
        physical_regime: physicalRegime,
        disposition: review ? "REVIEW_REQUIRED" : "DIAGNOSTIC_ONLY",
        sbc_review: review ? "REVIEW_REQUIRED" : "NOT_INDICATED_BY_THIS_DIAGNOSTIC",
        down_minus_vapor_pa: down - pv,
        local_minus_vapor_pa: local === undefined ? null : local - pv,
        delta_pa: threshold,
        pressure_drop_over_delta: ratio,
        historical_candidate_lof: historical,
        pressure_uncertainty_pa: uncertainty ?? null,
        lof: null,
        fatigue_life: null,
      },
      warnings: [
        "Common absolute datum and Pv at operating temperature required. Historical T2.9 arithmetic is non-governing.",
        fullReason,
      ],
      basisNote: "IEC 60534-7 / EI Table 2.9 Cavitation & Flashing",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { methodId: "cavitation", domainStatus: "input_error", lof: null, band: "UNASSESSED", values: {}, warnings: [message], errorMessage: message };
  }
}

function resolveTransientInitialPressure(v: EmpiricalFieldMap): number | undefined {
  const abs = optField(v, "initial_p_abs_pa");
  const gauge = optField(v, "initial_p_gauge_pa");
  const reference = optField(v, "reference_pa", 0, true);
  const hasBasis = v.pressure_basis !== undefined && v.pressure_basis !== "";
  const datum = hasBasis ? selectField(v, "pressure_basis", ["absolute", "gauge"] as const) : undefined;
  if (datum === "gauge") {
    if (abs !== undefined) throw new Error("Mixed initial absolute and gauge pressure inputs; clear absolute input");
    return gauge === undefined || reference === undefined ? undefined : gauge + reference;
  }
  if (gauge !== undefined || reference !== undefined) throw new Error("Gauge pressure/reference requires explicit gauge datum");
  return abs;
}

function firstAtOrBelow(x: number[], y: number[], threshold: number): number | null {
  for (let i = 0; i < x.length; i += 1) {
    if (y[i] <= threshold) {
      if (i === 0) return x[0];
      const a = y[i - 1];
      const b = y[i];
      return b === a ? x[i] : x[i - 1] + ((x[i] - x[i - 1]) * (threshold - a)) / (b - a);
    }
  }
  return null;
}

export function evaluateTransient(v: EmpiricalFieldMap): EmpiricalResult {
  try {
    const rho = numField(v, "density_kg_m3", 0, true);
    const c = numField(v, "wave_speed_m_s", 0, true);
    const change = numField(v, "delta_velocity_m_s");
    const mode = selectField(v, "event", ["fast_bound", "reservoir_ramp"] as const);
    const signed = -rho * c * change;
    const initial = resolveTransientInitialPressure(v);
    const id = optField(v, "pipe_id_m", 0, true);
    const fastForce = id === undefined ? null : (signed * Math.PI * id ** 2) / 4;
    if (!Number.isFinite(signed) || (fastForce !== null && !Number.isFinite(fastForce))) {
      throw new Error("Transient calculation outside finite numerical domain");
    }

    let x: number[] = [0, 0];
    let dp: number[] = [0, signed];
    const extraValues: Record<string, number | string | null> = {};
    const warnings = ["Joukowsky pressure is the signed instantaneous change; it does not determine closure-adjusted LOF."];

    if (mode === "reservoir_ramp") {
      const roundTrip = (2 * numField(v, "reach_m", 0, true)) / c;
      const ramp = numField(v, "ramp_s", 0, true);
      const duration = numField(v, "duration_s", 0, true);
      if (initial === undefined) throw new Error("Initial absolute (or gauge + reference) pressure required for reflected trace");
      const reflections = Math.floor(duration / roundTrip);
      if (!Number.isFinite(reflections) || reflections > 500) throw new Error("Limit reflected-wave case to 500 round trips");
      const timeSet = new Set([0, duration]);
      for (let j = 0; j <= reflections; j += 1) {
        const t = j * roundTrip;
        if (t <= duration) timeSet.add(t);
        if (t + ramp <= duration) timeSet.add(t + ramp);
      }
      x = [...timeSet].sort((a, b) => a - b);
      const rampChange = (t: number) => change * Math.min(1, Math.max(0, t / ramp));
      dp = x.map((t) => {
        let reflected = 0;
        for (let j = 1; j <= reflections && j * roundTrip <= t; j += 1) {
          reflected += (j % 2 ? 1 : -1) * rampChange(t - j * roundTrip);
        }
        return rho * c * (2 * reflected - rampChange(t));
      });
      extraValues.round_trip_s = roundTrip;
      extraValues.fast_wave_dp_pa = ramp <= roundTrip ? signed : null;
      extraValues.dp_valve_min_pa = Math.min(...dp);
      extraValues.dp_valve_max_pa = Math.max(...dp);
      warnings.push("Lossless fixed reservoir and prescribed downstream velocity ramp (valve-only reflection diagnostic).");
    }

    const vapor = optField(v, "p_vapor_pa", 0, true);
    const uncertainty = optField(v, "pressure_uncertainty_pa", 0);
    const hasPhase = v.phase !== undefined && v.phase !== "";
    const phase = hasPhase ? selectField(v, "phase", ["liquid", "gas", "multiphase"] as const) : undefined;
    const T = optField(v, "temperature_k", 0, true);
    const basis = typeof v.phase_property_basis === "string" && v.phase_property_basis.trim() !== "" ? v.phase_property_basis.trim() : null;
    const p = initial === undefined ? [] : dp.map((d) => initial + d);
    const minAbs = p.length ? Math.min(...p) : null;
    const gap = minAbs === null || vapor === undefined ? null : minAbs - vapor;
    const eps = 32 * Number.EPSILON * Math.max(1, ...p.map(Math.abs), vapor ?? 0, uncertainty ?? 0);

    let disposition: TransientPhaseDisposition = "DIAGNOSTIC_ONLY";
    let reason = "Missing explicit liquid phase, datum, property basis, temperature, vapor pressure, or uncertainty; linear pressure is illustrative only.";
    if (minAbs !== null && minAbs <= 0) {
      disposition = "DOMAIN_INVALID";
      reason = "Linear trace reaches nonphysical absolute pressure; one-phase model is outside domain.";
    } else if (phase === "multiphase") {
      disposition = "DOMAIN_INVALID";
      reason = "Declared multiphase operation is outside the one-phase pressure model.";
    } else if (phase === "liquid" && gap !== null && gap < -eps) {
      disposition = "DOMAIN_INVALID";
      reason = "Linear minimum absolute pressure falls below Pv; possible vapor formation / column separation.";
    } else if (phase === "liquid" && gap !== null && gap <= (uncertainty ?? 0) + eps) {
      disposition = "REVIEW_REQUIRED";
      reason = "Linear minimum absolute pressure is at saturation or within declared uncertainty.";
    } else if (phase === "liquid" && v.pressure_basis && minAbs !== null && vapor !== undefined && uncertainty !== undefined && T !== undefined && basis !== null) {
      disposition = "WITHIN_DECLARED_LIQUID_PHASE_BOUND";
      reason = "Modeled pressure stays above Pv + uncertainty (bounded linear diagnostic).";
    } else if (phase === "gas") {
      reason = "Gas operation is outside the liquid phase-domain guard; linear signed pressure arithmetic is diagnostic only.";
    }

    const absSeries = p.length === x.length && mode === "reservoir_ramp"
      ? [{ label: "Absolute Valve Pressure (kPa) vs Time (s)", x, y: p.map((pa) => pa / 1000), xLabel: "Time (s)", yLabel: "kPa abs", thresholdY: vapor !== undefined ? vapor / 1000 : undefined, thresholdLabel: vapor !== undefined ? "Pv" : undefined }]
      : undefined;

    return {
      methodId: "transient",
      domainStatus: disposition === "DOMAIN_INVALID" ? "out_of_domain" : disposition === "REVIEW_REQUIRED" ? "review_required" : "in_domain",
      lof: null,
      band: "UNASSESSED",
      values: {
        wave_speed_m_s: c,
        joukowsky_dp_pa: signed,
        adjusted_lof: null,
        ...extraValues,
        phase_disposition: disposition,
        phase_reason: reason,
        initial_abs_pa: initial ?? null,
        min_abs_pa: minAbs,
        vapor_margin_pa: gap,
        first_vapor_crossing_s: phase === "liquid" && vapor !== undefined && p.length && mode === "reservoir_ramp" ? firstAtOrBelow(x, p, vapor) : null,
        first_uncertain_boundary_s: phase === "liquid" && vapor !== undefined && uncertainty !== undefined && p.length && mode === "reservoir_ramp" ? firstAtOrBelow(x, p, vapor + uncertainty) : null,
        diagnostic_fast_force_n: fastForce,
        fast_force_n: disposition === "WITHIN_DECLARED_LIQUID_PHASE_BOUND" ? fastForce : null,
      },
      warnings: [...warnings, reason],
      series: absSeries,
      basisNote: "Joukowsky & Reflected Reservoir Superposition",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { methodId: "transient", domainStatus: "input_error", lof: null, band: "UNASSESSED", values: {}, warnings: [message], errorMessage: message };
  }
}
