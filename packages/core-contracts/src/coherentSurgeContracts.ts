import type {Vec3} from "./math3d";
import type {SurgeNetworkSpec,SurgeNetworkResult} from "./surgeNetworkContracts";
export interface SurgePressureHistoryReceipt {sourceKey:string;runtime:"TypeScript"|"Rust WASM";result:SurgeNetworkResult;}
export interface SurgeClosedCapReview {nodeId:string;memberId:string;evidenceRef:string;physicalClosedCap:true;}
export interface SurgeCapHistory {disposition:"PRESSURE_ONLY_TRANSIENT_CAP_CANDIDATE";sourceKey:string;runtime:"TypeScript"|"Rust WASM";structuralNetworkId:string;nodeId:string;memberId:string;nodeIndex:number;evidenceRef:string;axis:Vec3;dtS:number;initialGaugePa:number;areaM2:number;history:{timeS:number;capGaugePa:number;deltaPressurePa:number;forceN:Vec3}[];limitations:string[];}
export interface SurgeAxialTransientSettings {meshElements:number;substepsPerHydraulicStep:number;massModel:"AXIAL_METAL_ONLY_NO_FSI";}
export interface SurgeAxialTransientResult {method:"LINEAR_AXIAL_BAR_FE_NEWMARK_CANDIDATE";disposition:"BOUNDED_AXIAL_TRANSIENT_ONLY";sourceNetworkId:string;nodeId:string;memberId:string;settings:SurgeAxialTransientSettings;axis:Vec3;dtS:number;hydraulicDtS:number;peakTipAxialM:number;maxRelativeResidual:number;history:{timeS:number;forceN:number;tipAxialM:number;tipDisplacementM:Vec3}[];limitations:string[];}
export interface CoherentSurgeInput {source:SurgeNetworkSpec;binding:SurgeClosedCapReview;settings:SurgeAxialTransientSettings;}
export interface CoherentSurgeReceipt {source:SurgeNetworkSpec;sourcePressure:SurgePressureHistoryReceipt;cap:SurgeCapHistory;result:SurgeAxialTransientResult;}
