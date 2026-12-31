import {solveReviewedPointForcePsd} from "./reviewedPointForcePsd";
import type {ReviewedPointForcePsdInput} from "@g3d/core-contracts";
import type {CoherentHarmonicInput,CoherentHarmonicReceipt,NonlinearPipeStressSpec,CoherentSurgeInput,CoherentSurgeReceipt} from "@g3d/core-contracts";
import {PipeStressClient} from "./pipeStressClient";
import {deriveReviewedClosedCapHarmonicForces,solveAcousticPhasorAtFrequencyTs} from "./acousticCapCandidate";
import {solveStraightPipeHarmonicCandidate} from "./straightPipeHarmonicCandidate";
import {createSurgePressureHistoryReceipt,deriveClosedCapSurgeHistory} from "./surgeClosedCapCandidate";
import {solveSurgeAxialTransientCandidate} from "./surgeAxialTransientCandidate";
import {SurgeNetworkClient} from "./surgeNetworkClient";
/** Composition adapter: preserve existing solver, expose separate bounded dynamic candidate. */
export class CoherentPipeStressClient extends PipeStressClient {
 solveReviewedPointForcePsd(spec:NonlinearPipeStressSpec,input:ReviewedPointForcePsdInput){return solveReviewedPointForcePsd(spec,input);}
 solveCoherentHarmonicCandidate(spec:NonlinearPipeStressSpec,input:CoherentHarmonicInput):CoherentHarmonicReceipt {
  const {settings}=input;
  if(input.kind==="mechanical")return {load:input.load,settings,result:solveStraightPipeHarmonicCandidate(spec,input.load,settings)};
  const source=input.source,sourcePressure=solveAcousticPhasorAtFrequencyTs(source,input.frequencyHz),cap=deriveReviewedClosedCapHarmonicForces(source,sourcePressure,spec,[input.binding]),f=cap.loads[0];
  const load={nodeId:f.nodeId,frequencyHz:cap.frequencyHz,peakForceRealN:f.peakForceRealN,peakForceImagN:f.peakForceImagN,evidenceRef:f.evidenceRef};
  return {source,sourcePressure,cap,load,settings,result:solveStraightPipeHarmonicCandidate(spec,load,settings)};
 }
 async solveCoherentSurgeCandidate(spec:NonlinearPipeStressSpec,input:CoherentSurgeInput):Promise<CoherentSurgeReceipt>{
  const source=input.source;const sourcePressure=createSurgePressureHistoryReceipt(source,await new SurgeNetworkClient().solveSurgeNetworkWasm(source),"Rust WASM"),cap=deriveClosedCapSurgeHistory(source,sourcePressure,spec,input.binding);
  return {source,sourcePressure,cap,result:solveSurgeAxialTransientCandidate(spec,cap,input.settings)};
 }
}
