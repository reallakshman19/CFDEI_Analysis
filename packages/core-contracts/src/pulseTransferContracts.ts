import type {Vec3} from "./math3d";
import type {SolidTransientInput} from "./solidTransientContracts";
import type {SurfaceTractionHistory,SurfaceTractionDynamicSettings} from "./surfaceTractionHistoryContracts";

export interface TractionImpulseReceipt {
 method:"SIGNED_CONFORMING_TRACTION_IMPULSE";
 status:"HOLD_MULTIPHASE_SOURCE_AND_FATIGUE";
 historyEvidenceRef:string;
 sourceMeshId:string; targetMeshId:string; momentOriginM:Vec3;
 samples:{timeS:number;sourceForceN:Vec3;sourceMomentNm:Vec3;targetForceN:Vec3;targetMomentNm:Vec3}[];
 sourceImpulseNs:Vec3;sourceMomentImpulseNms:Vec3;
 targetImpulseNs:Vec3;targetMomentImpulseNms:Vec3;
 maxForceResidualRelative:number;maxMomentResidualRelative:number;maxVirtualWorkResidualRelative:number;
}
export interface PulseTransferControl {
 method:"SYNTHETIC_TRIANGULAR_PRESSURE_PULSE";
 history:SurfaceTractionHistory;shellSettings:SurfaceTractionDynamicSettings;solidInput:SolidTransientInput;
 orientation:1|-1;originX:number;dtS:number;
}
export interface PulseBeamReceipt {
 method:"LINEAR_EULER_BERNOULLI_BEAM_FE_NEWMARK";
 status:"HOLD_3D_SOURCE_AND_FATIGUE";
 points:{timeS:number;tipYDisplacementM:number;relativeResidual:number}[];
 staticTipAtPeakM:number;peakForceN:number;peakRootMomentNm:number;
}
