import {beforeAll,describe,it,expect} from "vitest";import {readFileSync} from "node:fs";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
import {solveNonlinearPipeStressTs,PipeStressClient} from "@g3d/solver-fea";
import {solveExactNormalContacts,type IdealNormalContact} from "../../../packages/solver-fea/src/pipeStressIdealNormal";
import {solveCoupledIdealDisk,type CoupledDiskRow} from "../../../packages/solver-fea/src/pipeStressCoupledDisk";
import type {NonlinearPipeStressSpec} from "@g3d/core-contracts";
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
describe("ideal Coulomb contact exact source normal law",()=>{
 it("coupled disk solves against same-current-normal sensitivity, not a frozen initial limit",()=>{
  const row:CoupledDiskRow={mu:.3,bilateral:false,normalAtZero:100,normalSensitivity:[.2,0],tangentialAtZero:[1,0],tangentX:[.01,0],tangentY:[0,.01]};
  const r=solveCoupledIdealDisk([row],new Float64Array([0,0]));expect(r.force[0]).toBeCloseTo(-30/1.06,9);expect(r.force[1]).toBeCloseTo(0,12);expect(r.projectionResidualN).toBeLessThan(1e-9);
 });
 it("resolves coupled two-contact stick/slip with a manufactured independent same-normal target",()=>{
  const A=[[.01,0,.002,0],[0,.01,0,.001],[.002,0,.02,0],[0,.001,0,.02]],f=[-25,0,-10,0],v=[.1,0,0,0],dn=[.2,0,.1,0];
  const dot=(a:number[],b:number[])=>a.reduce((s,x,i)=>s+x*b[i],0);
  const rows:CoupledDiskRow[]=[{mu:.3,bilateral:false,normalAtZero:25/.3-dot(dn,f),normalSensitivity:dn,tangentialAtZero:[v[0]-dot(A[0],f),v[1]-dot(A[1],f)],tangentX:A[0],tangentY:A[1]},{mu:.3,bilateral:false,normalAtZero:100,normalSensitivity:[0,0,0,0],tangentialAtZero:[-dot(A[2],f),-dot(A[3],f)],tangentX:A[2],tangentY:A[3]}];
  const r=solveCoupledIdealDisk(rows,new Float64Array(4));f.forEach((v,i)=>expect(r.force[i]).toBeCloseTo(v,8));
 });
 it("actual active ideal contact sticks, slips, reverses and lifts using committed accepted tangent displacement",()=>{
  const k=Float64Array.from([100,0,0,0,200,0,0,0,100]),fr={mu:.3,tangents:[[[0,1] as const],[[2,1] as const]] as [[readonly [number,number]],[readonly [number,number]]],referenceM:[0,0] as [number,number],initialForceN:[0,0] as [number,number]};
  const c:IdealNormalContact={id:"rest",terms:[[1,1]],gapM:0,bilateral:false,friction:fr};
  const a=solveExactNormalContacts(3,k,Float64Array.from([10,-100,0]),[],[c]);expect(a.contacts[0].mode).toBe("STICK");expect(a.contacts[0].normalForceN).toBeCloseTo(100,10);expect(a.contacts[0].frictionN[0]).toBeCloseTo(-10,10);expect(a.linear.displacements[0]).toBeCloseTo(0,10);
  const b=solveExactNormalContacts(3,k,Float64Array.from([100,-100,0]),[],[{...c,friction:{...fr,referenceM:a.contacts[0].referenceM,initialForceN:a.contacts[0].frictionN}}],[true]);expect(b.contacts[0].mode).toBe("SLIP");expect(b.contacts[0].frictionN[0]).toBeCloseTo(-30,9);expect(b.linear.displacements[0]).toBeCloseTo(.7,10);
  const d=solveExactNormalContacts(3,k,Float64Array.from([60,-100,0]),[],[{...c,friction:{...fr,referenceM:b.contacts[0].referenceM,initialForceN:b.contacts[0].frictionN}}],[true]);expect(d.contacts[0].mode).toBe("STICK");expect(d.linear.displacements[0]).toBeCloseTo(.7,10);expect(d.contacts[0].frictionN[0]).toBeCloseTo(10,9);
  const e=solveExactNormalContacts(3,k,Float64Array.from([0,-100,0]),[],[{...c,friction:{...fr,referenceM:d.contacts[0].referenceM,initialForceN:d.contacts[0].frictionN}}],[true]);expect(e.contacts[0].mode).toBe("SLIP");expect(e.contacts[0].frictionN[0]).toBeCloseTo(30,9);expect(e.linear.displacements[0]).toBeCloseTo(.3,10);
  const o=solveExactNormalContacts(3,k,Float64Array.from([0,10,0]),[],[{...c,friction:{...fr,referenceM:e.contacts[0].referenceM,initialForceN:e.contacts[0].frictionN}}],[true]);expect(o.contacts[0].mode).toBe("OPEN");expect(o.contacts[0].frictionN).toEqual([0,0]);expect(o.contacts[0].referenceM[0]).toBeCloseTo(0,10);
 });
 it("full V1.3 inclined pipe ideal friction matches actual Rust and signed Coulomb admissibility",async()=>{
  const s:NonlinearPipeStressSpec={supportStabilityProfile:"EXACT_NORMAL_REFERENCE",referenceCase:{id:"W-FRICTION",formula:"W",authority:"OWNER_BENCHMARK_REFERENCE",evidenceRef:"Fabricated inclined member",verified:true},nodesM:[[0,0,0],[2,1,0]],elements:[{id:"P",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",deltaTempC:0,pressurePa:0,fluidDensityKgM3:0,insulationMassKgM:0}],supports:[{kind:"anchor",nodeIndex:0},{kind:"normal_constraint",nodeIndex:1,direction:[0,1,0],gapM:0,bilateral:false,frictionMu:.3}],youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6};
  for(const mu of [.3,.01]){
   const v={...s,supports:s.supports.map(c=>c.kind==="normal_constraint"?{...c,frictionMu:mu}:c)},a=solveNonlinearPipeStressTs(v),b=await new PipeStressClient().solvePipeStressWasm(v);
   for(const r of [a,b]){const c=r.caseResults![0],R=c.supportReactions[1].forceN;expect(c.equilibrium.forceRelative).toBeLessThan(1e-8);expect(c.nodeDofs[1][1]).toBeCloseTo(0,10);expect(Math.hypot(R[0],R[2])).toBeLessThanOrEqual(mu*R[1]+1e-6);expect(r.caseHistory?.filter(t=>t.accepted).length).toBeGreaterThan(1);expect(c.supportReactions[1].status).toBe(mu===.3?"STICK":"SLIDING");const receipts=r.caseHistory!.flatMap(h=>h.accepted?h.exactContacts??[]:[]);expect(receipts.length).toBe(r.caseHistory!.filter(h=>h.accepted).length);expect(receipts.every(h=>h.normalClosureResidualM<=1e-10&&h.coulombResidualN<=1e-6&&h.slipOppositionResidualN<=1e-6)).toBe(true);}
   a.caseResults![0].supportReactions.forEach((r,i)=>r.forceN.forEach((f,j)=>expect(b.caseResults![0].supportReactions[i].forceN[j]).toBeCloseTo(f,5)));
  }
 });
});
