import type {Vec3} from "./math3d";
export interface SignedWeldGaugeSource {
 sourceId:string;meshId:string;loadCaseId:string;frameId:string;weldLineId:string;evidenceRef:string;
 methodBasis:string;reviewConfirmed:boolean;wallThicknessM:number;toePositionM:Vec3;
 onSurfacePathDirection:Vec3;surfaceNormal:Vec3;surface:"TOP"|"BOTTOM";
 gauges:[{positionM:Vec3;stressPa:[number,number,number,number,number,number]},{positionM:Vec3;stressPa:[number,number,number,number,number,number]}];
}
export interface SignedWeldGaugeResult {
 method:"SIGNED_SURFACE_NORMAL_TO_WELD_LINEAR_EXTRAPOLATION";status:"HOLD_WELD_FATIGUE_QUALIFICATION";
 source:SignedWeldGaugeSource;distancesM:[number,number];distancesOverThickness:[number,number];signedGaugePa:[number,number];signedToePa:number;
}
