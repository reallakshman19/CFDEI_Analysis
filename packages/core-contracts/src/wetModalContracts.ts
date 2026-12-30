/** Fully filled straight circular cantilever, equivalent distributed co-moving mass,
 * NOT a coupled fluid/structure eigenproblem or general bend hydrodynamic solution. */
export interface WetStraightPipeSettings {
 lengthM:number;innerDiameterM:number;thicknessM:number;youngsModulusPa:number;poissonsRatio:number;
 steelDensityKgM3:number;fluidDensityKgM3:number;axialElements:number;circumferentialElements:number;
 reviewConfirmed:boolean;massEvidenceRef:string;candidateFormulation?:boolean;modalFamilies?:1|2;
}
export interface WetModalFamilyControl {
 family:1|2;status:"WITHIN_CENTERLINE_PAIR_CONTROL"|"HOLD_CENTERLINE_PAIR";
 principalCosSquared:[number,number]|null;centroidTransverseTranslationFraction:number|null;fixedRelativeTranslation:number|null;
 frequencyErrorPct:number;maxResidual:number;
}
export interface WetStraightPipeReceipt {
 method:"MITC4_EQUIVALENT_DISTRIBUTED_FLUID_MASS"|"MITC4_OBJECTIVE_DRILLING_EQUIVALENT_FLUID_MASS";status:"HOLD_GENERAL_FSI_AND_PHYSICAL_DAMPING";
 settings:WetStraightPipeSettings;steelMassKg:number;fluidMassKg:number;equivalentDensityKgM3:number;
 dryShellMassKg:number;wetShellMassKg:number;handDryHz:number;handWetHz:number;
 dryModesHz:number[];wetModesHz:number[];dryConverged:boolean;wetConverged:boolean;
 maxResidual:number;firstWetVsHandPct:number;firstDryVsHandPct:number;
 beam:{method:"TIMOSHENKO_3D_BEAM_FEA"|"TIMOSHENKO_COMPLIANCE_LOW_MODE_CANDIDATE";elements:number;dryModesHz:number[];wetModesHz:number[];dryMassKg:number;wetMassKg:number;dryErrorPct:number;wetErrorPct:number;status:"WITHIN_ANALYTIC_CONTROL"|"HOLD_BEAM_DIFFERENCE";familyErrorsPct?:{dry:number[];wet:number[]}};
 shellStatus:"WITHIN_ANALYTIC_CONTROL"|"HOLD_SHELL_DIFFERENCE";
 objectiveEigenspace?:{method:"ANALYTIC_TRANSLATION_CENTERLINE_SUBSPACE";dry:WetModalFamilyControl[];wet:WetModalFamilyControl[];beamShapes:"NOT_EXPOSED";globalModeCount:"HOLD_NOT_CERTIFIED"};
 limitations:string[];
}
