import type {
  EmpiricalEditorFamily,
  EmpiricalFieldMap,
  EmpiricalWorkspaceTabId,
} from "@g3d/core-contracts";

export interface DetailedToolLink {
  label: string;
  modal: "pipeStress" | "fluid" | "acousticNet" | "surgeNet" | "teeSub" | "shellPsd" | "cfd" | "sbc" | "standardsDossier";
  focus?: string;
  evidenceLimit: string;
}

export interface WorkspaceMeta {
  id: Exclude<EmpiricalWorkspaceTabId, "benchmarks">;
  code: string;
  label: string;
  shortLabel: string;
  family: EmpiricalEditorFamily;
  standardRef: string;
  edition: string;
  isCoreEmpirical: boolean;
  screeningTier: "EI Screening" | "Code Formula" | "Tier-1 Mechanism Screening";
  requiredKeys: string[];
  detailedTools: DetailedToolLink[];
}

export const INITIAL_MECHANISM_INPUTS: Record<"mechanical" | "multiphase_slug", EmpiricalFieldMap> = {
  mechanical: {
    span_m: 8.0,
    od_m: 0.2731,
    wall_m: 0.00927,
    id_m: 0.25456,
    route_z_m: 0,
    elev_y_m: 0,
    boundary: "cantilever",
    young_pa: 192.4e9,
    density_kg_m3: 7850,
    contents_kg_m3: 18,
    lagging_kg_m: 4,
    pressure_bar: 0,
    load_n: 0,
    allowable_mpa: 138,
  },
  multiphase_slug: {
    span_m: 6.0,
    od_m: 0.2731,
    wall_m: 0.00927,
    id_m: 0.25456,
    route_z_m: 2.5,
    elev_y_m: 0,
    bend_angle_deg: 90,
    liquid_density_kg_m3: 850,
    gas_density_kg_m3: 24,
    v_sl_m_s: 1.8,
    v_sg_m_s: 6.5,
    holdup: 0.45,
    slug_factor: 1.0,
  },
};

export const WORKSPACE_CATALOG: Record<Exclude<EmpiricalWorkspaceTabId, "benchmarks">, WorkspaceMeta> = {
  fit: {
    id: "fit", code: "CA-EI02", label: "FIT / FIV — Mainline Flow-Induced Turbulence", shortLabel: "FIT / FIV",
    family: "route_branch", standardRef: "EI AVIFF Section 2.1 / Table 2.2", edition: "2008 (2nd Ed.)",
    isCoreEmpirical: true, screeningTier: "EI Screening",
    requiredKeys: ["od_m", "wall_m", "span_m", "density_kg_m3"],
    detailedTools: [
      { label: "3D Force Spectrum PSD", modal: "fluid", focus: "forceSpectrum", evidenceLimit: "Reviewed reduced-order PSD; not full 3D LES/FSI." },
      { label: "3D Pressure Field", modal: "fluid", focus: "pressureField", evidenceLimit: "Simplified spatial pressure field projection." },
      { label: "Thin-Shell MITC4 PSD", modal: "shellPsd", focus: "psd", evidenceLimit: "Uniform cylinder/junction MITC4 screening." },
      { label: "3D Nonlinear Pipe Stress", modal: "pipeStress", evidenceLimit: "Beam FEM B31.3; check local wall stresses separately." },
    ],
  },
  aiv_t27: {
    id: "aiv_t27", code: "CA-EI04", label: "AIV (EI T2.7) — Acoustic-Induced Vibration", shortLabel: "AIV T2.7",
    family: "route_branch", standardRef: "EI AVIFF T2.7 / Eisinger-Carucci", edition: "2008",
    isCoreEmpirical: true, screeningTier: "EI Screening",
    requiredKeys: ["up_pa", "down_pa", "mass_kg_s", "temperature_k", "main_od_mm"],
    detailedTools: [
      { label: "3D Tee AIV Tensor-PSD", modal: "teeSub", focus: "aiv3d", evidenceLimit: "Shell tee intersection AIV; assumes welded stub geometry." },
      { label: "Shell PSD & Dirlik", modal: "shellPsd", focus: "psd", evidenceLimit: "Uniform header cylinder; no weld discontinuity detail." },
      { label: "Branched Acoustic Y(w)P=Q", modal: "acousticNet", evidenceLimit: "1D plane-wave acoustic network." },
    ],
  },
  fip_t26: {
    id: "fip_t26", code: "CA-EI03", label: "FIP (EI T2.6) — Dead-Leg Vortex Pulsation", shortLabel: "FIP T2.6",
    family: "route_branch", standardRef: "EI AVIFF T2.6 Strouhal / Quarter-Wave", edition: "2008",
    isCoreEmpirical: true, screeningTier: "EI Screening",
    requiredKeys: ["density_kg_m3", "velocity_m_s", "sound_m_s", "main_id_m", "diameter_m", "length_m"],
    detailedTools: [
      { label: "Branched Acoustic Y(w)P=Q", modal: "acousticNet", focus: "branchedAcoustic", evidenceLimit: "Plane-wave harmonic transfer; check Strouhal lock-in manually." },
      { label: "3D Pressure Field", modal: "fluid", focus: "pressureField", evidenceLimit: "Reduced-order pressure wave projection." },
      { label: "3D Tee Submodel", modal: "teeSub", focus: "aiv3d", evidenceLimit: "Shell submodel requires external boundary validation." },
    ],
  },
  cavitation: {
    id: "cavitation", code: "CA-EI07A", label: "Cavitation & Flashing — EI Sigma Screening", shortLabel: "Cavitation",
    family: "route_branch", standardRef: "EI AVIFF / ISA RP75.23 Sigma", edition: "2008",
    isCoreEmpirical: true, screeningTier: "EI Screening",
    requiredKeys: ["p_up_abs_pa", "p_down_abs_pa", "p_vapor_pa"],
    detailedTools: [
      { label: "Pressure field and recovery", modal: "fluid", focus: "pressureField", evidenceLimit: "Check pressure stations and absolute pressure basis." },
      { label: "OpenFOAM Venturi Cavitation", modal: "cfd", focus: "venturiFvm", evidenceLimit: "Exported OpenFOAM deck only — external solver run required." },
    ],
  },
  transient: {
    id: "transient", code: "CA-EI06", label: "Fluid Transients — Joukowsky & Vapor Check", shortLabel: "Transients",
    family: "route_branch", standardRef: "EI AVIFF Surge / Joukowsky", edition: "2008",
    isCoreEmpirical: true, screeningTier: "EI Screening",
    requiredKeys: ["density_kg_m3", "wave_speed_m_s", "delta_velocity_m_s", "initial_p_abs_pa"],
    detailedTools: [
      { label: "MOC Branched 3D Surge", modal: "surgeNet", evidenceLimit: "1D MOC with DVCM cavity tracking; check relief setpoints." },
    ],
  },
  sbc: {
    id: "sbc", code: "CA-EI08A", label: "SBC — Small Bore Connections (EI Matrix / Beam)", shortLabel: "SBC",
    family: "appendage_section", standardRef: "EI AVIFF T2.x / GS09 SBC", edition: "2008",
    isCoreEmpirical: true, screeningTier: "EI Screening",
    requiredKeys: ["fitting_type", "branch_length_band", "main_lof"],
    detailedTools: [
      { label: "3D SBC Beam + Solid Analyzer", modal: "sbc", focus: "sbc", evidenceLimit: "Generates 3D cantilever FE model with tip mass." },
    ],
  },
  thermowell_ei_t4: {
    id: "thermowell_ei_t4", code: "CA-EI08B", label: "Thermowell EI T4 — Wake Screening", shortLabel: "TW EI T4",
    family: "appendage_section", standardRef: "EI AVIFF Table 4 / Tech Module 4", edition: "2008",
    isCoreEmpirical: true, screeningTier: "EI Screening",
    requiredKeys: ["length_m", "root_od_m", "tip_od_m", "bore_m", "velocity_m_s"],
    detailedTools: [
      { label: "Thermowell Detailed Analyzer", modal: "sbc", focus: "thermowell", evidenceLimit: "Includes nozzle compliance check alongside PTC screening." },
    ],
  },
  thermowell_ptc193: {
    id: "thermowell_ptc193", code: "CA-EI08B", label: "ASME PTC 19.3 TW-2016 — Wake Resonance", shortLabel: "PTC 19.3 TW",
    family: "appendage_section", standardRef: "ASME PTC 19.3 TW-2016", edition: "2016",
    isCoreEmpirical: true, screeningTier: "Code Formula",
    requiredKeys: ["insertion_m", "root_od_mm", "tip_od_mm", "bore_id_mm", "fluid_velocity_ms"],
    detailedTools: [
      { label: "PTC 19.3 Detailed Analyzer", modal: "sbc", focus: "thermowell", evidenceLimit: "Static pressure, steady/dynamic drag & fatigue limit details." },
    ],
  },
  b313_elbow: {
    id: "b313_elbow", code: "B31.3", label: "ASME B31.3 App. D — Elbow Flexibility & SIF", shortLabel: "B31.3 Elbow",
    family: "joint_detail", standardRef: "ASME B31.3 Appendix D", edition: "2022",
    isCoreEmpirical: true, screeningTier: "Code Formula",
    requiredKeys: ["od_mm", "wall_mm", "bend_radius_m"],
    detailedTools: [
      { label: "3D Nonlinear Pipe Stress (B31.3/B31J)", modal: "pipeStress", evidenceLimit: "Full 3D solver + support lift-off/friction/B31.3 compliance." },
      { label: "3D Tee / Bend Shell Submodel", modal: "teeSub", focus: "static", evidenceLimit: "MITC4 shell submodel; inspect signed recovery disclosures." },
    ],
  },
  bs7608_fatigue: {
    id: "bs7608_fatigue", code: "CA-EI09", label: "BS 7608:2014 — Weld Joint S–N Fatigue", shortLabel: "BS 7608",
    family: "joint_detail", standardRef: "BS 7608:2014+A1:2015", edition: "2014",
    isCoreEmpirical: true, screeningTier: "Code Formula",
    requiredKeys: ["weld_class", "stress_amp_mpa", "wall_mm"],
    detailedTools: [
      { label: "BS 7608 Miner's Rule & Spectra", modal: "sbc", focus: "fatigue", evidenceLimit: "Detailed weld class tables, mean+2SD S-N & rainflow damage." },
      { label: "Signed surface traction", modal:"fluid",focus:"surfaceTraction",evidenceLimit:"Verify face, axes and phase before transferring signed tractions." },
      { label: "IIW Weld Hot-Spot (0.4t/1.0t)", modal: "shellPsd", focus: "hotspot", evidenceLimit: "Surface stress extrapolation — verify local FE mesh spacing." },
    ],
  },
  mechanical: {
    id: "mechanical", code: "CA-EI05", label: "MECHANICAL — Euler-Bernoulli Screen & FEA", shortLabel: "Mechanical",
    family: "route_branch", standardRef: "Euler-Bernoulli Screening -> 3D B31.3/Modal", edition: "Tier-1 / FEA",
    isCoreEmpirical: false, screeningTier: "Tier-1 Mechanism Screening",
    requiredKeys: ["span_m", "od_m", "wall_m", "young_pa", "density_kg_m3","contents_kg_m3","lagging_kg_m","boundary","pressure_bar","allowable_mpa","load_n"],
    detailedTools: [
      { label: "3D Nonlinear Pipe Stress / Modal", modal: "pipeStress", evidenceLimit: "Full 3D FEM beam + nonlinear supports; required for code sign-off." },
      { label: "Force Spectrum & Harmonic", modal: "fluid", focus: "forceSpectrum", evidenceLimit: "FRF & harmonic response for FIV/FIP excitations." },
      { label: "Surface Traction Dynamics", modal: "fluid", focus: "surfaceTraction", evidenceLimit: "Time-history traction on cylinder patch." },
      { label: "Review Current 3D Model", modal: "standardsDossier", evidenceLimit: "ASME material derating & compliance dossier." },
    ],
  },
  multiphase_slug: {
    id: "multiphase_slug", code: "CA-EI07B", label: "MULTIPHASE_SLUG — Momentum Slug FIV Screen", shortLabel: "Slug / Plug",
    family: "route_branch", standardRef: "Momentum Slug Force -> VOF/OpenFOAM", edition: "CA-EI07B / CA-H02",
    isCoreEmpirical: false, screeningTier: "Tier-1 Mechanism Screening",
    requiredKeys: ["od_m", "wall_m", "liquid_density_kg_m3", "v_sl_m_s", "v_sg_m_s","gas_density_kg_m3","holdup","bend_angle_deg","slug_factor"],
    detailedTools: [
      { label: "Elbow Plug Momentum (1D/Transient)", modal: "fluid", focus: "plug", evidenceLimit: "Single liquid slug impacting elbow — validate slug length/freq." },
      { label: "OpenFOAM Stratified Slug Case", modal: "cfd", focus: "slugFvm", evidenceLimit: "Exports VOF OpenFOAM deck — requires external CFD run." },
    ],
  },
};

export function getWorkspaceMeta(tabId: Exclude<EmpiricalWorkspaceTabId, "benchmarks">): WorkspaceMeta {
  return WORKSPACE_CATALOG[tabId];
}
