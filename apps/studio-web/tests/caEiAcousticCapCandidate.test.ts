import {describe,it,expect} from "vitest";
import type {AcousticNetworkSpec,NonlinearPipeStressSpec,Vec3} from "@g3d/core-contracts";
import {deriveReviewedClosedCapHarmonicForces,solveAcousticPhasorAtFrequencyTs,type AcousticPressurePhasorReceipt} from "@g3d/solver-fea";
function setup(axis:Vec3=[1,0,0]){
 const end=axis.map(x=>x*2) as Vec3;
 const ac:AcousticNetworkSpec={fluidDensityKgM3:20,speedOfSoundMs:340,kinematicViscosityM2s:0,linePressurePa:4e6,nodes:[{id:"in",positionM:[0,0,0],bcKind:"internal"},{id:"cap",positionM:end,bcKind:"closed"}],pipes:[{id:"P-1",startNode:0,endNode:1,innerDiameterMm:100,dampingFactor:.005}],sources:[{nodeIndex:0,qReM3s:.001,qImM3s:0}],freqMinHz:1,freqMaxHz:150,numFreqSteps:149};
 const structure:Pick<NonlinearPipeStressSpec,"nodesM"|"elements"|"reviewedSource">={nodesM:[[0,0,0],end],elements:[{id:"P-1",startNode:0,endNode:1,outerDiameterMm:114,wallThicknessMm:7,fittingKind:"straight",pressurePa:4e6,deltaTempC:0,fluidDensityKgM3:20}],reviewedSource:{networkId:"reviewed",nodeIds:["in","cap"],supportRecordIds:[]}};
 const binding={nodeId:"cap",memberId:"P-1",evidenceRef:"authored physical blind cap",physicalClosedCap:true as const};
 const receipt:AcousticPressurePhasorReceipt={sourceKey:JSON.stringify(ac),frequencyHz:42.5,nodes:[{nodeId:"in",peakPressureRealPa:0,peakPressureImagPa:0},{nodeId:"cap",peakPressureRealPa:1000,peakPressureImagPa:0}]};
 return {ac,structure,binding,receipt};
}
describe("CA-EI03 explicit terminal cap phasor candidate",()=>{
 it("1000 Pa peak on a reviewed 100 mm blind cap produces signed 7.8539816 N and rotates exactly",()=>{
  for(const axis of [[1,0,0],[-1,0,0],[0,1,0],[0,0,-1]] as Vec3[]){const x=setup(axis);const r=deriveReviewedClosedCapHarmonicForces(x.ac,x.receipt,x.structure,[x.binding]);r.loads[0].peakForceRealN.forEach((v,i)=>expect(v).toBeCloseTo(axis[i]*Math.PI*.1**2/4*1000,10));expect(r.loads[0].structuralNodeIndex).toBe(1);expect(r.disposition).toBe("CAP_PHASOR_CANDIDATE_ONLY");}
 });
 it("rejects stale source, identity, physical closure, nearest-node and bore substitutions",()=>{
  const x=setup();expect(()=>deriveReviewedClosedCapHarmonicForces({...x.ac,speedOfSoundMs:350},x.receipt,x.structure,[x.binding])).toThrow(/Stale/);
  expect(()=>deriveReviewedClosedCapHarmonicForces(x.ac,x.receipt,{...x.structure,nodesM:[[0,0,0],[2.01,0,0]]},[x.binding])).toThrow(/position/);
  expect(()=>deriveReviewedClosedCapHarmonicForces(x.ac,x.receipt,{...x.structure,elements:[{...x.structure.elements[0],wallThicknessMm:6}]},[x.binding])).toThrow(/bore/);
  expect(()=>deriveReviewedClosedCapHarmonicForces(x.ac,x.receipt,x.structure,[{...x.binding,memberId:"wrong"}])).toThrow();
  expect(()=>deriveReviewedClosedCapHarmonicForces(x.ac,x.receipt,x.structure,[x.binding,x.binding])).toThrow(/unique/);
 });
 it("actual complex closed-end phasor matches Q Zc / sinh(gamma L), without losing sign or phase",()=>{
  const x=setup();const f=42.5,r=solveAcousticPhasorAtFrequencyTs(x.ac,f),p=r.nodes[1];const b=2*Math.PI*f*2/340,a=.005*b,real=Math.sinh(a)*Math.cos(b),imag=Math.cosh(a)*Math.sin(b),qz=.001*20*340/(Math.PI*.1**2/4),den=real**2+imag**2;
  expect(p.peakPressureRealPa).toBeCloseTo(qz*real/den,8);expect(p.peakPressureImagPa).toBeCloseTo(-qz*imag/den,8);
  const out=deriveReviewedClosedCapHarmonicForces(x.ac,r,x.structure,[x.binding]);expect(out.loads[0].peakForceImagN[0]).toBeCloseTo(-.001*20*340*imag/den,8);
 });
});
