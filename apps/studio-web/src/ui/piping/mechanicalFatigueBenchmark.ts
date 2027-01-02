import type {CoherentHarmonicInput,CoherentHarmonicReceipt,DynamicsCheckPort,PipeStressPort,ReviewableFatigueSpec,Vec3} from "@g3d/core-contracts";
import {frozenBeam,physicalTube,FIT_PSD_ID} from "./fitFipBenchmarks";
import {evaluateWorkspaceMethod} from "../empirical/empiricalModelBridge";

export const MECHANICAL_ID="CA-EI05-PHASE-LINKED-FATIGUE",HAND_FATIGUE_ID="CA-EI09-HAND-HISTORY";
export const MECHANICAL_MESHES=[4,8,16] as const,PHASES=[0,90,180] as const;
export const mechanicalTube=physicalTube(FIT_PSD_ID);
const L=8,ro=.2191/2,ri=ro-.00818,E=200e9,rho=7850,A=Math.PI*(ro**2-ri**2),I=Math.PI*(ro**4-ri**4)/4,mu=rho*A+1000*Math.PI*ri**2,w=4*Math.PI;
const k=(w*w*mu/(E*I))**.25,z=k*L,S=Math.sinh(z),s=Math.sin(z),C=Math.cosh(z),c=Math.cos(z);
// Continuum dynamic root axial and bending gains; independent of FE mesh/results.
export const axialGain=1/(A*Math.cos(w*Math.sqrt(rho/E)*L))/1e6;
export const bendingGain=2*ro/(I*k*((S-s)-(C+c)**2/(S+s)))/1e6;
const axialN=100000,bendingN=205.2929096034035,reinforcement=4*axialN*axialGain;
const refCycles=1000000,refRange=100,slope=3;
export function referencePhasor(phase:number,side:number){
 const theta=phase*Math.PI/180;
 return {re:axialN*axialGain+side*bendingN*bendingGain*Math.cos(theta),im:side*bendingN*bendingGain*Math.sin(theta)};
}
export function mechanicalInput(phase:number,mesh:number):CoherentHarmonicInput{
 if(!PHASES.some(v=>v===phase)||!MECHANICAL_MESHES.some(v=>v===mesh))throw Error("Frozen phase or mesh not recognized.");
 const theta=phase*Math.PI/180;
 return {kind:"mechanical",settings:{meshElements:mesh,lossFactor:0,massModel:"AXIAL_METAL_ONLY_TRANSVERSE_ENTRAINED_CONTENTS"},load:{nodeId:"free",frequencyHz:2,peakForceRealN:[axialN,0,bendingN*Math.cos(theta)],peakForceImagN:[0,0,bendingN*Math.sin(theta)],evidenceRef:"CA-EI05 wet 8 m continuum phase witness"}};
}
export function compareHarmonic(phase:number,mesh:number,receipt:CoherentHarmonicReceipt){
 const input=mechanicalInput(phase,mesh);
 if(input.kind!=="mechanical")throw Error("Mechanical source required.");
 const r=receipt.result;
 if(JSON.stringify(receipt.load)!==JSON.stringify(input.load)||JSON.stringify(receipt.settings)!==JSON.stringify(input.settings)||receipt.source||receipt.cap||receipt.sourcePressure||
 r.method!=="LINEAR_EULER_BERNOULLI_3D_STRAIGHT_PIPE_HARMONIC_CANDIDATE"||r.disposition!=="BOUNDED_STRUCTURAL_RESPONSE_ONLY"||r.sourceNetworkId!=="network"||r.sourceMemberId!=="m"||r.loadNodeId!=="free"||r.frequencyHz!==2||r.meshElements!==mesh||JSON.stringify(r.axis)!=="[1,0,0]"||
 !Number.isFinite(r.equationResidual)||r.equationResidual<0)throw Error("Mechanical source, coordinate frame or runtime identity mismatch.");
 return [1,-1].map(side=>{
  const actual={re:(r.rootAxialStressPa.re+side*r.rootBendingSurfaceStressRealPa[2])/1e6,im:(r.rootAxialStressPa.im+side*r.rootBendingSurfaceStressImagPa[2])/1e6};
  if(!Number.isFinite(actual.re)||!Number.isFinite(actual.im))throw Error("Invalid signed stress.");
  const expected=referencePhasor(phase,side),range=2*Math.hypot(actual.re,actual.im),referenceRange=2*Math.hypot(expected.re,expected.im);
  const errorPct=100*2*Math.hypot(actual.re-expected.re,actual.im-expected.im)/reinforcement;
  // Offset to the fixed fiber's positive extremum. Exactly one half-second event.
  // The member, root station and radial direction NEVER follow the maximum stress.
  const startPhaseRad=Math.atan2(-actual.im,actual.re);
  const samples=Array.from({length:65},(_,i)=>({timeS:i/128,stressMpa:actual.re*Math.cos(startPhaseRad+2*Math.PI*i/64)-actual.im*Math.sin(startPhaseRad+2*Math.PI*i/64)}));
  samples[64].stressMpa=samples[0].stressMpa;
  const radial:Vec3=[0,0,side];
  const spec:ReviewableFatigueSpec={hotspotId:"network/m/root/"+(side===1?"+Z":"-Z"),signedStressDefinition:"Global X nominal axial normal stress at fixed root outer fiber; no weld stress or mean correction",curveSourceId:"Synthetic numerical S-N curve, not a code curve",referenceRangeMpa:refRange,referenceCycles:refCycles,slope,nonOverlappingEventsConfirmed:true,blocks:[{sourceId:"CA-EI05-"+phase+"-"+mesh+"-"+side,repetitions:1,samples}]};
  return {side,radial,stationM:0,actual,expected,range,referenceRange,errorPct,startPhaseRad,spec,referenceDamage:(referenceRange/refRange)**slope/refCycles,passed:errorPct<=.5&&r.equationResidual<1e-9};
 });
}
export function runMechanical(beam:PipeStressPort,dynamics:DynamicsCheckPort,phase:number,mesh:number){
 if(!beam.solveCoherentHarmonicCandidate||!dynamics.evaluateReviewableFatigue)throw Error("Harmonic or fatigue engine unavailable.");
 const model=frozenBeam(),input=mechanicalInput(phase,mesh),receipt=beam.solveCoherentHarmonicCandidate(model,input);
 const fibers=compareHarmonic(phase,mesh,receipt).map(f=>{
  const fatigue=dynamics.evaluateReviewableFatigue!(f.spec);
  if(JSON.stringify(fatigue.source)!==JSON.stringify(f.spec)||fatigue.status!=="COMPUTED_NOT_QUALIFIED"||fatigue.method!=="SIGNED_HISTORY_OPEN_RECORD_RAINFLOW_MINER"||fatigue.blockResults.length!==1||fatigue.blockResults[0].sourceId!==f.spec.blocks[0].sourceId)throw Error("Fatigue source or runtime identity mismatch.");
  const d=fatigue.totalDamage,cycles=fatigue.blockResults[0].cycles;
  const analyticDamage=(f.range/refRange)**slope/refCycles;
  const damageErrorPct=100*Math.abs(d-f.referenceDamage)/((reinforcement/refRange)**slope/refCycles);
  const historyDamageMatch=Number.isFinite(d)&&Math.abs(d-analyticDamage)<=Math.max(1e-24,analyticDamage*1e-8);
  return {...f,fatigue,cycles,damageErrorPct,passed:f.passed&&historyDamageMatch&&damageErrorPct<=1.5&&(f.referenceRange<1e-8?cycles<=1:Math.abs(cycles-1)<1e-12)};
 });
 return {phase,mesh,model,input,receipt,fibers,runtime:"TYPESCRIPT_HARMONIC_BEAM_AND_RAINFLOW",passed:fibers.every(f=>f.passed)};
}
export function mechanicalScreen(){
 const inputs={span_m:L,od_m:2*ro,wall_m:ro-ri,young_pa:E,density_kg_m3:rho,contents_kg_m3:1000,lagging_kg_m:0,boundary:"cantilever",pressure_bar:0,allowable_mpa:138,load_n:0};
 const actual=evaluateWorkspaceMethod("mechanical",inputs),reference={first_natural_freq_hz:1.875104068711961**2/(2*Math.PI*L*L)*Math.sqrt(E*I/mu),bending_stress_mpa:mu*9.80665*L*L/2*ro/I/1e6,mass_per_m_kg_m:mu};
 const checks=Object.entries(reference).map(([name,expected])=>({name,expected,actual:actual.values[name],passed:typeof actual.values[name]==="number"&&Math.abs(Number(actual.values[name])-expected)<=1e-6*expected}));
 return {inputs,actual,checks,passed:checks.every(c=>c.passed)&&actual.lof===null};
}
export function handFatigue(dynamics:DynamicsCheckPort){
 if(!dynamics.evaluateReviewableFatigue)throw Error("Fatigue engine unavailable.");
 const spec:ReviewableFatigueSpec={hotspotId:"Synthetic root",signedStressDefinition:"Signed axial component",curveSourceId:"Synthetic S-N, no code attribution",referenceRangeMpa:100,referenceCycles:100000,slope:3,nonOverlappingEventsConfirmed:true,blocks:[
 {sourceId:"Nested excursion A",repetitions:10,samples:[0,100,40,80,0].map((stressMpa,timeS)=>({timeS,stressMpa}))},
 {sourceId:"Separate reversed event B",repetitions:10,samples:[-50,50,-50].map((stressMpa,timeS)=>({timeS,stressMpa}))}]};
 const result=dynamics.evaluateReviewableFatigue(spec);
 if(JSON.stringify(result.source)!==JSON.stringify(spec)||result.status!=="COMPUTED_NOT_QUALIFIED"||result.method!=="SIGNED_HISTORY_OPEN_RECORD_RAINFLOW_MINER")throw Error("Hand history receipt mismatch.");
 return {spec,result,referenceDamage:.0002064,referenceCycles:[20,10],passed:Math.abs(result.totalDamage-.0002064)<1e-12&&JSON.stringify(result.blockResults.map(b=>b.cycles))==="[20,10]"};
}
