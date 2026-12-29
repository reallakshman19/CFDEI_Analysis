import {describe,it,expect} from "vitest";
import type {NonlinearPipeStressSpec,ReviewedPointForcePsdInput,Vec3} from "@g3d/core-contracts";
import {solveReviewedPointForcePsd} from "@g3d/solver-fea";
const L=8,r=.2191/2,ri=r-.00818,E=200e9,rho=7850,A=Math.PI*(r*r-ri*ri),I=Math.PI*(r**4-ri**4)/4,fluid=1000,mu=rho*A+fluid*Math.PI*ri**2;
const model:NonlinearPipeStressSpec={nodesM:[[0,0,0],[8,0,0]],elements:[{id:"m",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",pressurePa:0,deltaTempC:0,fluidDensityKgM3:fluid,insulationMassKgM:0,corrosionAllowanceMm:0}],supports:[{kind:"anchor",nodeIndex:0}],reviewedSource:{networkId:"network",nodeIds:["fixed","free"],supportRecordIds:["anchor"]},youngsModulusPa:E,poissonsRatio:.3,metalDensityKgM3:rho,thermalAlphaPerK:0,allowableScPa:138e6,allowableShPa:138e6};
const input:ReviewedPointForcePsdInput={history:{sourceId:"synthetic phase",frameId:"GLOBAL_MODEL_XYZ",pointOrPatchId:"free",antiAliasAndFullRecordReviewed:true,segmentSamples:64,overlapSamples:0,
 samples:Array.from({length:64},(_,i)=>({timeS:i/8,forceN:[1000*Math.cos(2*Math.PI*i/8),200*Math.cos(2*Math.PI*i/8),100*Math.sin(2*Math.PI*i/8)] as Vec3}))},
 binding:{networkId:"network",nodeId:"free",sourcePositionM:[8,0,0],radialDirection:[0,1,0],pointForceWithoutMomentReviewed:true,evidenceRef:"exact synthetic point"},settings:{meshElements:16,lossFactor:0,massModel:"AXIAL_METAL_ONLY_TRANSVERSE_ENTRAINED_CONTENTS"}};
function gain(f:number){if(f===0)return [1/A,-r*L/I];const k=((2*Math.PI*f)**2*mu/(E*I))**.25,z=k*L,C=Math.cosh(z),S=Math.sinh(z),c=Math.cos(z),s=Math.sin(z);return [1/(A*Math.cos(2*Math.PI*f*Math.sqrt(rho/E)*L)),2*r/(I*k*((S-s)-(C+c)**2/(S+s)))];}
describe("CA-EI02 reviewed coherent point-force CSD to bounded nominal root stress",()=>{
 it("matches analytic continuous stress transfer retaining signed cross terms",()=>{
  const x=solveReviewedPointForcePsd(model,input);let variance=0,uncorrelated=0;
  for(const [i,b] of x.bins.entries()){const [ha,hb]=gain(b.frequencyHz),s=x.forceSpectrum.bins[i];const p=ha**2*s.autoN2Hz[0]+hb**2*s.autoN2Hz[1]+2*ha*hb*s.crossRealN2Hz[0];variance+=p*x.forceSpectrum.frequencyResolutionHz;uncorrelated+=(ha**2*s.autoN2Hz[0]+hb**2*s.autoN2Hz[1])*x.forceSpectrum.frequencyResolutionHz;}
  expect(Math.abs(x.rootStressRmsMpa/(Math.sqrt(variance)/1e6)-1)).toBeLessThan(.005);
  expect(Math.abs(variance/uncorrelated-1)).toBeGreaterThan(.05);
  expect(x.status).toBe("HOLD_WELD_AND_FATIGUE_QUALIFICATION");expect(x.maximumEquationResidual).toBeLessThan(1e-9);
 });
 it("holds wrong frame, patch/nearest node, source point, or radial fiber",()=>{
  expect(()=>solveReviewedPointForcePsd(model,{...input,history:{...input.history,frameId:"local"}})).toThrow();
  expect(()=>solveReviewedPointForcePsd(model,{...input,history:{...input.history,pointOrPatchId:"patch"}})).toThrow();
  expect(()=>solveReviewedPointForcePsd(model,{...input,binding:{...input.binding,sourcePositionM:[7.999,0,0]}})).toThrow();
  expect(()=>solveReviewedPointForcePsd(model,{...input,binding:{...input.binding,radialDirection:[1,0,0]}})).toThrow();
 });
});
