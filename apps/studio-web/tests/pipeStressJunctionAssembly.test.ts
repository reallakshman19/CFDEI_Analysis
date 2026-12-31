import {readFileSync} from "node:fs";
import {beforeAll,describe,it,expect} from "vitest";
import type {NonlinearPipeStressSpec} from "@g3d/core-contracts";
import {solveNonlinearPipeStressTs,PipeStressClient} from "@g3d/solver-fea";
import {preparePipeJunction} from "../../../packages/solver-fea/src/pipeStressJunction";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
const k=[2e6,3e6,4e6,5e5,6e5,7e5],K=k.map((v,i)=>k.map((_,j)=>i===j?v:0));
const spec:NonlinearPipeStressSpec={nodesM:[[0,0,0],[0,0,0],[2,0,0]],elements:[{id:"E1",startNode:1,endNode:2,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",pressurePa:0,deltaTempC:100,fluidDensityKgM3:0,insulationMassKgM:0}],junctions:[{id:"J1",startNode:0,endNode:1,axis:[1,0,0],planeNormal:[0,0,1],stiffness:K,evidenceRef:"Independent spring control"}],supports:[{kind:"anchor",nodeIndex:0}],occasionalForces:[{nodeIndex:2,forceN:[1000,0,0]}],youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,numModes:2};
describe("explicit coincident physical six-DOF junction",()=>{
 it("matches analytical series axial compliance, signed force and gravity rotation",async()=>{
  const A=Math.PI/4*(.2191**2-(.2191-2*.00818)**2),w=7850*A*9.80665;
  const a=solveNonlinearPipeStressTs(spec),b=await new PipeStressClient().solvePipeStressWasm(spec);
  for(const r of [a,b]){
    const s=r.caseResults![0],o=r.caseResults![1],c=r.caseResults![2],j=c.junctionResults![0],sj=s.junctionResults![0];
    expect(c.nodeDofs[2][0]).toBeCloseTo(1000/k[0]+1000*2/(200e9*A),11);
    expect(j.localWrench[0]).toBeCloseTo(1000,7);
    expect(sj.localWrench[1]).toBeCloseTo(-2*w,7);expect(sj.localWrench[5]).toBeCloseTo(-2*w,7);
    expect(s.nodeDofs[1][5]).toBeCloseTo(-2*w/k[5],11);
    expect(o.nodeDofs[2][0]-s.nodeDofs[2][0]).toBeCloseTo(.0024,10);
    expect(j.energyNm).toBeCloseTo(j.relativeLocalDof.reduce((s,v,i)=>s+v*j.localWrench[i],0)/2,12);
    expect(r.modalStatus).toContain("HOLD");expect(r.elementStresses.map(x=>x.elementId)).toEqual(["E1"]);
  }
  a.caseResults!.forEach((c,i)=>c.nodeDofs.flat().forEach((v,j)=>expect(b.caseResults![i].nodeDofs.flat()[j]).toBeCloseTo(v,9)));
 });
 it("preserves rotated local axes and symmetric positive-semidefinite coupling; rejects invalid laws",()=>{
  const m=structuredClone(K);m[0][5]=m[5][0]=1e5;const j={...spec.junctions![0],axis:[0,1,0] as [number,number,number],stiffness:m};
  const prep=preparePipeJunction(j,spec.nodesM),u=new Float64Array(18);u[7]=.001;u[11]=.002;
  const result=prep.recover(u);expect(result.relativeLocalDof[0]).toBeCloseTo(.001,12);expect(result.localWrench[0]).toBeCloseTo(2200,8);expect(result.localWrench[5]).toBeCloseTo(1500,8);
  const bad=structuredClone(m);bad[0][5]=bad[5][0]=1e8;expect(()=>preparePipeJunction({...j,stiffness:bad},spec.nodesM)).toThrow(/positive semidefinite/);
 });
 it("refuses pressure ownership, missing evidence and noncoincident endpoints",async()=>{
  const variants=[{...spec,elements:[{...spec.elements[0],pressurePa:1e6}]},{...spec,junctions:[{...spec.junctions![0],evidenceRef:""}]},{...spec,junctions:[{...spec.junctions![0],endNode:2}]}];
  for(const bad of variants){expect(()=>solveNonlinearPipeStressTs(bad)).toThrow(/junction/i);await expect(new PipeStressClient().solvePipeStressWasm(bad)).rejects.toThrow(/junction/i);}
 });
});
