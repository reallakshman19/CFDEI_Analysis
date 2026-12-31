import type {NonlinearPipeStressSpec,ReviewedPointForcePsdInput,ReviewedPointForcePsdResult,Vec3} from "@g3d/core-contracts";
import {solveStraightPipeHarmonicCandidate} from "./straightPipeHarmonicCandidate";
import {solveReviewedForceSpectrum} from "./reviewedForceSpectrum";
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
/** Recompute raw signed source CSD; map only reviewed exact free-end point force.
 * Full cross terms are preserved. Root stress is nominal elastic axial normal stress
 * at a fixed caller-selected physical radial fiber, not a weld hot-spot. */
export function solveReviewedPointForcePsd(spec:NonlinearPipeStressSpec,input:ReviewedPointForcePsdInput):ReviewedPointForcePsdResult {
  const {history,binding,settings}=input,review=spec.reviewedSource;
  const anchor=spec.supports[0]?.nodeIndex,tip=1-anchor,rad=binding.radialDirection,pos=binding.sourcePositionM;
  if(!review||review.networkId!==binding.networkId||spec.nodesM.length!==2||![0,1].includes(anchor)||review.nodeIds[tip]!==binding.nodeId||
   history.pointOrPatchId!==binding.nodeId||history.frameId!=="GLOBAL_MODEL_XYZ"||!binding.pointForceWithoutMomentReviewed||!binding.evidenceRef.trim()||
   pos.length!==3||rad.length!==3||![...pos,...rad].every(Number.isFinite)||Math.hypot(...pos.map((v,i)=>v-spec.nodesM[tip][i]))>1e-9||
   Math.abs(Math.hypot(...rad)-1)>1e-9||history.segmentSamples>256||settings.meshElements>16||settings.meshElements<4)
    throw Error("Exact reviewed free-end point, global model coordinates, position, unit radial fiber, evidence, and bounded mesh/spectrum required. Patch loads and moments held.");
  const axis=spec.nodesM[tip].map((v,i)=>v-spec.nodesM[anchor][i]) as Vec3;
  if(Math.abs(dot(axis,rad))/Math.hypot(...axis)>1e-9)throw Error("Stress probe radial direction must be perpendicular to beam axis.");
  const forceSpectrum=solveReviewedForceSpectrum(history),pairs=[[0,1],[0,2],[1,2]] as const;let residual=0,variance=0;
  const bins=forceSpectrum.bins.map(bin=>{
    const re:Vec3=[0,0,0],im:Vec3=[0,0,0];
    for(let i=0;i<3;i++){
      const unit:Vec3=[0,0,0];unit[i]=1;
      const r=solveStraightPipeHarmonicCandidate(spec,{frequencyHz:bin.frequencyHz,nodeId:binding.nodeId,peakForceRealN:unit,peakForceImagN:[0,0,0],evidenceRef:binding.evidenceRef},settings);
      re[i]=r.rootAxialStressPa.re+dot(rad,r.rootBendingSurfaceStressRealPa);
      im[i]=r.rootAxialStressPa.im+dot(rad,r.rootBendingSurfaceStressImagPa);
      residual=Math.max(residual,r.equationResidual);
    }
    let auto=0,cross=0;for(let i=0;i<3;i++)auto+=(re[i]**2+im[i]**2)*bin.autoN2Hz[i];
    pairs.forEach(([i,j],k)=>{
      const sr=bin.crossRealN2Hz[k],si=bin.crossImagN2Hz[k];
      // Re[Hi * Sij * conjugate(Hj)]
      cross+=2*((re[i]*sr-im[i]*si)*re[j]+(re[i]*si+im[i]*sr)*im[j]);
    });
    let psd=auto+cross;
    if(!Number.isFinite(psd)||psd< -1e-10*Math.max(auto,1e-30))throw Error("Non-positive-semidefinite stress spectrum; inspect source and transfer.");
    psd=Math.max(0,psd);variance+=psd*forceSpectrum.frequencyResolutionHz;
    return {frequencyHz:bin.frequencyHz,stressPsdPa2Hz:psd,transferRealPaPerN:re,transferImagPaPerN:im};
  });
  if(!Number.isFinite(variance))throw Error("Non-finite root stress variance.");
  return {method:"STRAIGHT_BEAM_COMPLEX_FORCE_CSD_TO_NOMINAL_ROOT_STRESS",status:"HOLD_WELD_AND_FATIGUE_QUALIFICATION",input:JSON.parse(JSON.stringify(input)),
   forceSpectrum,rootStressRmsMpa:Math.sqrt(variance)/1e6,maximumEquationResidual:residual,bins};
}
