import {describe,it,expect} from "vitest";
import type {AcousticNetworkSpec} from "@g3d/core-contracts";
import {AcousticNetworkClient,solveBranchedAcousticNetworkTs as solve} from "@g3d/solver-fea";
const rho=24,c=410,A=Math.PI*.2**2/4,Z=rho*c/A,Q=.01;
function fixture():AcousticNetworkSpec{return{
 fluidDensityKgM3:rho,speedOfSoundMs:c,kinematicViscosityM2s:0,linePressurePa:3.5e6,
 nodes:[{id:"a",positionM:[0,0,0],bcKind:"internal"},{id:"b",positionM:[10,0,0],bcKind:"anechoic"}],
 pipes:[{id:"p",startNode:0,endNode:1,innerDiameterMm:200,dampingFactor:.012}],
 sources:[{nodeIndex:0,qReM3s:Q,qImM3s:0}],freqMinHz:2,freqMaxHz:80,numFreqSteps:390,discreteFreqsHz:[10.25,20.5,30.75,41],
};}
describe("W07 acoustic authority and phasors",()=>{
 it("matches independently derived complex matched line, power and continuity",()=>{
  const r=solve(fixture());
  for(const f of [10.25,20.5,30.75,41]){
   const p=r.spectrum.find(p=>Math.abs(p.frequencyHz-f)<1e-8)!;
   const k=2*Math.PI*f*10/c,atten=Math.exp(-.012*k);
   expect(p.nodePressureRePa[0]/(Z*Q)).toBeCloseTo(1,9);
   expect(p.nodePressureImPa[0]/(Z*Q)).toBeCloseTo(0,9);
   expect(p.nodePressureRePa[1]/(Z*Q)).toBeCloseTo(atten*Math.cos(k),9);
   expect(p.nodePressureImPa[1]/(Z*Q)).toBeCloseTo(-atten*Math.sin(k),9);
   expect(p.sourcePowerW/(.5*Z*Q*Q)).toBeCloseTo(1,9);
   expect(p.absorbedPowerW/p.sourcePowerW).toBeCloseTo(1,9);
   expect(p.continuityRelError).toBeLessThan(1e-10);
  }
 });
 it("preserves phase reversal and source cancellation",()=>{
  const s=fixture(),original=solve(s);
  s.sources[0].qReM3s=-Q;
  const reverse=solve(s);expect(reverse.spectrum[0].nodePressureRePa[0]).toBeCloseTo(-original.spectrum[0].nodePressureRePa[0],8);
  s.sources.push({nodeIndex:0,qReM3s:Q,qImM3s:0});
  expect(solve(s).peakPulsationPpPa).toBe(0);
 });
 const faults:Record<string,(s:AcousticNetworkSpec)=>void>={
  diameter:s=>{s.pipes[0].innerDiameterMm=-20;},length:s=>{s.pipes[0].lengthOverrideM=-1;},
  damping:s=>{s.pipes[0].dampingFactor=-.1;},boundary:s=>{s.nodes[1].bcKind="bad" as never;},
  source:s=>{s.sources[0].nodeIndex=99;},open:s=>{s.nodes[0].bcKind="open";},
  disconnected:s=>{s.nodes.push({id:"c",positionM:[0,10,0],bcKind:"closed"});},
  orifice:s=>{s.orifices=[{id:"o",startNode:0,endNode:9,resistancePaSM3:1e6}];},
  resistance:s=>{s.orifices=[{id:"o",startNode:0,endNode:1,resistancePaSM3:-1e6}];},
  zero:s=>{s.freqMinHz=0;},self:s=>{s.pipes[0].endNode=0;},duplicate:s=>{s.nodes[1].id="a";},
  viscosity:s=>{s.kinematicViscosityM2s=-1;},bottle:s=>{s.nodes[0].bottleVolumeM3=-1;},
 };
 for(const [id,alter] of Object.entries(faults))it("refuses "+id,()=>{const s=fixture();alter(s);expect(()=>solve(s)).toThrow();});
});

describe("W07 RPM sweep input authority",()=>{
 const client=new AcousticNetworkClient();
 const spec=()=>({network:fixture(),compressor:{rpm:600,boreMm:220,strokeMm:160,rodDiameterMm:55,conrodLengthMm:480,doubleActing:true,clearanceFraction:.12,pressureRatio:2.8,gamma:1.3,throwPhasesDeg:[0,180],maxHarmonicOrder:6},injectionNodeIndex:0,rpmMin:480,rpmMax:690,numRpmSteps:5});
 it("refuses out-of-range source and invalid intervals, retains valid requested grid",()=>{
  const s=spec();expect(client.solveApi618SpeedSweepFastTs(s).sweep).toHaveLength(6);
  expect(()=>client.solveApi618SpeedSweepFastTs({...s,injectionNodeIndex:99})).toThrow(/injection/);
  expect(()=>client.solveApi618SpeedSweepFastTs({...s,numRpmSteps:0})).toThrow(/intervals/);
  s.network.nodes[1].bcKind="open";expect(()=>client.solveApi618SpeedSweepFastTs({...s,injectionNodeIndex:1})).toThrow(/injection/);
 });
});
