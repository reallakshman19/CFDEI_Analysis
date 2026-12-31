import {beforeAll,describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
import {solveNonlinearPipeStressTs,PipeStressClient} from "@g3d/solver-fea";
import {solveExactNormalContacts} from "../../../packages/solver-fea/src/pipeStressIdealNormal";
import type {NonlinearPipeStressSpec} from "@g3d/core-contracts";
const sec={outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight" as const,pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0};
const material={youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6};
const base:NonlinearPipeStressSpec={...material,nodesM:[[0,0,0],[2,0,0]],elements:[{...sec,id:"P",startNode:0,endNode:1}],supports:[{kind:"anchor",nodeIndex:0},{kind:"normal_constraint",nodeIndex:1,direction:[0,1,0],gapM:0,bilateral:false,frictionMu:0},{kind:"fixed_dof",nodeIndex:1,dof:2}],supportStabilityProfile:"EXACT_NORMAL_REFERENCE",referenceCase:{id:"W-IDEAL",formula:"W",authority:"OWNER_BENCHMARK_REFERENCE",verified:true,evidenceRef:"Independent exact cold normal control"}};
const ro=.2191/2,ri=ro-.00818,A=Math.PI*(ro**2-ri**2),I=Math.PI/4*(ro**4-ri**4),nu=.3,G=200e9/(2*(1+nu)),m2=(ri/ro)**2,om=(1+m2)**2,kap=Math.max(.5,Math.min(.95,6*(1+nu)*om/((7+6*nu)*om+(20+12*nu)*m2))),L=2,q=A*7850*9.80665,free=q*L**4/(8*200e9*I)+q*L**2/(2*kap*G*A),compliance=L**3/(3*200e9*I)+L/(kap*G*A),P=free/compliance;
describe("exact ideal normal active contact in full V1.3 reference path",()=>{
 it("matches independent propped Timoshenko cantilever, zero tip normal DOF and fixed z constraint",async()=>{
  for(const r of [solveNonlinearPipeStressTs(base),await new PipeStressClient().solvePipeStressWasm(base)]){
   const c=r.caseResults![0];expect(c.supportReactions[1].forceN[1]).toBeCloseTo(P,6);expect(c.supportReactions[0].forceN[1]).toBeCloseTo(q*L-P,6);expect(c.nodeDofs[1][1]).toBeCloseTo(0,12);expect(c.nodeDofs[1][2]).toBeCloseTo(0,12);expect(c.supportReactions[2].status).toBe("FIXED_DOF");expect(r.passesB313).toBeNull();expect(c.equilibrium.forceRelative).toBeLessThan(1e-9);
  }
 });
 it("differentiates explicit finite stiffness and one-way lift-off from a signed bilateral reaction",async()=>{
  const finite={...base,supports:base.supports.map(s=>s.kind==="normal_constraint"?{...s,stiffnessNm:1e6}:s)};
  const open:NonlinearPipeStressSpec={...base,referenceCase:{...base.referenceCase!,formula:"W+H"},supports:[...base.supports,{kind:"spring_hanger",nodeIndex:1,coldLoadN:2*P,springRateNm:0}]};
  const bilateral={...open,supports:open.supports.map(s=>s.kind==="normal_constraint"?{...s,bilateral:true}:s)};
  for(const r of [solveNonlinearPipeStressTs(finite),await new PipeStressClient().solvePipeStressWasm(finite)]){const c=r.caseResults![0];expect(c.supportReactions[1].forceN[1]).toBeCloseTo(free/(compliance+1e-6),5);expect(c.nodeDofs[1][1]).toBeLessThan(0);}
  for(const r of [solveNonlinearPipeStressTs(open),await new PipeStressClient().solvePipeStressWasm(open)]){const c=r.caseResults![0];expect(c.supportReactions[1].status).toBe("CONTACT_OPEN");expect(c.supportReactions[1].forceN[1]).toBe(0);expect(c.nodeDofs[1][1]).toBeGreaterThan(0);expect(c.equilibrium.forceRelative).toBeLessThan(1e-8);}
  for(const r of [solveNonlinearPipeStressTs(bilateral),await new PipeStressClient().solvePipeStressWasm(bilateral)]){expect(r.caseResults![0].supportReactions[1].forceN[1]).toBeCloseTo(-P,5);expect(r.caseResults![0].nodeDofs[1][1]).toBeCloseTo(0,12);}
 });
 it("does not silently apply ideal friction to finite stiffness or accept a missing exact profile",()=>{
  expect(()=>solveNonlinearPipeStressTs({...base,supports:base.supports.map(s=>s.kind==="normal_constraint"?{...s,frictionMu:.3,stiffnessNm:1e6}:s)})).toThrow(/positive friction requires ideal normal/);
  expect(()=>solveNonlinearPipeStressTs({...base,supportStabilityProfile:undefined})).toThrow(/exact normal support|exact zero DOF/);
 });
 it("matrix-level exact active open/close plus finite spring reference",()=>{
  const k=new Float64Array([100]),c={id:"rest",terms:[[0,1] as const],gapM:.02,bilateral:false};
  const a=solveExactNormalContacts(1,k,new Float64Array([-7]),[],[c]);expect(a.linear.displacements[0]).toBeCloseTo(-.02,12);expect(a.contacts[0].normalForceN).toBeCloseTo(5,12);
  const b=solveExactNormalContacts(1,k,new Float64Array([3]),[],[c],[true]);expect(b.contacts[0].active).toBe(false);expect(b.linear.displacements[0]).toBeCloseTo(.03,12);
 });
});

it("exactly constrains six rigid modes of an unanchored triangle without a fake anchor",async()=>{
 const n=(nodeIndex:number,direction:[number,number,number],bilateral=false)=>({kind:"normal_constraint" as const,nodeIndex,direction,bilateral,gapM:0,frictionMu:0});
 const s:NonlinearPipeStressSpec={...base,nodesM:[[0,0,0],[2,0,0],[2,0,2]],elements:[{...sec,id:"P1",startNode:0,endNode:1},{...sec,id:"P2",startNode:1,endNode:2},{...sec,id:"P3",startNode:2,endNode:0}],supports:[n(0,[0,1,0]),n(1,[0,1,0]),n(2,[0,1,0]),n(0,[1,0,0],true),n(0,[0,0,1],true),n(1,[0,0,1],true)]};
 for(const r of [solveNonlinearPipeStressTs(s),await new PipeStressClient().solvePipeStressWasm(s)]){
  const c=r.caseResults![0];expect(c.supportReactions.every(v=>v.status!=="ANCHORED")).toBe(true);expect(c.supportReactions.slice(0,3).every(v=>v.forceN[1]>0)).toBe(true);expect(c.supportReactions.reduce((a,v)=>a+v.forceN[1],0)).toBeCloseTo(q*(4+Math.sqrt(8)),6);expect(c.equilibrium.momentRelative).toBeLessThan(1e-8);
 }
 expect(()=>solveNonlinearPipeStressTs({...s,supports:s.supports.slice(0,-1)})).toThrow(/singular|rejected|residual|rigid modes/);
 const rotation:NonlinearPipeStressSpec={...s,supports:[...s.supports.slice(0,-1),{kind:"fixed_dof",nodeIndex:1,dof:4}]};
 for(const r of [solveNonlinearPipeStressTs(rotation),await new PipeStressClient().solvePipeStressWasm(rotation)]){expect(r.caseResults![0].nodeDofs[1][4]).toBeCloseTo(0,12);expect(r.caseResults![0].supportReactions[5].status).toBe("FIXED_DOF");}
});
it("retains rigid-body virtual work and exact noncoincident port-force recovery with the new normal path",async()=>{
 const s:NonlinearPipeStressSpec={...base,nodesM:[[0,0,0],[2,0,0],[3,0,0]],rigidBodies:[{id:"R",startNode:1,endNode:2,massKg:30,cogM:[2.5,0,0],zeroThermalStrainReviewed:true,evidenceRef:"Fabricated reference body"}],supports:[{kind:"anchor",nodeIndex:0},{kind:"normal_constraint",nodeIndex:2,direction:[0,1,0],gapM:0,bilateral:false,frictionMu:0}]};
 const a=solveNonlinearPipeStressTs(s),b=await new PipeStressClient().solvePipeStressWasm(s);
 for(const r of [a,b]){const c=r.caseResults![0];expect(c.nodeDofs[2][1]).toBeCloseTo(0,12);expect(c.supportReactions.reduce((a,v)=>a+v.forceN[1],0)).toBeCloseTo(q*L+30*9.80665,6);expect(c.rigidBodyPortLoads?.[0].forceRelative).toBeLessThan(1e-8);}
 a.caseResults![0].supportReactions.forEach((v,i)=>expect(b.caseResults![0].supportReactions[i].forceN[1]).toBeCloseTo(v.forceN[1],6));
});
