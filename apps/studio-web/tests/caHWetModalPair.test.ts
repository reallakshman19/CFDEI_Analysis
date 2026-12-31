import {it,expect} from "vitest";
import {evaluateWetModalPair,analyticBendingShape,bendingFrequencyRatio} from "../../../packages/solver-fea/src/wetModalEigenspace";
import {prepareWetStraightPipe} from "../../../packages/solver-fea/src/wetStraightPipeModal";
import type {WetStraightPipeSettings} from "@g3d/core-contracts";
const n=16,m=16,dofs=(n+1)*m*6,first=10,frequencies=[first,first,first*bendingFrequencyRatio(2),first*bendingFrequencyRatio(2)],res=[1e-9,1e-9,1e-9,1e-9];
function modes(duplicate=false){
 const out=new Float32Array(4*dofs);
 for(let i=0;i<=n;i++)for(let j=0;j<m;j++)for(let k=0;k<4;k++){
  const o=k*dofs+6*(i*m+j),shape=analyticBendingShape(i/n,k>=2?2:1),a=k%2===0||duplicate;
  out[o+1]=shape*(a?.6:-.8);out[o+2]=shape*(a?.8:.6);
 }
 return out;
}
it("recognizes both analytic bending eigenspaces invariant to rotation; rejects duplicate or missing pair",()=>{
 const a=modes(),b=modes(true);
 for(const family of [1,2] as const){
  const ref=first*bendingFrequencyRatio(family),result=evaluateWetModalPair(a,n,m,family,frequencies,ref,res,true);
  expect(result.status).toBe("WITHIN_CENTERLINE_PAIR_CONTROL");expect(result.principalCosSquared![1]).toBeGreaterThan(.999999);
  expect(evaluateWetModalPair(b,n,m,family,frequencies,ref,res,true).status).toBe("HOLD_CENTERLINE_PAIR");
  expect(evaluateWetModalPair(undefined,n,m,family,frequencies,ref,res,true).status).toBe("HOLD_CENTERLINE_PAIR");
  expect(evaluateWetModalPair(a,n,m,family,frequencies,1.1*ref,res,true).status).toBe("HOLD_CENTERLINE_PAIR");
  expect(evaluateWetModalPair(a,n,m,family,frequencies,ref,res,false).status).toBe("HOLD_CENTERLINE_PAIR");
 }
});
it("requires explicit objective candidate for two families; existing settings stay two modes",()=>{
 const s:WetStraightPipeSettings={lengthM:2,innerDiameterM:.04,thicknessM:.001,youngsModulusPa:200e9,poissonsRatio:.3,steelDensityKgM3:7850,fluidDensityKgM3:1000,axialElements:60,circumferentialElements:24,reviewConfirmed:true,massEvidenceRef:"Independent cantilever"};
 expect(prepareWetStraightPipe(s).dry.num_modes).toBe(2);
 expect(()=>prepareWetStraightPipe({...s,modalFamilies:2})).toThrow();
 const x=prepareWetStraightPipe({...s,candidateFormulation:true,modalFamilies:2});
 expect(x.dry.num_modes).toBe(4);expect(x.beamDry.num_modes).toBe(4);expect(x.beamDry.segments.length).toBe(60);
});
