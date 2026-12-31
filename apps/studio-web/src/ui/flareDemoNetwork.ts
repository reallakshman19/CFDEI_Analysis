import type { PipingNetworkSpec } from "@g3d/core-contracts";

// Keep the initial demo independent of the optional catalogue.
export function buildFlareDemoNetwork(): PipingNetworkSpec {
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
