import type {SurfaceTractionSource,SurfaceTractionShellSettings} from "./surfaceTractionContracts";
import type {Vec3} from "./math3d";
/** Immutable shared oriented topology; complete simultaneous face vectors at each source time. */
export interface SurfaceTractionHistory {
 base:SurfaceTractionSource; historyEvidenceRef:string;
 frames:{sourceId:string;timeS:number;faceForcesN:Vec3[];referenceForceN:Vec3;referenceMomentNm:Vec3}[];
}
export interface SurfaceTractionDynamicSettings {
 shell:SurfaceTractionShellSettings; reviewConfirmed:boolean;
 rayleighAlphaPerS:number;rayleighBetaS:number;dampingEvidenceRef:string;
 substeps:1|2|4|8;gaugeNodeIds:string[];
 initialState:"STATIC_EQUILIBRIUM_FIRST_SAMPLE";
}
export interface SurfaceTractionDynamicResult {
 method:"DIRECT_MITC4_NEWMARK_RAYLEIGH";status:"HOLD_DYNAMIC_WELD_FATIGUE_QUALIFICATION";
 history:SurfaceTractionHistory;settings:SurfaceTractionDynamicSettings;
 sourceDtS:number;sourceConservation:{timeS:number;forceResidualRelative:number;momentResidualRelative:number;virtualWorkResidualRelative:number}[];
 points:{time_from_first_s:number;max_displacement_m:number;gauge_u_m:Vec3[];gauge_top_pa:Vec3[];gauge_bottom_pa:Vec3[];relative_equation_residual:number}[];
 limitations:string[];
}
