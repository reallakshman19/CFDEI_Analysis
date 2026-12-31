import type { PipingNetworkSpec } from "@g3d/core-contracts";

export type EiDemoNetworkId = "flare_blowdown_aiv" | "pump_discharge_fit_cav" | "compressor_recycle";

export const EI_DEMO_NETWORK_META: ReadonlyArray<{ id: EiDemoNetworkId; title: string; subtitle: string }> = [
  { id: "flare_blowdown_aiv", title: "HP Gas Blowdown Header (AIV + Dead Leg + SBC)", subtitle: "20\" Sch 20 gas flare header, choked BDV (80->4 bar), stub-in tee & PSV dead leg" },
  { id: "pump_discharge_fit_cav", title: "Multiphase Pump Discharge (FIT + Cavitation + SBC)", subtitle: "10\" high-velocity liquid/2-phase line, control valve cavitation & unbraced 1\" drain" },
  { id: "compressor_recycle", title: "Compressor Recycle Manifold (AIV + FIT)", subtitle: "16\" Sch 40 recycle header with tee attenuation and reducer" },
];

export function buildEiDemoNetwork(id: EiDemoNetworkId): PipingNetworkSpec {
  if (id === "flare_blowdown_aiv") {
    return {
      id: "ei_demo_flare_aiv",
      name: "HP Gas Blowdown Header",
      description: "20\" Sch 20 flare header fed by a choked 6\" blowdown valve (80 bar -> 4 bar).",
      nodes: [
        {
          id: "n_bdv", label: "BDV-101 (Choked)", positionM: [0, 0.5, 0], kind: "valve",
          weldType: "weldolet",
          acousticSource: { p1Pa: 80e5, p2Pa: 4e5, massFlowKgS: 42, tempK: 315, molecularWeight: 19.5, gamma: 1.28 },
        },
        { id: "n_tee1", label: "TEE-201 (Stub-In)", positionM: [3.2, 0.5, 0], kind: "tee", weldType: "unreinforced_stub", branchOdMm: 168.3 },
        {
          id: "n_sbc1", label: "SBC-202 (2\" Vent)", positionM: [6.5, 0.5, 0], kind: "sbc", weldType: "unreinforced_stub", branchOdMm: 60.3,
          sbc: { branchOdMm: 60.3, branchWallMm: 3.91, overhangLengthM: 0.42, cantileverMassKg: 14, bracedTwoPlanes: false, socketWelded: true },
        },
        {
          id: "n_dl1", label: "PSV-203 Dead Leg", positionM: [10.0, 0.5, 0], kind: "dead_leg", weldType: "weldolet", branchOdMm: 168.3,
          deadLeg: { lengthM: 1.85, branchIdMm: 154, chamferedEntrance: false },
        },
        { id: "n_elb1", label: "ELB-204", positionM: [13.5, 0.5, 0], kind: "elbow" },
        { id: "n_end", label: "KO Drum Nozzle", positionM: [13.5, 0.5, -5.0], kind: "anchor" },
        { id: "n_br1", label: "Branch 6\" Tie-In", positionM: [3.2, 0.5, 3.8], kind: "anchor" },
      ],
      segments: [
        { id: "s1", label: "6\" BDV Tailpipe", startNodeId: "n_bdv", endNodeId: "n_tee1", npsLabel: "6\"", schedule: "40", outerDiameterMm: 168.3, wallThicknessMm: 7.11, fluidPhase: "gas", fluidDensityKgM3: 14, fluidVelocityMs: 65, speedOfSoundMs: 420, fluidViscosityPaS: 1.5e-5, operatingPressurePa: 4e5, supportClass: "medium" },
        { id: "s2", label: "20\" Header Seg-1", startNodeId: "n_tee1", endNodeId: "n_sbc1", npsLabel: "20\"", schedule: "20", outerDiameterMm: 508.0, wallThicknessMm: 9.53, fluidPhase: "gas", fluidDensityKgM3: 14, fluidVelocityMs: 38, speedOfSoundMs: 420, fluidViscosityPaS: 1.5e-5, operatingPressurePa: 4e5, supportClass: "medium" },
        { id: "s3", label: "20\" Header Seg-2", startNodeId: "n_sbc1", endNodeId: "n_dl1", npsLabel: "20\"", schedule: "20", outerDiameterMm: 508.0, wallThicknessMm: 9.53, fluidPhase: "gas", fluidDensityKgM3: 14, fluidVelocityMs: 36, speedOfSoundMs: 420, fluidViscosityPaS: 1.5e-5, operatingPressurePa: 4e5, supportClass: "medium" },
        { id: "s4", label: "20\" Header Seg-3", startNodeId: "n_dl1", endNodeId: "n_elb1", npsLabel: "20\"", schedule: "20", outerDiameterMm: 508.0, wallThicknessMm: 9.53, fluidPhase: "gas", fluidDensityKgM3: 14, fluidVelocityMs: 35, speedOfSoundMs: 420, fluidViscosityPaS: 1.5e-5, operatingPressurePa: 4e5, supportClass: "stiff" },
        { id: "s5", label: "20\" Run to KO Drum", startNodeId: "n_elb1", endNodeId: "n_end", npsLabel: "20\"", schedule: "20", outerDiameterMm: 508.0, wallThicknessMm: 9.53, fluidPhase: "gas", fluidDensityKgM3: 14, fluidVelocityMs: 35, speedOfSoundMs: 420, fluidViscosityPaS: 1.5e-5, operatingPressurePa: 4e5, supportClass: "stiff" },
        { id: "s6", label: "6\" Lateral Branch", startNodeId: "n_tee1", endNodeId: "n_br1", npsLabel: "6\"", schedule: "40", outerDiameterMm: 168.3, wallThicknessMm: 7.11, fluidPhase: "gas", fluidDensityKgM3: 14, fluidVelocityMs: 22, speedOfSoundMs: 420, fluidViscosityPaS: 1.5e-5, operatingPressurePa: 4e5, supportClass: "medium_stiff" },
      ],
    };
  }

  if (id === "pump_discharge_fit_cav") {
    return {
      id: "ei_demo_pump_fit_cav",
      name: "Multiphase Pump Discharge",
      description: "10\" high-velocity liquid & two-phase discharge with control valve cavitation and unbraced 1\" drain.",
      nodes: [
        { id: "p_anc", label: "Pump P-301 Nozzle", positionM: [0, 0.4, 0], kind: "anchor" },
        {
          id: "p_cv", label: "LCV-301 (Cavitating)", positionM: [2.8, 0.4, 0], kind: "valve",
          acousticSource: { p1Pa: 22e5, p2Pa: 3.5e5, massFlowKgS: 145, tempK: 345, molecularWeight: 18, flFactor: 0.72, vaporPressurePa: 3.4e4 },
        },
        {
          id: "p_sbc", label: "SBC-302 (1\" Drain)", positionM: [5.6, 0.4, 0], kind: "sbc",
          sbc: { branchOdMm: 33.4, branchWallMm: 3.38, overhangLengthM: 0.36, cantileverMassKg: 9.5, bracedTwoPlanes: false, socketWelded: true },
        },
        { id: "p_elb1", label: "ELB-303 (Flexible)", positionM: [8.8, 0.4, 0], kind: "elbow" },
        { id: "p_elb2", label: "ELB-304 (Riser)", positionM: [8.8, 3.2, 0], kind: "elbow" },
        { id: "p_end", label: "Separator Inlet", positionM: [12.0, 3.2, 0], kind: "anchor" },
      ],
      segments: [
        { id: "ps1", label: "10\" Upstream Liquid", startNodeId: "p_anc", endNodeId: "p_cv", npsLabel: "10\"", schedule: "40", outerDiameterMm: 273.1, wallThicknessMm: 9.27, fluidPhase: "liquid", fluidDensityKgM3: 980, fluidVelocityMs: 6.2, speedOfSoundMs: 1350, fluidViscosityPaS: 1e-3, operatingPressurePa: 22e5, supportClass: "stiff" },
        { id: "ps2", label: "10\" Downstream (Flashing/2P)", startNodeId: "p_cv", endNodeId: "p_sbc", npsLabel: "10\"", schedule: "40", outerDiameterMm: 273.1, wallThicknessMm: 9.27, fluidPhase: "two_phase", fluidDensityKgM3: 480, fluidVelocityMs: 16.5, speedOfSoundMs: 280, operatingPressurePa: 3.5e5, supportClass: "flexible" },
        { id: "ps3", label: "10\" Run to Riser", startNodeId: "p_sbc", endNodeId: "p_elb1", npsLabel: "10\"", schedule: "40", outerDiameterMm: 273.1, wallThicknessMm: 9.27, fluidPhase: "two_phase", fluidDensityKgM3: 480, fluidVelocityMs: 16.5, speedOfSoundMs: 280, operatingPressurePa: 3.5e5, supportClass: "flexible" },
        { id: "ps4", label: "10\" Vertical Riser", startNodeId: "p_elb1", endNodeId: "p_elb2", npsLabel: "10\"", schedule: "40", outerDiameterMm: 273.1, wallThicknessMm: 9.27, fluidPhase: "two_phase", fluidDensityKgM3: 480, fluidVelocityMs: 15.0, speedOfSoundMs: 280, operatingPressurePa: 3.5e5, supportClass: "medium" },
        { id: "ps5", label: "10\" Overhead Run", startNodeId: "p_elb2", endNodeId: "p_end", npsLabel: "10\"", schedule: "40", outerDiameterMm: 273.1, wallThicknessMm: 9.27, fluidPhase: "two_phase", fluidDensityKgM3: 480, fluidVelocityMs: 14.0, speedOfSoundMs: 280, operatingPressurePa: 3.5e5, supportClass: "medium_stiff" },
      ],
    };
  }

  return {
    id: "ei_demo_comp_recycle",
    name: "Compressor Anti-Surge Recycle",
    description: "16\" Sch 40 recycle header with anti-surge valve, tee split attenuation, and reducer.",
    nodes: [
      {
        id: "c_asv", label: "ASV-401 (Anti-Surge)", positionM: [0, 1.0, 0], kind: "valve", weldType: "forged_tee",
        acousticSource: { p1Pa: 65e5, p2Pa: 18e5, massFlowKgS: 55, tempK: 375, molecularWeight: 21.0, gamma: 1.29 },
      },
      { id: "c_red", label: "RED 12\"x16\"", positionM: [2.5, 1.0, 0], kind: "reducer", weldType: "forged_tee" },
      { id: "c_tee", label: "TEE-402 Split", positionM: [6.0, 1.0, 0], kind: "tee", weldType: "weldolet", branchOdMm: 273.1 },
      { id: "c_end1", label: "Cooler A Inlet", positionM: [10.0, 1.0, 0], kind: "anchor" },
      { id: "c_end2", label: "Cooler B Inlet", positionM: [6.0, 1.0, 4.2], kind: "anchor" },
    ],
    segments: [
      { id: "cs1", label: "12\" ASV Outlet", startNodeId: "c_asv", endNodeId: "c_red", npsLabel: "12\"", schedule: "40", outerDiameterMm: 323.9, wallThicknessMm: 10.31, fluidPhase: "gas", fluidDensityKgM3: 32, fluidVelocityMs: 34, speedOfSoundMs: 445, fluidViscosityPaS: 1.5e-5, operatingPressurePa: 18e5, supportClass: "medium_stiff" },
      { id: "cs2", label: "16\" Recycle Header", startNodeId: "c_red", endNodeId: "c_tee", npsLabel: "16\"", schedule: "40", outerDiameterMm: 406.4, wallThicknessMm: 12.70, fluidPhase: "gas", fluidDensityKgM3: 32, fluidVelocityMs: 24, speedOfSoundMs: 445, fluidViscosityPaS: 1.5e-5, operatingPressurePa: 18e5, supportClass: "medium_stiff" },
      { id: "cs3", label: "16\" Branch A", startNodeId: "c_tee", endNodeId: "c_end1", npsLabel: "16\"", schedule: "40", outerDiameterMm: 406.4, wallThicknessMm: 12.70, fluidPhase: "gas", fluidDensityKgM3: 32, fluidVelocityMs: 14, speedOfSoundMs: 445, fluidViscosityPaS: 1.5e-5, operatingPressurePa: 18e5, supportClass: "stiff" },
      { id: "cs4", label: "10\" Branch B", startNodeId: "c_tee", endNodeId: "c_end2", npsLabel: "10\"", schedule: "40", outerDiameterMm: 273.1, wallThicknessMm: 9.27, fluidPhase: "gas", fluidDensityKgM3: 32, fluidVelocityMs: 16, speedOfSoundMs: 445, fluidViscosityPaS: 1.5e-5, operatingPressurePa: 18e5, supportClass: "stiff" },
    ],
  };
}
