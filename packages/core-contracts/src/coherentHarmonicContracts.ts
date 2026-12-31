import type {Vec3} from "./math3d";
import type {AcousticNetworkSpec} from "./acousticNetworkContracts";
export interface StraightPipeHarmonicLoad {nodeId:string;frequencyHz:number;peakForceRealN:Vec3;peakForceImagN:Vec3;evidenceRef:string;}
export interface StraightPipeHarmonicSettings {meshElements:number;lossFactor:number;massModel:"AXIAL_METAL_ONLY_TRANSVERSE_ENTRAINED_CONTENTS";}
export interface StraightPipeHarmonicResult {method:"LINEAR_EULER_BERNOULLI_3D_STRAIGHT_PIPE_HARMONIC_CANDIDATE";disposition:"BOUNDED_STRUCTURAL_RESPONSE_ONLY";frequencyHz:number;loadNodeId:string;sourceNetworkId:string;sourceMemberId:string;tipRealM:Vec3;tipImagM:Vec3;tipPeakMagnitudeM:number;tipComplexRssM:number;axialMassKgM:number;transverseMassKgM:number;equationResidual:number;meshElements:number;axis:Vec3;rootAxialStressPa:{re:number;im:number};rootBendingSurfaceStressRealPa:Vec3;rootBendingSurfaceStressImagPa:Vec3;translations:{stationM:number;peakRealM:Vec3;peakImagM:Vec3}[];limitations:string[];}
export interface AcousticPressurePhasorReceipt {sourceKey:string;frequencyHz:number;nodes:readonly {nodeId:string;peakPressureRealPa:number;peakPressureImagPa:number}[];}
export interface ReviewedClosedCapBinding {nodeId:string;memberId:string;evidenceRef:string;physicalClosedCap:true;}
export interface ClosedCapHarmonicReceipt {disposition:"CAP_PHASOR_CANDIDATE_ONLY";sourceKey:string;frequencyHz:number;structuralNetworkId:string;loads:{nodeId:string;memberId:string;evidenceRef:string;structuralNodeIndex:number;axis:Vec3;areaM2:number;peakForceRealN:Vec3;peakForceImagN:Vec3}[];}
export type CoherentHarmonicInput={settings:StraightPipeHarmonicSettings}&({kind:"mechanical";load:StraightPipeHarmonicLoad}|{kind:"closed_cap";source:AcousticNetworkSpec;frequencyHz:number;binding:ReviewedClosedCapBinding});
export interface CoherentHarmonicReceipt {source?:AcousticNetworkSpec;sourcePressure?:AcousticPressurePhasorReceipt;cap?:ClosedCapHarmonicReceipt;load:StraightPipeHarmonicLoad;settings:StraightPipeHarmonicSettings;result:StraightPipeHarmonicResult;}

import type {ReviewedForceHistorySpec,ReviewedForceSpectrumResult} from "./fluidDynamicsContracts";
export interface ReviewedPointForcePsdInput {
  history:ReviewedForceHistorySpec;
  binding:{networkId:string;nodeId:string;sourcePositionM:Vec3;radialDirection:Vec3;pointForceWithoutMomentReviewed:boolean;evidenceRef:string};
  settings:StraightPipeHarmonicSettings;
}
export interface ReviewedPointForcePsdResult {
  method:"STRAIGHT_BEAM_COMPLEX_FORCE_CSD_TO_NOMINAL_ROOT_STRESS";
  status:"HOLD_WELD_AND_FATIGUE_QUALIFICATION";
  input:ReviewedPointForcePsdInput;
  forceSpectrum:ReviewedForceSpectrumResult;
  rootStressRmsMpa:number;
  maximumEquationResidual:number;
  bins:{frequencyHz:number;stressPsdPa2Hz:number;transferRealPaPerN:Vec3;transferImagPaPerN:Vec3}[];
}
