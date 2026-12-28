import {
  computeAivFatigueT27Kernel,
  computeCarucciMuellerPwlDb,
  computeEisingerAllowablePwlDb,
  computeFipT26Kernel,
  T27_LIMITS,
  type EmpiricalFieldMap,
  type EmpiricalResult,
  type EmpiricalSeries,
} from "@g3d/core-contracts";
import {
  boolField,
  finiteNum,
  lofToBand,
  numField,
  NumericalDomainError,
  optField,
  posNum,
  selectField,
} from "./numericHelpers";

export { T27_LIMITS };

export interface T27FatigueInput {
  pwlDb: number;
  mainOdMm: number;
  mainWallMm: number;
  branchOdMm: number;
  weldolet: boolean;
  duplex: boolean;
}

export interface T27FatigueResult {
  dOverT: number;
  belowCutoff: boolean;
  lofAtCutoff: number | null;
  log10N: number | null;
  flm1: number | null;
  flm2: number | null;
  flm3: number | null;
  lof: number;
}

export function supportEquivalentMm(lengthMm: number, angleDeg: number, mainOdMm: number): number {
  if (!Number.isFinite(lengthMm) || lengthMm <= 0) throw new Error("Support length requires a positive finite value");
  if (!Number.isFinite(angleDeg) || angleDeg <= 0 || angleDeg > 180) {
    throw new Error("Support angle must be >0 and <=180 degrees; full-encirclement supports are not covered");
  }
  if (!Number.isFinite(mainOdMm) || mainOdMm <= 0) throw new Error("Main OD requires a positive finite value");
  return Math.min(lengthMm, mainOdMm * Math.sin((angleDeg * Math.PI) / 360));
}

export function computeAivFatigueT27(input: T27FatigueInput): T27FatigueResult {
  return computeAivFatigueT27Kernel(input);
}

export function evaluateAivAndT27(v: EmpiricalFieldMap): EmpiricalResult {
  try {
    const basis = selectField(v, "pressure_basis", ["absolute", "gauge"] as const);
    const gamma = optField(v, "gamma", 1, true);
    const critical =
      gamma === undefined
        ? null
        : posNum(Math.exp((-gamma / (gamma - 1)) * Math.log1p((gamma - 1) / 2)), "ideal nozzle critical pressure ratio");
    const offset = basis === "absolute" ? 0 : optField(v, "reference_pa", 0, true);
    const values: EmpiricalResult["values"] = {
      critical_ratio: critical,
      p_up_abs_pa: null,
      p_down_abs_pa: null,
      pressure_ratio: null,
      ideal_nozzle: null,
      source_pwl_db: null,
      t27_d_over_t: null,
      t27_branch_equiv_mm: null,
      t27_lof_at_cutoff: null,
      t27_log10_n: null,
      eisinger_pwl_allow_db: null,
      ring_freq_hz: null,
      eisinger_verdict: null,
      lof: null,
    };
    if (offset === undefined) {
      return {
        methodId: "aiv_t27",
        domainStatus: "input_error",
        lof: null,
        band: "UNASSESSED",
        values,
        warnings: ["Supply gauge reference pressure to compare operating pressures."],
      };
    }

    const rawUp = numField(v, "up_pa");
    const rawDown = numField(v, "down_pa");
    const up = finiteNum(rawUp + offset, "AIV absolute upstream pressure");
    const down = finiteNum(rawDown + offset, "AIV absolute downstream pressure");
    if (rawUp !== rawDown && up === down) {
      throw new NumericalDomainError("pressure datum conversion lost the declared pressure difference");
    }
    if (up <= 0 || down <= 0 || down > up) {
      throw new Error("Require positive absolute pressures with downstream at or below upstream");
    }
    const ratio = posNum(down / up, "AIV absolute pressure ratio");
    values.p_up_abs_pa = up;
    values.p_down_abs_pa = down;
    values.pressure_ratio = ratio;
    values.ideal_nozzle =
      critical === null ? null : Math.abs(ratio - critical) <= 1e-12 ? "boundary" : ratio < critical ? "choked" : "subcritical";

    const warnings = ["Ideal nozzle pressure ratio and EI gas-device source PWL are separate screening observables."];
    const flow = optField(v, "mass_kg_s", 0, true);
    const temp = optField(v, "temperature_k", 0, true);
    const molar = optField(v, "molar_mass_kg_kmol", 0, true);
    if (flow !== undefined && temp !== undefined && molar !== undefined && up > down) {
      const sonic = selectField(v, "sonic_factor", ["nonsonic", "sonic", "upper_estimate"] as const);
      const drop = posNum(up - down, "AIV pressure drop");
      posNum(drop / up, "AIV fractional pressure drop");
      posNum(temp / molar, "AIV temperature/molar ratio");
      const trimDb = optField(v, "low_noise_trim_db", 0) ?? 0;
      const pwl = finiteNum(
        computeCarucciMuellerPwlDb({
          upPa: up,
          downPa: down,
          massFlowKgS: flow,
          tempK: temp,
          molarMassKgKmol: molar,
          sonicFactor: sonic,
          lowNoiseTrimDb: trimDb,
        }),
        "AIV source PWL"
      );
      values.source_pwl_db = pwl;
      if (sonic === "upper_estimate") warnings.push("Sonic state unknown; source PWL uses +6 dB upper estimate.");
    } else {
      warnings.push("Source PWL requires mass flow, temperature, molar mass, and positive pressure drop.");
    }

    // Optional EI T2.7 fatigue check & Eisinger / thin-shell ring frequency on welded connection
    const mainOd = optField(v, "main_od_mm", 0, true);
    const mainWall = optField(v, "main_wall_mm", 0, true);
    const pwlInput = optField(v, "point_pwl_db", 0, true) ?? (typeof values.source_pwl_db === "number" ? values.source_pwl_db : undefined);
    if (mainOd !== undefined && mainWall !== undefined && mainOd > 2 * mainWall) {
      const eisingerAllow = computeEisingerAllowablePwlDb(mainOd / mainWall);
      const youngPa = optField(v, "young_pa", 0, true) ?? 200e9;
      const metalRho = optField(v, "solid_density", 0, true) ?? 7850;
      const meanRadiusM = (mainOd - mainWall) / 2000;
      values.eisinger_pwl_allow_db = eisingerAllow;
      values.ring_freq_hz = (1 / (2 * Math.PI * meanRadiusM)) * Math.sqrt(youngPa / metalRho);
      if (pwlInput !== undefined) {
        values.eisinger_verdict = pwlInput < 155 ? "SCREEN OUT (<155 dB)" : pwlInput <= eisingerAllow ? "CHECK BRANCH/FEA" : "EXCEEDS ALLOWABLE";
      }
    }
    let series: EmpiricalSeries[] | undefined;
    let outOfDomain = false;
    if (mainOd !== undefined && mainWall !== undefined && pwlInput !== undefined) {
      try {
        const supLen = optField(v, "support_length_mm", 0, true);
        const supAngle = optField(v, "support_angle_deg", 0, true);
        const branchMm =
          supLen !== undefined && supAngle !== undefined
            ? supportEquivalentMm(supLen, supAngle, mainOd)
            : optField(v, "branch_od_mm", 0, true);
        if (branchMm !== undefined) {
          const weldolet = boolField(v, "weldolet", false);
          const duplex = boolField(v, "duplex", false);
          values.t27_branch_equiv_mm = branchMm;
          const fat = computeAivFatigueT27({ pwlDb: pwlInput, mainOdMm: mainOd, mainWallMm: mainWall, branchOdMm: branchMm, weldolet, duplex });
          values.t27_d_over_t = fat.dOverT;
          values.t27_lof_at_cutoff = fat.lofAtCutoff;
          values.t27_log10_n = fat.log10N;
          values.lof = fat.lof;
          if (fat.belowCutoff) warnings.push(`Point PWL below 155 dB cutoff (T2.7 LOF = 0.29; at 155 dB step = ${fat.lofAtCutoff?.toFixed(3)}).`);
          const xs: number[] = [];
          const ys: number[] = [];
          for (let p = 155; p <= 195; p += 2) {
            xs.push(p);
            ys.push(computeAivFatigueT27({ pwlDb: p, mainOdMm: mainOd, mainWallMm: mainWall, branchOdMm: branchMm, weldolet, duplex }).lof);
          }
          series = [{ label: "EI T2.7 Main-Line LOF vs Point PWL (dB)", x: xs, y: ys, xLabel: "PWL (dB)", yLabel: "LOF", thresholdY: 0.5, thresholdLabel: "High 0.5" }];
        }
      } catch (e) {
        outOfDomain = true;
        warnings.push(`EI T2.7 unassessed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    const lof = typeof values.lof === "number" ? values.lof : null;
    return {
      methodId: "aiv_t27",
      domainStatus: outOfDomain ? "out_of_domain" : "in_domain",
      lof,
      band: lofToBand(lof),
      values,
      warnings,
      series,
      basisNote: "EI AVIFF Jan 2008 Carucci-Mueller PWL & Table 2.7 Fatigue",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { methodId: "aiv_t27", domainStatus: "input_error", lof: null, band: "UNASSESSED", values: {}, warnings: [message], errorMessage: message };
  }
}

export function evaluateFipT26(v: EmpiricalFieldMap): EmpiricalResult {
  try {
    const k = computeFipT26Kernel({
      densityKgM3: numField(v, "density_kg_m3", 0, true),
      velocityMs: numField(v, "velocity_m_s", 0),
      viscosityPaS: numField(v, "viscosity_pa_s", 0, true),
      speedOfSoundMs: numField(v, "sound_m_s", 0, true),
      mainIdM: numField(v, "main_id_m", 0, true),
      branchIdM: numField(v, "diameter_m", 0, true),
      lengthM: numField(v, "length_m", 0, true),
      endCorrectionFactor: optField(v, "end_correction_factor", 0) ?? 0.4,
    });
    const values: EmpiricalResult["values"] = {
      reynolds: k.reynolds,
      critical_diameter_m: k.criticalDiameterM,
      acoustic_hz: k.acousticHz,
      effective_length_m: k.effectiveLengthM,
      quarter_wave_hz: k.quarterWaveHz,
      quarter_wave_st: k.quarterWaveSt,
      lockin_verdict: k.lockinVerdict,
      strouhal: k.strouhal,
      excitation_hz: k.excitationHz,
      frequency_ratio: k.frequencyRatio,
      lof: k.lof2008,
      basis: k.basis,
    };
    return {
      methodId: "fip_t26",
      domainStatus: "in_domain",
      lof: k.lof2008,
      band: lofToBand(k.lof2008),
      values,
      warnings: ["EI 2008 T2.6 empirical screening for a simple closed-ended gas sidebranch."],
      basisNote: "EI 2008 Table 2.6",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isOod = message.startsWith("OUT_OF_DOMAIN:");
    return {
      methodId: "fip_t26",
      domainStatus: isOod ? "out_of_domain" : "input_error",
      lof: null,
      band: "UNASSESSED",
      values: {},
      warnings: [message],
      errorMessage: message,
      basisNote: "EI 2008 Table 2.6",
    };
  }
}
