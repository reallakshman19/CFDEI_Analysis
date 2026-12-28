import {
  CFDEI_26_FIXTURES,
  EmpiricalEngine,
  evaluateB313ElbowEmpirical,
  evaluateBs7608Empirical,
  evaluatePtc193TwEmpirical,
  supportEquivalentMm,
  supportSpanClass,
} from "@g3d/ei-empirical";
import { DynamicsCheckEngine, FluidDynamicsEngine } from "@g3d/solver-fea";
import { describe, expect, it } from "vitest";
import { EMPIRICAL_METHODS, INITIAL_EMPIRICAL_INPUTS } from "../src/ui/empirical/empiricalFieldDefs";
import { buildEmpirical3dPreview } from "../src/ui/empirical/empiricalToPipingPreview";
import { buildDefaultStandaloneEmpiricalState, evaluateAllEmpiricalMethods } from "../src/ui/empirical/useEmpiricalPersistence";

describe("Unified Empirical Workbench (@g3d/ei-empirical + All-Method Canvases + Benchmarks)", () => {
  const engine = new EmpiricalEngine();

  it("passes all 26 frozen CFDEI benchmarks and all 9 EI Appendix D controls", () => {
    expect(CFDEI_26_FIXTURES).toHaveLength(26);
    const report = engine.runReferenceBatch();
    expect(report.failedCases).toBe(0);
    expect(report.passedCases).toBe(report.totalCases);
    expect(report.totalCases).toBe(35);
    for (const row of report.rows) {
      expect(row.passed, `${row.id} (${row.errorMessage ?? "mismatch"})`).toBe(true);
    }
  });

  it("matches EI T2.2 support-span boundary inequalities precisely", () => {
    expect(supportSpanClass(323.9, 7.23906620134)).toBe("stiff");
    expect(supportSpanClass(323.9, 7.23906620234)).toBe("medium_stiff");
    expect(supportSpanClass(323.9, 10.29548715794)).toBe("medium_stiff");
    expect(supportSpanClass(323.9, 10.29548715894)).toBe("medium");
    expect(supportSpanClass(323.9, 13.63131149872)).toBe("medium");
    expect(supportSpanClass(323.9, 13.63131149972)).toBe("flexible");
    expect(supportSpanClass(100, 3.93184)).toBe("stiff");
    expect(supportSpanClass(100, 3.93384)).toBe("medium_stiff");
    expect(supportSpanClass(100, 5.76644)).toBe("medium_stiff");
    expect(supportSpanClass(100, 5.76844)).toBe("medium");
    expect(supportSpanClass(100, 7.62662)).toBe("medium");
    expect(supportSpanClass(100, 7.62862)).toBe("flexible");
  });

  it("preserves FIT SI <-> US conversion round-trips and enforces domain/ID guards", () => {
    const si = { units: "SI", phase: "gas", od_m: 0.3239, wall_m: 0.00953, span_m: 8.0, density_kg_m3: 12, viscosity_pa_s: 1.8e-5, velocity_m_s: 20 };
    const us = engine.convertFitUnits(si, "US");
    const round = engine.convertFitUnits(us, "SI");
    expect(Number(round.od_m)).toBeCloseTo(0.3239, 9);
    const siRes = engine.evaluate("fit", si);
    const usRes = engine.evaluate("fit", us);
    expect(usRes.values.standard_lof).toBeCloseTo(Number(siRes.values.standard_lof), 9);

    expect(engine.evaluate("fit", { ...si, id_m: 0.1 }).domainStatus).toBe("input_error");
    expect(engine.evaluate("fit", { units: "SI", phase: "liquid", od_m: 0.25, wall_m: 0.01, span_m: 12, density_kg_m3: 1000, velocity_m_s: 1 }).domainStatus).toBe("out_of_domain");
  });

  it("enforces T2.7 support chord rules, 155 dB cutoff, cavitation regimes, and transient series", () => {
    expect(supportEquivalentMm(200, 60, 508)).toBeCloseTo(Math.min(200, 508 * Math.sin((60 * Math.PI) / 360)), 6);
    expect(() => supportEquivalentMm(200, 185, 508)).toThrow(/180/);

    const belowCutoff = engine.evaluate("aiv_t27", {
      pressure_basis: "absolute", up_pa: 3e5, down_pa: 1e5, point_pwl_db: 150,
      main_od_mm: 609.6, main_wall_mm: 6.8, branch_od_mm: 60.3, weldolet: true, duplex: true,
    });
    expect(belowCutoff.lof).toBe(0.29);
    expect(Number(belowCutoff.values.t27_lof_at_cutoff)).toBeGreaterThan(0.5);

    const uncertain = engine.evaluate("cavitation", { p_up_abs_pa: 3e5, p_down_abs_pa: 101500, p_vapor_pa: 1e5, pressure_uncertainty_pa: 2500 });
    expect(uncertain.values.physical_regime).toBe("SATURATION_BOUNDARY_UNCERTAIN");

    const tr = engine.evaluate("transient", {
      event: "reservoir_ramp", phase: "liquid", density_kg_m3: 1000, wave_speed_m_s: 1000, delta_velocity_m_s: -2.2,
      reach_m: 100, ramp_s: 0.05, duration_s: 0.8, pressure_basis: "absolute", initial_p_abs_pa: 1e6,
      p_vapor_pa: 20000, pressure_uncertainty_pa: 5000, temperature_k: 300, phase_property_basis: "Water ref",
    });
    expect(tr.domainStatus).toBe("out_of_domain");
    expect(tr.series?.[0]?.x.length).toBeGreaterThan(5);
  });

  it("produces valid 3D component piping previews across every empirical method", () => {
    const state = buildDefaultStandaloneEmpiricalState();
    const results = evaluateAllEmpiricalMethods(engine, state.inputsByMethod);
    for (const m of EMPIRICAL_METHODS) {
      expect(results[m.id]?.domainStatus).not.toBe("input_error");
      const preview = buildEmpirical3dPreview(m.id, INITIAL_EMPIRICAL_INPUTS[m.id], results[m.id]);
      expect(preview.network.nodes.length).toBeGreaterThanOrEqual(2);
      expect(preview.network.segments.length).toBeGreaterThanOrEqual(1);
    }
  });

  it("stays aligned with PTC 19.3 TW, BS 7608, and B31.3 solver engines", () => {
    const dyn = new DynamicsCheckEngine();
    const fld = new FluidDynamicsEngine();
    const twEmp = evaluatePtc193TwEmpirical({
      insertion_m: 0.22, root_od_mm: 26, tip_od_mm: 18, bore_id_mm: 6.6, young_pa: 193e9,
      metal_density_kg_m3: 8000, fluid_velocity_ms: 16, fluid_density_kg_m3: 32, fluid_viscosity_pa_s: 1.5e-5, damping_ratio: 0.0005,
    });
    const twDyn = dyn.evaluateThermowell({
      insertionLengthM: 0.22, rootOdMm: 26, tipOdMm: 18, boreIdMm: 6.6, youngsModulusPa: 193e9,
      metalDensityKgM3: 8000, fluidVelocityMs: 16, fluidDensityKgM3: 32, fluidViscosityPaS: 1.5e-5, dampingRatio: 0.0005,
    });
    expect(Number(twEmp.values.fn_fluid_hz)).toBeCloseTo(twDyn.naturalFreqInFluidHz, 1);

    const bsEmp = evaluateBs7608Empirical({ weld_class: "F2", stress_amp_mpa: 25, scf: 1.4, frequency_hz: 40, wall_mm: 16, design_life_years: 20 });
    const bsDyn = dyn.evaluateWeldFatigue({ weldClass: "F2", cyclicStressAmplitudePa: 25e6, scf: 1.4, frequencyHz: 40, wallThicknessMm: 16, designLifeYears: 20 });
    expect(Number(bsEmp.values.effective_range_mpa)).toBeCloseTo(bsDyn.effectiveStressRangeMpa, 3);

    const elEmp = evaluateB313ElbowEmpirical({ od_mm: 219.1, wall_mm: 8.18, bend_radius_m: 0.305, pressure_bar: 20, moment_nm: 4000 });
    const elFld = fld.evaluatePipeSpanModal({
      spanLengthM: 6, outerDiameterMm: 219.1, wallThicknessMm: 8.18, bendRadiusM: 0.305,
      youngsModulusPa: 200e9, poissonsRatio: 0.3, metalDensityKgM3: 7850, fluidDensityKgM3: 1000, boundaryType: "pinned_pinned",
    });
    expect(Number(elEmp.values.characteristic_h)).toBeCloseTo(elFld.b313CharacteristicH!, 3);
  });
});
