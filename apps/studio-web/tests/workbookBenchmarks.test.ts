import { buildInternalCfdSpecFromPiping, computeSignalPsd } from "@g3d/core-contracts";
import {
  computeAivAllowablePwlDb,
  computeFitFvParameter,
  evaluateDeadLegResonance,
  evaluateSegmentFit,
} from "@g3d/ei-aviff";
import { EmpiricalEngine, fitFvFactor } from "@g3d/ei-empirical";
import { OpenFoamCaseExporter } from "@g3d/exporter-cfd";
import { parseOpenFoamResidualsLog, parseProbePressureText } from "@g3d/solver-cfd-lbm";
import { describe, expect, it } from "vitest";
import { buildEiDemoNetwork } from "../src/ui/eiDemoNetworks";

const WB_FV_TABLE = [
  { nps: "2\"", d: 60.3, wb: [13858, 6423, 3961, 1028], tolExp: true },
  { nps: "3\"", d: 88.9, wb: [16615, 7785, 4391, 1156], tolExp: true },
  { nps: "4\"", d: 114.3, wb: [18849, 8881, 4800, 1277], tolExp: true },
  { nps: "6\"", d: 168.3, wb: [23320, 11037, 5761, 1557], tolExp: true },
  { nps: "8\"", d: 219.1, wb: [27454, 12958, 6781, 1840], tolExp: true },
  { nps: "10\"", d: 273.1, wb: [31968, 14953, 8389, 1985], tolExp: false },
  { nps: "12\"", d: 323.9, wb: [36449, 16814, 9282, 2161], tolExp: false },
  { nps: "16\"", d: 406.4, wb: [44462, 19839, 10723, 2439], tolExp: false },
  { nps: "20\"", d: 508.0, wb: [56067, 23611, 12501, 2774], tolExp: false },
  { nps: "24\"", d: 609.6, wb: [70234, 27460, 14299, 3105], tolExp: false },
  { nps: "30\"", d: 762.0, wb: [97837, 33406, 17044, 3600], tolExp: false },
  { nps: "36\"", d: 914.4, wb: [122839, 37204, 19733, 4002], tolExp: false },
  { nps: "42\"", d: 1066.8, wb: [147837, 42301, 22275, 4457], tolExp: false },
  { nps: "48\"", d: 1219.2, wb: [173844, 47411, 24728, 4916], tolExp: false },
] as const;

describe("EI AVIFF Benchmark Workbook Verification (Sheets 02-06)", () => {
  const emp = new EmpiricalEngine();

  it("matches Workbook Sheets 04 & 06 Fv curves across NPS 2\"-48\" including Shell GS 09 54405 (>762 mm)", () => {
    const classes = ["stiff", "medium_stiff", "medium", "flexible"] as const;
    for (const row of WB_FV_TABLE) {
      const wallMm = row.d / 40.0;
      for (let i = 0; i < 4; i++) {
        const cls = classes[i];
        const expected = row.wb[i];
        const fvEmp = fitFvFactor(row.d, 40, cls);
        const fvAviff = computeFitFvParameter(row.d, wallMm, cls);
        expect(fvAviff).toBeCloseTo(fvEmp, 6);
        // 60-219.1 mm medium/flexible retain <=1.2% rounded EI coefficients needed by CFDEI_26_FIXTURES
        const relTol = row.tolExp && i >= 2 ? 0.012 : 0.0005;
        expect(Math.abs(fvEmp - expected) / expected, `${row.nps} ${cls}`).toBeLessThan(relTol);
      }
    }

    const fit48 = emp.evaluate("fit", {
      units: "SI",
      phase: "liquid",
      od_m: 1.2192,
      wall_m: 1.2192 / 40,
      support: "stiff",
      density_kg_m3: 800,
      velocity_m_s: 4.33,
    });
    expect(fit48.domainStatus).toBe("in_domain");
    expect(fit48.values.fv_regime).toBe("GS 09 54405 (>762 mm)");
    expect(Number(fit48.values.fv_pa)).toBeCloseTo(173844, -1);

    const segGas = evaluateSegmentFit(
      {
        id: "seg_16", label: "16\"", startNodeId: "a", endNodeId: "b", npsLabel: "16\"", schedule: "40",
        outerDiameterMm: 406.4, wallThicknessMm: 406.4 / 40, fluidPhase: "gas", fluidDensityKgM3: 18,
        fluidVelocityMs: 25, speedOfSoundMs: 420, fluidViscosityPaS: 1e-5, operatingPressurePa: 20e5, supportClass: "stiff",
      },
      [0, 0, 0],
      [6, 0, 0]
    );
    expect(segGas.fvParameter).toBeCloseTo(44461.6, 0);
    // FVF_gas = sqrt(1e-5 / 1e-3) = 0.1
    expect(segGas.fitLof).toBeCloseTo((18 * 25 * 25 * 0.1) / segGas.fvParameter, 3);
  });

  it("matches Workbook Sheet 05 Type 1 SBC lookup matrices & GS 09 partial-support override", () => {
    const res = emp.evaluate("sbc", {
      sbc_mode: "ei_matrix",
      fitting_type: "Weldolet",
      branch_length_band: "400 to < 600 mm",
      valve_count: "1",
      parent_schedule_sbc: "40",
      sbc_nominal_dia: "1.0 in (DN 25)",
      location_on_parent: "Bend",
      main_lof: 0.65,
    });
    expect(res.values.lof_geom).toBeCloseTo(0.7, 6);
    expect(res.values.lof_loc).toBeCloseTo(0.8, 6);
    expect(res.values.modifier).toBeCloseTo(0.7, 6);
    expect(res.lof).toBeCloseTo(0.7, 6);
    expect(res.values.action_tier).toBe("HIGH (Mandatory Brace)");

    const partialGs09 = emp.evaluate("sbc", {
      sbc_mode: "ei_matrix",
      fitting_type: "Short Contoured Body",
      branch_length_band: "< 200 mm",
      valve_count: "0",
      parent_schedule_sbc: "160",
      sbc_nominal_dia: "2.0 in (DN 50)",
      location_on_parent: "Partial Support",
      gs09_partial_support: true,
      main_lof: 0.5,
    });
    // Mean(0.4,0.1,0.2,0.3,0.5)=0.30, Mean(0.4,0.3)=0.35 -> LOF = 0.30
    expect(partialGs09.values.lof_loc).toBeCloseTo(0.35, 6);
    expect(partialGs09.lof).toBeCloseTo(0.3, 6);
  });

  it("matches Workbook Sheet 06 Multiphase Slugging (Belfroid), AIV (Eisinger + Ring Freq), and FIP (0.4d Becht)", () => {
    const mp = emp.evaluate("fit", {
      units: "SI", phase: "multiphase", od_m: 0.1683, wall_m: 0.00815, support: "stiff",
      density_kg_m3: 850, liquid_density_kg_m3: 850, velocity_m_s: 6.5,
      surface_tension_n_m: 0.03, pressure_barg: 25, belfroid_c: 25,
    });
    expect(Number(mp.values.weber_number)).toBeCloseTo(181956.67, 0);
    expect(Number(mp.values.belfroid_f_rms_n)).toBeCloseTo(128.25, 1);
    expect(mp.values.vof_validity).toBe("VALID (<=40 barg)");

    const mpHighP = emp.evaluate("fit", {
      units: "SI", phase: "multiphase", od_m: 0.1683, wall_m: 0.00815, support: "stiff",
      density_kg_m3: 850, velocity_m_s: 6.5, surface_tension_n_m: 0.03, pressure_barg: 65,
    });
    expect(mpHighP.values.vof_validity).toBe("CAUTION (>40 barg)");

    const aiv = emp.evaluate("aiv_t27", {
      pressure_basis: "absolute", up_pa: 60e5, down_pa: 5e5, mass_kg_s: 25,
      temperature_k: 320, molar_mass_kg_kmol: 20, sonic_factor: "nonsonic",
      main_od_mm: 406.4, main_wall_mm: 9.53, branch_od_mm: 168.3,
    });
    expect(Number(aiv.values.source_pwl_db)).toBeCloseTo(167.14785, 2);
    expect(Number(aiv.values.source_pwl_db).toFixed(1)).toBe("167.1");
    expect(Number(aiv.values.eisinger_pwl_allow_db)).toBeCloseTo(168.27, 2);
    expect(Math.round(Number(aiv.values.ring_freq_hz))).toBe(4048);
    expect(aiv.values.eisinger_verdict).toBe("CHECK BRANCH/FEA");
    expect(computeAivAllowablePwlDb(406.4, 9.53, "unreinforced_stub", 168.3)).toBeCloseTo(168.27, 2);

    const fip = emp.evaluate("fip_t26", {
      density_kg_m3: 1.18, velocity_m_s: 50, viscosity_pa_s: 1.85e-5, sound_m_s: 347,
      main_id_m: 0.1541, diameter_m: 0.0779, length_m: 0.3048, end_correction_factor: 0.4,
    });
    expect(Number(fip.values.effective_length_m) * 1000).toBeCloseTo(335.96, 1);
    expect(Number(fip.values.quarter_wave_hz)).toBeCloseTo(258.2, 1);
    expect(Number(fip.values.quarter_wave_st)).toBeCloseTo(0.402, 3);
    expect(fip.values.lockin_verdict).toBe("HIGH LOCK-IN (0.30-0.60)");

    const dl = evaluateDeadLegResonance({ lengthM: 0.3048, branchIdMm: 77.9, chamferedEntrance: false }, 50, 347);
    expect(dl.quarterWaveHz).toBeCloseTo(258.2, 1);
    expect(dl.strouhal).toBeCloseTo(0.402, 2);
    expect(dl.lof).toBeGreaterThanOrEqual(0.8);
  });

  it("emits Sheet 02 OpenFOAM benchmark dictionaries for LES, DDES, rhoPimpleFoam, and interFoam VOF", () => {
    const exporter = new OpenFoamCaseExporter();

    const lesBundle = exporter.generateOpenFoamCase({
      caseName: "FIT_BM_1A_Mitre_LES", solver: "pimpleFoam", turbulence: "dynamicKEqn",
      inletVelocityMs: [50, 0, 0], kinematicViscosityM2s: 1.5e-5, fluidDensityKgM3: 1.2,
    });
    expect(lesBundle.files.find((f) => f.path === "constant/turbulenceProperties")?.content).toContain("LESModel        dynamicKEqn");
    expect(lesBundle.files.find((f) => f.path === "system/fvSchemes")?.content).toContain("Gauss LUST grad(U)");

    const ddesBundle = exporter.generateOpenFoamCase({
      caseName: "FIT_BM_1B_DDES", solver: "pimpleFoam", turbulence: "kOmegaSSTDDES",
      inletVelocityMs: [12, 0, 0], kinematicViscosityM2s: 1e-6, fluidDensityKgM3: 998,
    });
    expect(ddesBundle.files.find((f) => f.path === "constant/turbulenceProperties")?.content).toContain("kOmegaSSTDDES");

    const caaBundle = exporter.generateOpenFoamCase({
      caseName: "FIP_BM_4B_Compressible", solver: "rhoPimpleFoam", turbulence: "SpalartAllmarasDDES",
      inletVelocityMs: [50, 0, 0], kinematicViscosityM2s: 1.5e-5, fluidDensityKgM3: 1.18,
      operatingPressureBarg: 0, gasMolarWeightKgKmol: 28.96, gamma: 1.4,
    });
    expect(caaBundle.files.some((f) => f.path === "constant/thermophysicalProperties")).toBe(true);
    expect(caaBundle.files.find((f) => f.path === "0/p")?.content).toContain("waveTransmissive");
    expect(caaBundle.files.find((f) => f.path === "system/controlDict")?.content).toContain("acousticProbes");
    expect(caaBundle.files.some((f) => f.path === "0/nuTilda")).toBe(true);

    const vofBundle = exporter.generateOpenFoamCase({
      caseName: "MP_BM_2A_VOF_Slug", solver: "interFoam", turbulence: "kOmegaSST",
      inletVelocityMs: [6.5, 0, 0], kinematicViscosityM2s: 1e-6, fluidDensityKgM3: 850,
      surfaceTensionNm: 0.03, operatingPressureBarg: 65,
    });
    expect(vofBundle.files.some((f) => f.path === "0/alpha.water")).toBe(true);
    expect(vofBundle.files.find((f) => f.path === "system/fvSolution")?.content).toContain("MULESCorr       yes");
    expect(vofBundle.files.find((f) => f.path === "system/controlDict")?.content).toContain("maxCo           0.45");
    expect(vofBundle.files.find((f) => f.path === "Allrun")?.content).toContain("CAUTION: Operating P > 40 barg");
  });

  it("generates internal 90-deg pipe bend and dead-leg tee OpenFOAM cases, Piping handoffs, and FFT probe PSD", () => {
    const exporter = new OpenFoamCaseExporter();

    const flareNet = buildEiDemoNetwork("flare_blowdown_aiv");
    const dlNode = flareNet.nodes.find((n) => n.id === "n_dl1")!;
    const teeSeed = buildInternalCfdSpecFromPiping({ network: flareNet, node: dlNode });
    expect(teeSeed.domainMode).toBe("internal_deadleg_tee");
    expect(teeSeed.solver).toBe("rhoPimpleFoam");
    expect(teeSeed.turbulence).toBe("kOmegaSSTDDES");
    expect(teeSeed.analyticalQuarterWaveHz).toBeCloseTo(420 / (4 * (1.85 + 0.4 * 0.154)), 0);

    const teeBundle = exporter.generateOpenFoamCase(teeSeed);
    const stlFile = teeBundle.files.find((f) => f.path === "constant/triSurface/pipeInterior.stl");
    expect(stlFile?.content).toContain("solid inlet");
    expect(stlFile?.content).toContain("solid outlet");
    expect(stlFile?.content).toContain("solid pipeWall");
    const uFile = teeBundle.files.find((f) => f.path === "0/U");
    expect(uFile?.content).toContain("pipeWall");
    expect(uFile?.content).not.toContain("sides");
    expect(teeBundle.files.find((f) => f.path === "system/snappyHexMeshDict")?.content).toContain("regions");

    const pumpNet = buildEiDemoNetwork("pump_discharge_fit_cav");
    const twoPhaseSeg = pumpNet.segments.find((s) => s.id === "ps2")!;
    const bendSeed = buildInternalCfdSpecFromPiping({ network: pumpNet, segment: twoPhaseSeg });
    expect(bendSeed.domainMode).toBe("internal_pipe_bend");
    expect(bendSeed.solver).toBe("interFoam");
    expect(bendSeed.belfroidReferenceFRmsN).toBeGreaterThan(100);
    const bendBundle = exporter.generateOpenFoamCase(bendSeed);
    expect(bendBundle.files.some((f) => f.path === "0/alpha.water")).toBe(true);

    // Verify Becht 258.2 Hz harmonic signal recovery via Hann-windowed FFT + OpenFOAM probe parser
    const dt = 0.00025;
    const rawProbe = Array.from({ length: 160 }, (_, k) => {
      const t = k * dt;
      const p = 101325 + 1450 * Math.sin(2 * Math.PI * 258.2 * t) + 210 * Math.cos(2 * Math.PI * 774.6 * t);
      return `${t.toFixed(6)} ${p.toFixed(2)} ${(p * 0.99).toFixed(2)}`;
    }).join("\n");
    const parsedProbes = parseProbePressureText(`# Time Probe0 Probe1\n${rawProbe}\n`);
    expect(parsedProbes).toHaveLength(160);
    const psd = computeSignalPsd(parsedProbes.map((p) => ({ timeS: p.timeS, value: p.probe0Pa })));
    expect(psd.dominantFreqHz).toBeGreaterThan(245);
    expect(psd.dominantFreqHz).toBeLessThan(270);
    expect(psd.acRmsValue).toBeCloseTo(Math.hypot(1450, 210) / Math.SQRT2, -1);

    const vofRes = parseOpenFoamResidualsLog(`
Time = 0.01
MULES: Solving for alpha.water, Initial residual = 0.142, Final residual = 1e-9
GAMG: Solving for p_rgh, Initial residual = 0.551, Final residual = 1e-7
smoothSolver: Solving for h, Initial residual = 0.091, Final residual = 1e-6
`);
    expect(vofRes[0]?.alphaWater).toBeCloseTo(0.142, 3);
    expect(vofRes[0]?.p).toBeCloseTo(0.551, 3);
    expect(vofRes[0]?.enthalpy).toBeCloseTo(0.091, 3);
  });
});
