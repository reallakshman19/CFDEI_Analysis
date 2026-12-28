import {
  computeEiThermowellT4Kernel,
  TW_WAKE_CONTAINMENT,
  type EmpiricalFieldMap,
  type EmpiricalResult,
} from "@g3d/core-contracts";
import { lofToBand, numField, optField, selectField } from "./numericHelpers";
import { classifySbcActionTier, evaluateType1SbcMatrix } from "./sbcMatrixLookup";

export { TW_WAKE_CONTAINMENT };

const BS7608_PARAMS: Record<string, readonly [m1: number, log10C1: number, s0Mpa: number]> = {
  B: [4.0, 15.0056, 100.0],
  C: [3.5, 13.6263, 78.0],
  D: [3.0, 12.1818, 53.0],
  E: [3.0, 12.017, 47.0],
  F: [3.0, 11.7993, 40.0],
  F2: [3.0, 11.6335, 35.0],
  G: [3.0, 11.3979, 29.0],
  W: [3.0, 11.1987, 25.0],
};

export function evaluateSbcEmpirical(v: EmpiricalFieldMap): EmpiricalResult {
  try {
    const matrixKeys = [
      "fitting_type",
      "branch_length_band",
      "valve_count",
      "parent_schedule_sbc",
      "sbc_nominal_dia",
      "location_on_parent",
    ];
    const hasMatrixInputs = matrixKeys.some((k) => v[k] !== undefined && v[k] !== "");
    const useMatrix = v.sbc_mode === "ei_matrix" || (v.sbc_mode !== "direct_scores" && hasMatrixInputs);

    let geo = optField(v, "geometry_score", 0);
    let loc = optField(v, "location_score", 0);
    let main = optField(v, "main_lof", 0);
    let modifier = geo === undefined || loc === undefined ? null : Math.min(geo, loc);
    let lof = modifier === null || main === undefined ? null : Math.min(1.42 * main, modifier);
    let actionTier = classifySbcActionTier(lof);
    let lofCap: number | null = main === undefined ? null : 1.42 * main;

    if (useMatrix) {
      const mat = evaluateType1SbcMatrix(v);
      geo = mat.lofGeom;
      loc = mat.lofLoc;
      main = optField(v, "main_lof", 0) ?? 1.0;
      modifier = mat.modifier;
      lof = mat.lof;
      lofCap = mat.lofCap;
      actionTier = mat.actionTier;
    }

    const values: EmpiricalResult["values"] = {
      modifier,
      lof,
      lof_geom: geo ?? null,
      lof_loc: loc ?? null,
      lof_cap: lofCap,
      action_tier: actionTier,
      root_moment_nm: null,
      nominal_stress_pa: null,
      tip_displacement_m: null,
      first_rayleigh_hz: null,
      weld_hotspot_stress: null,
    };
    const warnings = ["Enter geometry and location scores from EI Table 2.11/2.12. Cantilever stress is nominal section stress."];
    const beamKeys = ["od_m", "id_m", "length_m", "young_pa", "density_kg_m3", "tip_mass_kg", "tip_force_n"];
    if (beamKeys.some((k) => v[k] !== undefined && v[k] !== "")) {
      try {
        const od = numField(v, "od_m", 0, true);
        const id = numField(v, "id_m", 0);
        const length = numField(v, "length_m", 0, true);
        if (id >= od) throw new Error("Bore must be smaller than outside diameter");
        const e = numField(v, "young_pa", 0, true);
        const rho = numField(v, "density_kg_m3", 0, true);
        const mass = numField(v, "tip_mass_kg", 0);
        const force = numField(v, "tip_force_n");
        const area = (Math.PI * (od ** 2 - id ** 2)) / 4;
        const inertia = (Math.PI * (od ** 4 - id ** 4)) / 64;
        const stiffness = (3 * e * inertia) / length ** 3;
        const modalMass = mass + (33 / 140) * rho * area * length;
        Object.assign(values, {
          root_moment_nm: force * length,
          nominal_stress_pa: (force * length * od) / (2 * inertia),
          tip_displacement_m: force / stiffness,
          first_rayleigh_hz: Math.sqrt(stiffness / modalMass) / (2 * Math.PI),
        });
      } catch (e) {
        warnings.push(`Cantilever unassessed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return { methodId: "sbc", domainStatus: "in_domain", lof, band: lofToBand(lof), values, warnings, basisNote: "EI 2008 Section 2.11 SBC" };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { methodId: "sbc", domainStatus: "input_error", lof: null, band: "UNASSESSED", values: {}, warnings: [message], errorMessage: message };
  }
}

export function evaluateEiTwT4(v: EmpiricalFieldMap): EmpiricalResult {
  try {
    const L = numField(v, "length_m", 0, true);
    const D = numField(v, "root_od_m", 0, true);
    const B = numField(v, "tip_od_m", 0, true);
    const d = numField(v, "bore_m", 0);
    const E = numField(v, "young_pa", 0, true);
    const rho = numField(v, "solid_density", 0, true);
    const fRho = numField(v, "density_kg_m3", 0, true);
    const mu = numField(v, "viscosity_pa_s", 0, true);
    const U = numField(v, "velocity_m_s", 0);
    const shape = selectField(v, "shape", ["straight", "tapered", "stepped"] as const);
    const mountRaw = selectField(v, "parent_schedule", ["160+", "80-159", "80–159", "40-79", "40–79", "below40"] as const);
    const parentSchedule = mountRaw.replace("–", "-") as "160+" | "80-159" | "40-79" | "below40";
    const gusset = selectField(v, "gussets", ["yes", "no"] as const);
    const step = shape === "stepped" ? optField(v, "reduced_length_m", 0, true) : undefined;
    if (shape === "stepped" && (step === undefined || step >= L)) {
      throw new Error("Supply reduced step length below total length");
    }

    const out = computeEiThermowellT4Kernel({
      lengthM: L,
      rootOdM: D,
      tipOdM: B,
      boreM: d,
      reducedLengthM: step,
      youngPa: E,
      solidDensity: rho,
      fluidDensity: fRho,
      viscosityPaS: mu,
      velocityMs: U,
      shape,
      parentSchedule,
      gussets: gusset === "yes",
    });

    const historical = "Historical EI 2008 T4.2 screen, distinct from ASME PTC 19.3 TW-2016.";
    if (out.wakeStatus === "NO_DECLARED_FLOW") {
      return {
        methodId: "thermowell_ei_t4",
        domainStatus: "review_required",
        lof: null,
        band: "UNASSESSED",
        values: {
          dry_structural_hz: out.dryStructuralHz,
          parent_wall_modifier: out.parentWallModifier,
          mounted_frequency_hz: out.mountedFrequencyHz,
          reynolds: out.reynolds,
          strouhal: out.strouhal,
          excitation_hz: out.excitationHz,
          frequency_ratio: out.frequencyRatio,
          lof: out.lof,
          wake_status: out.wakeStatus,
        },
        warnings: [historical, "Zero velocity declared: no wake excitation or LOF assessed."],
        basisNote: "EI 2008 T4.2 Historical Screen",
      };
    }

    return {
      methodId: "thermowell_ei_t4",
      domainStatus: "in_domain",
      lof: out.lof,
      band: lofToBand(out.lof),
      values: {
        dry_structural_hz: out.dryStructuralHz,
        parent_wall_modifier: out.parentWallModifier,
        mounted_frequency_hz: out.mountedFrequencyHz,
        reynolds: out.reynolds,
        strouhal: out.strouhal,
        excitation_hz: out.excitationHz,
        frequency_ratio: out.frequencyRatio,
        lof: out.lof,
        wake_status: out.wakeStatus,
      },
      warnings: [historical],
      basisNote: "EI 2008 T4.2 Historical Screen",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      methodId: "thermowell_ei_t4",
      domainStatus: message.startsWith("OUT_OF_DOMAIN:") ? "out_of_domain" : "input_error",
      lof: null,
      band: "UNASSESSED",
      values: {},
      warnings: [message],
      errorMessage: message,
    };
  }
}

export function evaluatePtc193TwEmpirical(v: EmpiricalFieldMap): EmpiricalResult {
  try {
    const L = numField(v, "insertion_m", 0.015);
    const aMm = numField(v, "root_od_mm", 8);
    const bMm = numField(v, "tip_od_mm", 6);
    const dMm = numField(v, "bore_id_mm", 2);
    const E = numField(v, "young_pa", 1e9, true);
    const rhoM = numField(v, "metal_density_kg_m3", 100, true);
    const vel = numField(v, "fluid_velocity_ms", 0);
    const rhoF = numField(v, "fluid_density_kg_m3", 0.01, true);
    const mu = numField(v, "fluid_viscosity_pa_s", 1e-7, true);
    const zeta = optField(v, "damping_ratio", 1e-4) ?? 0.0005;

    if (bMm > aMm || dMm >= bMm || dMm > bMm * 0.85) throw new Error("Thermowell geometry outside simplified screening domain; no dimensions clamped.");
    const aM = aMm * 0.001;
    const bM = Math.min(aM, bMm * 0.001);
    const dM = Math.min(bM * 0.85, dMm * 0.001);
    const bAvg = 0.5 * (aM + bM);
    const re = (rhoF * Math.abs(vel) * bM) / mu;
    const st = re < 1300 ? 0.22 * (1 - 22 / Math.max(40, re)) : re <= 5e5 ? 0.22 : 0.25;
    const wakeHz = (st * Math.abs(vel)) / bM;

    const iAvg = (Math.PI / 64) * (bAvg ** 4 - dM ** 4);
    const areaM = (Math.PI / 4) * (bAvg * bAvg - dM * dM);
    const taper = 1 + 0.38 * ((aM - bM) / bAvg);
    const fnAir = taper * ((1.875104 ** 2) / (2 * Math.PI * L * L)) * Math.sqrt((E * iAvg) / (rhoM * areaM));
    const mMetal = rhoM * areaM;
    const mFluid = rhoF * (Math.PI / 4) * bAvg * bAvg;
    const fnFluid = fnAir * Math.sqrt(mMetal / (mMetal + mFluid));
    const ratio = wakeHz / Math.max(1e-6, fnFluid);
    const ns = (Math.PI * Math.PI * zeta * mMetal) / Math.max(1e-9, rhoF * bM * bM);
    const inLineRisk = ns < 2.5 && ratio >= 0.4;
    const transRisk = ratio >= 0.8;
    const passes = !inLineRisk && !transRisk;
    const iRoot = (Math.PI / 64) * (aM ** 4 - dM ** 4);
    const mRoot = 0.5 * 1.4 * (0.5 * rhoF * vel * vel) * bAvg * L * L;
    const dragMpa = ((mRoot * 0.5 * aM) / Math.max(1e-18, iRoot)) / 1e6;

    const sweepMax = Math.max(10, Math.abs(vel) * 1.5);
    const xs: number[] = [];
    const ys: number[] = [];
    for (let k = 0; k <= 20; k += 1) {
      const u = (sweepMax * k) / 20;
      const reU = (rhoF * u * bM) / mu;
      const stU = reU < 1300 ? 0.22 * (1 - 22 / Math.max(40, reU)) : reU <= 5e5 ? 0.22 : 0.25;
      xs.push(Number(u.toFixed(2)));
      ys.push((stU * u) / bM / Math.max(1e-6, fnFluid));
    }

    const lof = transRisk ? 1 : inLineRisk ? 0.7 : 0.2;
    return {
      methodId: "thermowell_ptc193",
      domainStatus: "review_required",
      lof: null,
      band: "UNASSESSED",
      values: {
        reynolds: re,
        strouhal: st,
        wake_frequency_hz: wakeHz,
        fn_air_hz: fnAir,
        fn_fluid_hz: fnFluid,
        frequency_ratio: ratio,
        scranton_number: ns,
        in_line_risk: inLineRisk ? "FAIL" : "OK",
        transverse_risk: transRisk ? "FAIL" : "OK",
        steady_drag_mpa: dragMpa,
        verdict: passes ? "SCREENING_LOW_RISK" : "SCREENING_LOCK_IN_REVIEW",
        diagnostic_lof: lof, authority: "UNQUALIFIED_SIMPLIFIED_SCREEN",
      },
      warnings: ["Simplified wake/frequency indicator only; PTC pressure, static/dynamic stress, connection, sensor mass and complete frequency qualification are not implemented. No code PASS or authoritative LOF."],
      series: [{ label: "Wake Ratio (fs / fn_fluid) vs Velocity (m/s)", x: xs, y: ys, xLabel: "Velocity (m/s)", yLabel: "fs/fn", thresholdY: 0.8, thresholdLabel: "0.8 Limit" }],
      basisNote: "Simplified thermowell wake/frequency estimate, not ASME PTC 19.3 TW qualification",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { methodId: "thermowell_ptc193", domainStatus: "input_error", lof: null, band: "UNASSESSED", values: {}, warnings: [message], errorMessage: message };
  }
}

export function evaluateBs7608Empirical(v: EmpiricalFieldMap): EmpiricalResult {
  try {
    const weldClass = selectField(v, "weld_class", ["B", "C", "D", "E", "F", "F2", "G", "W"] as const);
    const ampMpa = numField(v, "stress_amp_mpa", 0);
    const scf = Math.max(1, optField(v, "scf", 1) ?? 1);
    const freqHz = Math.max(1e-3, numField(v, "frequency_hz", 0, true));
    const wallMm = Math.max(1, numField(v, "wall_mm", 1));
    const designYears = Math.max(0.01, optField(v, "design_life_years", 0.01) ?? 20);
    const [m1, log10C1, s0] = BS7608_PARAMS[weldClass];
    const rangeMpa = 2 * ampMpa * scf;
    const tFactor = wallMm > 16 ? (wallMm / 16) ** 0.25 : 1;
    const effRange = rangeMpa * tFactor;
    const designCycles = freqHz * 3600 * 24 * 365.25 * designYears;

    let cycles = 1e15;
    let infinite = false;
    if (effRange <= 1e-6 || effRange <= s0 * 0.55) {
      infinite = true;
    } else if (effRange >= s0) {
      cycles = 10 ** log10C1 / effRange ** m1;
    } else {
      const next = 1e7 * (s0 / effRange) ** (m1 + 2);
      cycles = Math.min(1e15, next);
      infinite = next > 1e13;
    }
    const lifeHours = cycles / (freqHz * 3600);
    const lifeYears = lifeHours / (24 * 365.25);
    const damage = designCycles / Math.max(1, cycles);
    const passes = infinite || damage <= 1;

    const xs = [1e4, 1e5, 1e6, 1e7, 1e8, 1e9];
    const ys = xs.map((n) => (n <= 1e7 ? (10 ** log10C1 / n) ** (1 / m1) : s0 * (1e7 / n) ** (1 / (m1 + 2))));

    return {
      methodId: "bs7608_fatigue",
      domainStatus: "review_required",
      lof: null,
      band: "UNASSESSED",
      values: {
        weld_class: weldClass,
        stress_range_mpa: rangeMpa,
        thickness_factor: tFactor,
        effective_range_mpa: effRange,
        endurance_limit_mpa: s0,
        allowable_cycles: cycles, design_cycles: designCycles, diagnostic_lof: passes ? 0.2 : Math.min(1, damage),
        fatigue_life_hours: lifeHours,
        fatigue_life_years: lifeYears,
        damage_ratio: damage,
        verdict: infinite ? "BELOW_MODEL_CUTOFF" : passes ? "DIAGNOSTIC_DAMAGE_LE_1" : "DIAGNOSTIC_DAMAGE_GT_1",
        authority: "UNQUALIFIED_CURVE_ASSUMPTION",
      },
      warnings: ["Diagnostic S-N arithmetic only; curve coefficients, thickness/detail applicability, load spectrum and cutoff require independent source qualification. No claim of infinite life or BS 7608 compliance."],
      series: [{ label: `BS 7608 Class ${weldClass} S-N Curve (MPa vs Cycles N)`, x: xs.map((n) => Math.log10(n)), y: ys, xLabel: "log10(N)", yLabel: "DeltaSigma (MPa)", thresholdY: effRange, thresholdLabel: "Applied" }],
      basisNote: "BS 7608-oriented S-N diagnostic; curve source not independently qualified",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { methodId: "bs7608_fatigue", domainStatus: "input_error", lof: null, band: "UNASSESSED", values: {}, warnings: [message], errorMessage: message };
  }
}

export function evaluateB313ElbowEmpirical(v: EmpiricalFieldMap): EmpiricalResult {
  try {
    const odMm = numField(v, "od_mm", 5, true);
    const tMm = numField(v, "wall_mm", 0.5, true);
    const bendM = numField(v, "bend_radius_m", 0.01, true);
    const pBar = optField(v, "pressure_bar", 0) ?? 0;
    const momNm = optField(v, "moment_nm", 0) ?? 0;
    if (2 * tMm >= odMm) throw new Error("Wall thickness leaves no bore");

    const ro = odMm * 0.0005;
    const t = tMm * 0.001;
    const ri = ro - t;
    const rm = 0.5 * (ro + ri);
    const h = (t * bendM) / (rm * rm);
    const kFlex = Math.max(1, 1.65 / h);
    const ii = Math.max(1, 0.9 / h ** (2 / 3));
    const io = Math.max(1, 0.75 / h ** (2 / 3));
    const Z = (Math.PI * (ro ** 4 - ri ** 4)) / (4 * ro);
    const hoopMpa = ((pBar * 1e5 * odMm) / (2 * tMm)) / 1e6;
    const bendIntMpa = ((Math.max(ii, io) * Math.abs(momNm)) / Z) / 1e6;
    const combinedMpa = hoopMpa + bendIntMpa;

    return {
      methodId: "b313_elbow",
      domainStatus: "review_required",
      lof: null,
      band: "UNASSESSED",
      values: {
        mean_radius_mm: rm * 1000,
        characteristic_h: h,
        flexibility_k: kFlex,
        sif_in_plane_ii: ii,
        sif_out_of_plane_io: io,
        section_modulus_m3: Z,
        hoop_stress_mpa: hoopMpa,
        intensified_bending_mpa: bendIntMpa,
        combined_peak_mpa: combinedMpa,
      },
      warnings: ["Legacy smooth-bend formula diagnostic; edition, B31J applicability, load combination and allowable stress not independently qualified. Not a B31.3 code compliance check."],
      basisNote: "Legacy Appendix D smooth elbow diagnostic; code authority held",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { methodId: "b313_elbow", domainStatus: "input_error", lof: null, band: "UNASSESSED", values: {}, warnings: [message], errorMessage: message };
  }
}
