import type {SurfaceTractionDynamicSettings,SurfaceTractionDynamicResult} from "./surfaceTractionHistoryContracts";
import type {ReviewableFatigueResult} from "./dynamicsContracts";
export interface TractionSamplingComparison {
 method:"COHERENT_RETAINED_VECTOR_SAMPLING";status:"HOLD_SOURCE_BANDWIDTH";
 finestRateHz:number;finestNyquistHz:number;durationS:number;frameCount:number;
 comparisons:{stride:number;samples:number;sampleRateHz:number;faceVectorRmsDifferencePct:number;forceVectorRmsDifferencePct:number;momentVectorRmsDifferencePct:number}[];
}
export interface DynamicShellModalReceipt {
 method:"MITC4_DRY_MODAL_RAYLEIGH";status:"HOLD_PHYSICAL_DAMPING_AND_MODAL_QUALIFICATION";
 sourceMeshId:string;targetMeshId:string;settings:SurfaceTractionDynamicSettings;
 modes:{frequencyHz:number;residual:number;rayleighDampingRatio:number}[];
 converged:boolean;totalMassKg:number;
}
export interface DynamicGaugeFatigueSettings {
 gaugeNodeIds:[string,string];toePositionM:[number,number,number];pathDirection:[number,number,number];
 surface:"TOP"|"BOTTOM";referenceRangeMpa:number;referenceCycles:number;slope:number;
 curveSourceId:string;weldEvidenceRef:string;reviewConfirmed:boolean;
}
export interface DynamicGaugeFatigueReceipt {
 method:"SIGNED_T1_LINEAR_GAUGE_TOE_RAINFLOW_MINER";status:"HOLD_DYNAMIC_WELD_FATIGUE_QUALIFICATION";
 source:SurfaceTractionDynamicResult;settings:DynamicGaugeFatigueSettings;
 gaugeDistancesM:[number,number];toeHistory:{timeS:number;stressMpa:number}[];
 fatigue:ReviewableFatigueResult;
}
