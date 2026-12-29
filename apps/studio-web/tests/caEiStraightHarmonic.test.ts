import {describe,it,expect} from "vitest";
import type {NonlinearPipeStressSpec,Vec3} from "@g3d/core-contracts";
import {solveStraightPipeHarmonicCandidate,solveAcousticPhasorAtFrequencyTs,deriveReviewedClosedCapHarmonicForces,type StraightPipeHarmonicSettings} from "@g3d/solver-fea";
const L=8,ro=.2191/2,ri=ro-.00818,E=200e9,metal=7850,A=Math.PI*(ro**2-ri**2),Af=Math.PI*ri**2,I=Math.PI*(ro**4-ri**4)/4;
function spec(axis:Vec3=[1,0,0],density=1000):NonlinearPipeStressSpec{return {nodesM:[[0,0,0],axis.map(v=>v*L) as Vec3],elements:[{id:"member",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",pressurePa:0,deltaTempC:0,fluidDensityKgM3:density,insulationMassKgM:0,corrosionAllowanceMm:0}],supports:[{kind:"anchor",nodeIndex:0}],reviewedSource:{networkId:"harmonic-benchmark",nodeIds:["fixed","free"],supportRecordIds:["anchor"]},youngsModulusPa:E,poissonsRatio:.3,metalDensityKgM3:metal,thermalAlphaPerK:0,allowableScPa:138e6,allowableShPa:138e6};}
const settings:StraightPipeHarmonicSettings={meshElements:16,lossFactor:0,massModel:"AXIAL_METAL_ONLY_TRANSVERSE_ENTRAINED_CONTENTS"};
const err=(a:number,b:number)=>Math.abs(a-b)/Math.abs(b);
// Independent continuous Euler-Bernoulli cantilever tip compliance for harmonic end force.
function exactBending(f:number,fluid:number){const k=((2*Math.PI*f)**2*(metal*A+fluid*Af)/(E*I))**.25,z=k*L;return (Math.cosh(z)*Math.sin(z)-Math.sinh(z)*Math.cos(z))/(E*I*k**3*(1+Math.cosh(z)*Math.cos(z)));}
function exactAxial(f:number){const k=2*Math.PI*f*Math.sqrt(metal/E);return Math.tan(k*L)/(E*A*k);}
describe("CA-EI05 bounded coherent 3D straight beam harmonic response",()=>{
 it("matches independent axial and wet/dry transverse continuous equations at nonresonant frequencies, finite residual and phase",()=>{
  const receipts=[];
  for(const fluid of [0,1000])for(const f of [1,2,5,15]){
   const result=solveStraightPipeHarmonicCandidate(spec([1,0,0],fluid),{nodeId:"free",frequencyHz:f,peakForceRealN:[1000,200,0],peakForceImagN:[0,0,100],evidenceRef:"analytic independent coherent loads"},settings);
   const a=1000*exactAxial(f),b=200*exactBending(f,fluid),c=100*exactBending(f,fluid);
   const k=((2*Math.PI*f)**2*(metal*A+fluid*Af)/(E*I))**.25,z=k*L,C=Math.cosh(z),S=Math.sinh(z),co=Math.cos(z),si=Math.sin(z);
   const stressGain=2*ro/(I*k*((S-si)-(C+co)**2/(S+si)));
   expect(err(result.rootAxialStressPa.re,1000/(A*Math.cos(2*Math.PI*f*Math.sqrt(metal/E)*L)))).toBeLessThan(.005);
   expect(err(result.rootBendingSurfaceStressRealPa[1],200*stressGain)).toBeLessThan(.005);
   expect(err(result.rootBendingSurfaceStressImagPa[2],100*stressGain)).toBeLessThan(.005);
   expect(err(result.tipRealM[0],a)).toBeLessThan(.01);expect(err(result.tipRealM[1],b)).toBeLessThan(.01);expect(err(result.tipImagM[2],c)).toBeLessThan(.01);expect(Math.abs(result.tipRealM[2])).toBeLessThan(1e-12);expect(result.equationResidual).toBeLessThan(1e-9);
   const max=Math.max(Math.hypot(a,b),Math.abs(c));expect(err(result.tipPeakMagnitudeM,max)).toBeLessThan(.01);
   receipts.push({fluid,f,ref:[a,b,c],actualReal:result.tipRealM,actualImag:result.tipImagM,residual:result.equationResidual});
  }
  console.info("CA-EI05 harmonic",JSON.stringify(receipts));
 });
 it("rotates the same structural case without changing magnitude; rejects wrong target and unsupported prestress",()=>{
  const load={nodeId:"free",frequencyHz:2,peakForceRealN:[1000,200,0] as Vec3,peakForceImagN:[0,0,100] as Vec3,evidenceRef:"rotation witness"};
  const a=solveStraightPipeHarmonicCandidate(spec(),load,settings),b=solveStraightPipeHarmonicCandidate(spec([0,1,0]),{...load,peakForceRealN:[-200,1000,0]},settings);
  expect(err(a.tipPeakMagnitudeM,b.tipPeakMagnitudeM)).toBeLessThan(1e-10);
  expect(()=>solveStraightPipeHarmonicCandidate(spec(),{...load,nodeId:"fixed"},settings)).toThrow(/identity/);
  const p=spec();p.elements[0].pressurePa=1e6;expect(()=>solveStraightPipeHarmonicCandidate(p,load,settings)).toThrow(/unprestressed/);
 });
 it("coherent source pressure -> reviewed closed cap -> actual beam axial response retains complex phase",()=>{
  const p=spec([1,0,0],20);const f=42.5;
  const acoustic={fluidDensityKgM3:20,speedOfSoundMs:340,kinematicViscosityM2s:0,linePressurePa:4e6,nodes:[{id:"fixed",positionM:[0,0,0] as Vec3,bcKind:"internal" as const},{id:"free",positionM:[8,0,0] as Vec3,bcKind:"closed" as const}],pipes:[{id:"member",startNode:0,endNode:1,innerDiameterMm:202.74,dampingFactor:.005}],sources:[{nodeIndex:0,qReM3s:.001,qImM3s:0}],freqMinHz:1,freqMaxHz:150,numFreqSteps:149};
  const wave=solveAcousticPhasorAtFrequencyTs(acoustic,f),cap=deriveReviewedClosedCapHarmonicForces(acoustic,wave,p,[{nodeId:"free",memberId:"member",evidenceRef:"authored terminal cap",physicalClosedCap:true}]);
  const force=cap.loads[0],result=solveStraightPipeHarmonicCandidate(p,{nodeId:force.nodeId,frequencyHz:f,peakForceRealN:force.peakForceRealN,peakForceImagN:force.peakForceImagN,evidenceRef:force.evidenceRef},settings);
  expect(err(result.tipRealM[0],force.peakForceRealN[0]*exactAxial(f))).toBeLessThan(.01);expect(err(result.tipImagM[0],force.peakForceImagN[0]*exactAxial(f))).toBeLessThan(.01);
 });
});
