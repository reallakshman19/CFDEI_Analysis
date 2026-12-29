import type {CoherentHarmonicInput,CoherentHarmonicReceipt,NonlinearPipeStressSpec} from "@g3d/core-contracts";
import {PipeStressClient} from "./pipeStressClient";
import {deriveReviewedClosedCapHarmonicForces,solveAcousticPhasorAtFrequencyTs} from "./acousticCapCandidate";
import {solveStraightPipeHarmonicCandidate} from "./straightPipeHarmonicCandidate";
/** Composition adapter: preserve existing solver, expose separate bounded dynamic candidate. */
export class CoherentPipeStressClient extends PipeStressClient {
 solveCoherentHarmonicCandidate(spec:NonlinearPipeStressSpec,input:CoherentHarmonicInput):CoherentHarmonicReceipt {
  const {settings}=input;
  if(input.kind==="mechanical")return {load:input.load,settings,result:solveStraightPipeHarmonicCandidate(spec,input.load,settings)};
  const source=input.source,sourcePressure=solveAcousticPhasorAtFrequencyTs(source,input.frequencyHz),cap=deriveReviewedClosedCapHarmonicForces(source,sourcePressure,spec,[input.binding]),f=cap.loads[0];
  const load={nodeId:f.nodeId,frequencyHz:cap.frequencyHz,peakForceRealN:f.peakForceRealN,peakForceImagN:f.peakForceImagN,evidenceRef:f.evidenceRef};
  return {source,sourcePressure,cap,load,settings,result:solveStraightPipeHarmonicCandidate(spec,load,settings)};
 }
}
