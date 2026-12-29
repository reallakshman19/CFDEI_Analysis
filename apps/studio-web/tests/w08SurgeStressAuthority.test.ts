import {describe,it,expect} from "vitest";
import {initialSurgeAudit} from "../src/ui/surgeInitialAudit";
import type {WaterHammerMocSpec,SurgeNetworkSpec,NonlinearPipeStressSpec} from "@g3d/core-contracts";
import {solveWaterHammerMocTs as moc,solveBranchedSurgeNetworkTs as surge,solveNonlinearPipeStressTs as stress} from "@g3d/solver-fea";
const m=():WaterHammerMocSpec=>({pipeLengthM:500,innerDiameterMm:250,wallThicknessMm:10,pipeYoungsModulusPa:200e9,fluidDensityKgM3:1000,fluidBulkModulusPa:2.15e9,waveSpeedOverrideMs:1200,darcyFriction:0,reservoirPressurePa:5e6,initialVelocityMs:2,valveClosureTimeS:0,simulationTimeS:1.7,numReaches:200,vaporPressurePa:2339});
const s=():SurgeNetworkSpec=>({fluidDensityKgM3:1000,fluidBulkModulusPa:2.15e9,pipeYoungsModulusPa:200e9,vaporPressurePa:2339,initialRefPressurePa:1e6,simulationTimeS:.35,minReachesShortestPipe:10,enableDvcm:false,nodes:[{id:"R0",positionM:[0,0,0],kind:"reservoir",reservoirPressurePa:1e6,reservoirStepPressurePa:1e6},{id:"T",positionM:[200,0,0],kind:"junction"},{id:"R2",positionM:[600,0,0],kind:"reservoir",reservoirPressurePa:1e6},{id:"R3",positionM:[200,0,400],kind:"reservoir",reservoirPressurePa:1e6}],pipes:[[0,1,200],[1,2,400],[1,3,400]].map(([a,b,l],i)=>({id:"P"+i,startNode:a,endNode:b,innerDiameterMm:250,wallThicknessMm:10,lengthOverrideM:l,darcyFriction:0,initialFlowM3s:0,waveSpeedOverrideMs:1000}))});
const t=():NonlinearPipeStressSpec=>({nodesM:[[0,0,0],[8,0,0]],elements:[{id:"R1",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",pressurePa:0,deltaTempC:200,fluidDensityKgM3:1000,insulationMassKgM:0}],supports:[{kind:"anchor",nodeIndex:0},{kind:"rest_y",nodeIndex:1,gapM:0,frictionMu:.3,stiffnessNm:1e9}],youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,cyclicFactorF:1,useLiberalAllowable:true,numModes:2});
describe("W08 actual physical domain and signed histories",()=>{
 it("Joukowsky rise/reflection, full uniform grid and gauge vapor threshold",()=>{
  const r=moc(m()),A=Math.PI*.25**2/4;
  expect(r.history.length).toBe(Math.ceil(1.7/r.dtS)+1);
  expect(r.history[1].valvePressurePa).toBeCloseTo(7.4e6,5);
  expect(r.history[1].unbalancedThrustN).toBeCloseTo(2.4e6*A,5);
  const neg=r.history.find(p=>p.timeS>2*500/1200)!;
  expect(neg.valvePressurePa).toBeCloseTo(2.6e6,5);expect(neg.unbalancedThrustN).toBeCloseTo(-2.4e6*A,5);
  expect(r.vaporFloorGaugePa).toBe(-98986);
  const cav=moc({...m(),reservoirPressurePa:3e5});expect(cav.cavitationOccurred).toBe(true);expect(cav.minPressurePa).toBeCloseTo(-98986,5);
 });
 for(const [id,patch] of Object.entries({waveSpeedOverrideMs:-1,darcyFriction:-.01,valveClosureTimeS:-1,simulationTimeS:-1,numReaches:0,reservoirPressurePa:-200000,vaporPressurePa:-1,pipeYoungsModulusPa:-1}))it("MOC rejects "+id,()=>expect(()=>moc({...m(),[id]:patch})).toThrow());
 it("tee transmits two thirds with complete node traction history and no hidden wave-speed change",()=>{
  const r=surge(s());const at=r.history.find(p=>p.timeS>=.27&&p.timeS<=.32)!;
  expect(at.nodePressuresPa[1]).toBeCloseTo(1e6+2e6/3,5);expect(r.history.length).toBe(r.totalSteps+1);
  expect(Math.max(...r.reachEnvelopes.map(x=>Math.abs(x.waveSpeedAdjustmentPct)))).toBeCloseTo(0,8);
  expect(at.nodePressureTractionN).toHaveLength(4);expect(at.nodePressureTractionN[1].every(Number.isFinite)).toBe(true);
 });
 const sg:Record<string,(v:SurgeNetworkSpec)=>void>={"negative wave":v=>{v.pipes[0].waveSpeedOverrideMs=-1;},"negative friction":v=>{v.pipes[0].darcyFriction=-1;},"negative absolute":v=>{v.initialRefPressurePa=-2e5;},"negative time":v=>{v.simulationTimeS=-1;},"wrong BC":v=>{v.nodes[0].kind="bad" as never;},"duplicate":v=>{v.nodes[1].id=v.nodes[0].id;},"disconnected":v=>{v.nodes.push({id:"isolated",positionM:[0,0,3],kind:"junction"});},"self edge":v=>{v.pipes[0].endNode=0;}};
 for(const [id,alter] of Object.entries(sg))it("Surge rejects "+id,()=>{const v=s();alter(v);expect(()=>surge(v)).toThrow();});
 it("propped beam support and thermal axial displacement independent calculation",()=>{
  const r=stress(t()),ro=.2191/2,ri=ro-.00818,w=(7850*Math.PI*(ro**2-ri**2)+1000*Math.PI*ri**2)*9.80665,ref=.375*w*8;
  expect(Math.abs(r.supportReactions[1].susReactionN[1]/ref-1)).toBeLessThan(.01);
  expect(Math.abs(r.supportReactions[1].opeFrictionN/(.3*ref)-1)).toBeLessThan(.01);
  expect(Math.abs(r.supportReactions[1].opeDispMm[0]-19.2)).toBeLessThan(.1);
 });
 const st:Record<string,(v:NonlinearPipeStressSpec)=>void>={wall:v=>{v.elements[0].wallThicknessMm=-1;},radius:v=>{v.elements[0].wallThicknessMm=200;},density:v=>{v.elements[0].fluidDensityKgM3=-1;},corrosion:v=>{v.elements[0].corrosionAllowanceMm=-1;},allowable:v=>{v.allowableShPa=-1;},support:v=>{v.supports[0].nodeIndex=99;},friction:v=>{if(v.supports[1].kind==="rest_y")v.supports[1].frictionMu=-1;},gap:v=>{if(v.supports[1].kind==="rest_y")v.supports[1].gapM=-1;},anchor:v=>{v.supports=v.supports.slice(1);},occ:v=>{v.occasionalForces=[{nodeIndex:99,forceN:[0,1000,0]}];}};
 for(const [id,alter] of Object.entries(st))it("Pipe stress rejects "+id,()=>{const v=t();alter(v);expect(()=>stress(v)).toThrow();});
});

it("independent initial gauge/flow audit marks inconsistency instead of claiming steady balance",()=>{
 const spec=s(),r=surge(spec),a=initialSurgeAudit(spec,r);
 expect(a.maxJunctionFlowImbalanceM3s).toBe(0);expect(a.maxPipePressureMismatchPa).toBeLessThan(1e-6);
 const changed=structuredClone(spec);changed.pipes[0].initialFlowM3s=.1;
 const b=initialSurgeAudit(changed,r);expect(b.maxJunctionFlowImbalanceM3s).toBeCloseTo(.1,10);
});
