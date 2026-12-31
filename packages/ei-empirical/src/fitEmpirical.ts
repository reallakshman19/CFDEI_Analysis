import type { EmpiricalFieldMap, EmpiricalResult, FitSupportClass } from "@g3d/core-contracts";
import {
  computeBelfroidSlugging,
  FIT_SUPPORTS,
  fitFvFactor,
  supportSpanClass,
} from "@g3d/core-contracts";
import {
  closeTo,
  finiteNum,
  lofToBand,
  numField,
  NumericalDomainError,
  optField,
  posNum,
  prod,
  quot,
  selectField,
} from "./numericHelpers";

export { FIT_SUPPORTS, fitFvFactor, supportSpanClass, type FitSupportClass };

const FIT_UNIT_FACTORS: Record<string, number> = {
  od_m: 0.0254,
  wall_m: 0.0254,
  id_m: 0.0254,
  span_m: 0.3048,
  density_kg_m3: 16.01846337396,
  viscosity_pa_s: 0.001,
  velocity_m_s: 0.3048,
  mass_flow_kg_s: 0.45359237,
  gas_mass_kg_s: 0.45359237,
  liquid_mass_kg_s: 0.45359237,
  gas_density_kg_m3: 16.01846337396,
  liquid_density_kg_m3: 16.01846337396,
};

export function convertFitUnitMap(values: EmpiricalFieldMap, to: "SI" | "US"): EmpiricalFieldMap {
  const from = values.units ?? "SI";
  if (!["", "SI", "US"].includes(String(from))) {
    throw new Error("units: Select a supported input unit system");
  }
  const next: EmpiricalFieldMap = { ...values, units: to };
  if ((from === "US") === (to === "US")) return next;
  for (const [key, factor] of Object.entries(FIT_UNIT_FACTORS)) {
    if (values[key] === undefined || values[key] === "") continue;
    const n = numField(values, key);
    const converted = to === "US" ? n / factor : n * factor;
    if (!Number.isFinite(converted) || (n !== 0 && converted === 0)) {
      throw new Error(`${key} cannot be converted without losing its numerical value`);
    }
    next[key] = converted;
  }
  return next;
}

export function evaluateFitEmpirical(rawInputs: EmpiricalFieldMap): EmpiricalResult {
  try {
    let v = { ...rawInputs };
    if (v.units === "US") {
      for (const [key, factor] of Object.entries(FIT_UNIT_FACTORS)) {
        if (v[key] !== undefined && v[key] !== "") {
          v[key] = prod(numField(v, key), factor, `${key} SI conversion`);
        }
      }
    } else if (v.units !== undefined && v.units !== "" && v.units !== "SI") {
      throw new Error("Select a supported input unit system");
    }

    const od = numField(v, "od_m", 0, true);
    const t = numField(v, "wall_m", 0, true);
    const id = od - 2 * t;
    if (id <= 0) throw new Error("Wall thickness leaves no internal flow area");
    const suppliedId = optField(v, "id_m", 0, true);
    const warnings: string[] = [];
    if (suppliedId !== undefined && !closeTo(id, suppliedId, 0.001)) {
      throw new Error("ID contradicts OD and wall");
    }
    if (suppliedId !== undefined && suppliedId !== id) {
      warnings.push("Reported ID rounded; flow area uses explicit reported ID.");
    }
    const area = posNum((Math.PI * (suppliedId ?? id) ** 2) / 4, "FIT area");
    const phase = selectField(v, "phase", ["gas", "liquid", "multiphase"] as const);
    let mu: number | undefined;
    try { mu = optField(v, "viscosity_pa_s", 0, true); }
    catch (e) { warnings.push(`Viscosity unavailable: ${String(e)}`); }

    let mass = optField(v, "mass_flow_kg_s", 0);
    let vel = optField(v, "velocity_m_s", 0);
    let rho: number;
    const phaseFlowKeys = ["gas_mass_kg_s", "gas_density_kg_m3", "liquid_mass_kg_s"];
    const hasBulkDensity = v.density_kg_m3 !== undefined && v.density_kg_m3 !== "";
    const usePhaseFlowBalance =
      phase === "multiphase" &&
      (phaseFlowKeys.some((k) => v[k] !== undefined && v[k] !== "") ||
        (!hasBulkDensity && v.liquid_density_kg_m3 !== undefined && v.liquid_density_kg_m3 !== ""));
    if (usePhaseFlowBalance) {
      const gm = numField(v, "gas_mass_kg_s", 0);
      const lm = numField(v, "liquid_mass_kg_s", 0);
      const q = finiteNum(
        quot(gm, numField(v, "gas_density_kg_m3", 0, true), "gas volume flow") +
          quot(lm, numField(v, "liquid_density_kg_m3", 0, true), "liquid volume flow"),
        "mixture volume flow"
      );
      if (q <= 0) throw new Error("Phase flows sum to zero; supply bulk density for a zero-flow screen");
      rho = posNum(quot(finiteNum(gm + lm, "mixture mass flow"), q, "mixture density"), "mixture density");
      if ((mass !== undefined && !closeTo(mass, gm + lm)) || (vel !== undefined && !closeTo(vel, q / area))) {
        warnings.push("Explicit phase-flow balance governs; entered bulk quantities disagree.");
      }
      mass = finiteNum(gm + lm, "mixture mass flow");
      vel = quot(q, area, "mixture velocity");
    } else {
      rho = numField(v, "density_kg_m3", 0, true);
    }

    if (mass === undefined && vel === undefined) throw new Error("Supply mass flow or velocity");
    const massPerM = posNum(prod(rho, area, "flow mass per metre"), "flow mass per metre");
    let u = vel ?? quot(mass!, massPerM, "mass-derived velocity");
    if (mass !== undefined && vel !== undefined && !closeTo(vel, quot(mass, massPerM, "mass-derived velocity"))) {
      const basis = selectField(v, "flow_basis", ["mass_flow", "velocity"] as const);
      u = basis === "mass_flow" ? quot(mass, massPerM, "mass-derived velocity") : vel;
      warnings.push(`Conflicting flow entries; explicit ${basis} governs.`);
    }

    const rhoV2 = prod(prod(rho, u, "density x velocity"), u, "FIT rho v2");
    const fvf = phase === "gas" ? (mu === undefined ? null : posNum(Math.sqrt(quot(mu, 0.001, "viscosity factor")), "viscosity factor")) : 1;
    const values: EmpiricalResult["values"] = {
      support: null,
      area_m2: area,
      velocity_m_s: u,
      mass_flow_kg_s: prod(massPerM, u, "mass flow"),
      rho_v2_pa: rhoV2,
      reynolds: mu === undefined ? null : quot(prod(prod(rho, u, "density x velocity"), suppliedId ?? id, "Re numerator"), mu, "Reynolds number"),
      fvf,
      d_over_t: quot(od, t, "OD/wall"),
      fv_pa: null,
      fv_regime: null,
      standard_lof: null,
      advanced_fv_pa: null,
      advanced_lof: null,
      governing_lof: null,
      governing_basis: "standard",
      weber_number: null,
      belfroid_f_rms_n: null,
      vof_validity: null,
      band: "UNASSESSED",
    };

    let outOfDomain = false;
    try {
      const span = optField(v, "span_m", 0, true);
      const support = span !== undefined ? supportSpanClass(od * 1000, span) : selectField(v, "support", FIT_SUPPORTS);
      values.support = support;
      if (span !== undefined && v.support && v.support !== support) {
        warnings.push("Span-derived support governs; explicit support differs.");
      }
      const standard = posNum(fitFvFactor(od * 1000, od / t, support), "FIT standard flow factor");
      values.fv_pa = standard;
      values.fv_regime =
        od * 1000 > 762
          ? "GS 09 54405 (>762 mm)"
          : od * 1000 <= 219.1 && (support === "medium" || support === "flexible")
            ? "EI Exp (60-219 mm)"
            : "EI Power (<=762 mm)";
      if (od * 1000 > 762) {
        warnings.push(
          span !== undefined
            ? "OD > 762 mm: Fv uses Shell GS 09 54405 large-diameter extension (to 2,032 mm); T2-1 span thresholds clamped at 762 mm."
            : "OD > 762 mm: Fv uses Shell GS 09 54405 large-diameter extension (to 2,032 mm)."
        );
      }
      if (fvf === null) throw new Error("Gas viscosity is required for FIT LOF");
      const stdLof = quot(prod(rhoV2, fvf, "FIT standard LOF numerator"), standard, "FIT standard LOF");
      values.standard_lof = stdLof;
      let governing = stdLof;
      try {
        const hz = optField(v, "fn_hz", 0, true);
        const rpm = optField(v, "fn_rpm", 0, true);
        if (hz !== undefined && rpm !== undefined && !closeTo(hz, rpm / 60, 1e-6)) {
          throw new Error("Natural frequency in Hz and rpm conflicts");
        }
        const fn = hz ?? (rpm === undefined ? undefined : rpm / 60);
        if (support === "flexible" && stdLof >= 1 && fn !== undefined && fn > 1 && fn <= 3) {
          const advFv = posNum(fitFvFactor(od * 1000, od / t, support, fn), "FIT advanced flow factor");
          const advLof = quot(prod(rhoV2, fvf, "FIT advanced LOF numerator"), advFv, "FIT advanced LOF");
          values.advanced_fv_pa = advFv;
          values.advanced_lof = advLof;
          governing = advLof;
          values.governing_basis = "advanced";
        } else if (support === "flexible" && stdLof >= 1) {
          warnings.push("Advanced estimate not applicable without frequency >1 and <=3 Hz.");
        }
      } catch (e) {
        if (e instanceof NumericalDomainError) throw e;
        warnings.push(`Advanced FIT not assessed: ${e instanceof Error ? e.message : String(e)}`);
      }
      values.governing_lof = governing;
      values.band = lofToBand(governing);
    } catch (e) {
      if (e instanceof NumericalDomainError) throw e;
      outOfDomain = true;
      warnings.push(e instanceof Error ? e.message : String(e));
    }

    if (phase === "multiphase") {
      const sigma = optField(v, "surface_tension_n_m", 0, true);
      const pBarg = optField(v, "pressure_barg");
      const cBelf = optField(v, "belfroid_c", 0, true);
      const rhoLiq = optField(v, "liquid_density_kg_m3", 0, true) ?? rho;
      if (sigma !== undefined) {
        const slug = computeBelfroidSlugging({
          liquidDensityKgM3: rhoLiq,
          mixtureVelocityMs: u,
          innerDiameterM: suppliedId ?? id,
          surfaceTensionNm: sigma,
          belfroidC: cBelf,
          pressureBarg: pBarg,
        });
        values.weber_number = slug.weberNumber;
        values.belfroid_f_rms_n = slug.fRmsN;
        values.vof_validity = slug.vofValidity;
        if (pBarg !== undefined && pBarg > 40) {
          warnings.push("Operating pressure > 40 barg: standard piston-slug VOF overpredicts forces (MP_BM_2B droplet entrainment).");
        }
      } else {
        if (pBarg !== undefined) {
          values.vof_validity = pBarg <= 40 ? "VALID (<=40 barg)" : "CAUTION (>40 barg)";
        }
        warnings.push("Bulk momentum flux only; slugging/churn loads are not predicted without surface tension.");
      }
    }
    const gov = typeof values.governing_lof === "number" ? values.governing_lof : null;
    return {
      methodId: "fit",
      domainStatus: outOfDomain ? "out_of_domain" : "in_domain",
      lof: gov,
      band: lofToBand(gov),
      values,
      warnings,
      basisNote: "EI AVIFF Jan 2008 Section 2.1 / Table 2.2 FIT",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      methodId: "fit",
      domainStatus: "input_error",
      lof: null,
      band: "UNASSESSED",
      values: {},
      warnings: [message],
      errorMessage: message,
      basisNote: "EI AVIFF Jan 2008 Section 2.1 / Table 2.2 FIT",
    };
  }
}
