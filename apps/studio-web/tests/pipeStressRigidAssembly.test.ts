import { readFileSync } from "node:fs";
import { beforeAll, describe, it, expect } from "vitest";
import type { NonlinearPipeStressSpec } from "@g3d/core-contracts";
import { solveNonlinearPipeStressTs,PipeStressClient } from "@g3d/solver-fea";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
const spec:NonlinearPipeStressSpec={nodesM:[[0,0,0],[2,0,0],[3,0,1]],elements:[{id:"E1",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",pressurePa:0,deltaTempC:100,fluidDensityKgM3:0,insulationMassKgM:0}],rigidBodies:[{id:"V1",startNode:1,endNode:2,massKg:30,cogM:[2.4,.2,.6],zeroThermalStrainReviewed:true}],supports:[{kind:"anchor",nodeIndex:0}],occasionalForces:[{nodeIndex:2,forceN:[0,-100,0]}],youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,numModes:2};
describe("exact rigid-body link in global pipe assembly",()=>{
 it("matches analytical root force and moment, rigid port motion, thermal translation and OCC slave loading",async()=>{
  const area=Math.PI/4*(.2191**2-(.2191-2*.00818)**2),w=7850*area*9.80665,W=30*9.80665;
  const ts=solveNonlinearPipeStressTs(spec),rust=await new PipeStressClient().solvePipeStressWasm(spec);
  for(const r of [ts,rust]){
   const s=r.caseResults!.find(x=>x.caseId==="SUS")!,o=r.caseResults!.find(x=>x.caseId==="OPE")!,c=r.caseResults!.find(x=>x.caseId==="OCC")!;
   expect(s.supportReactions[0].forceN[1]).toBeCloseTo(2*w+W,7);
   expect(s.supportReactions[0].momentNm[0]).toBeCloseTo(-.6*W,7);
   expect(s.supportReactions[0].momentNm[2]).toBeCloseTo(2*w+2.4*W,7);
   expect(c.supportReactions[0].forceN[1]-s.supportReactions[0].forceN[1]).toBeCloseTo(100,7);
   expect(c.supportReactions[0].momentNm[0]-s.supportReactions[0].momentNm[0]).toBeCloseTo(-100,7);
   expect(c.supportReactions[0].momentNm[2]-s.supportReactions[0].momentNm[2]).toBeCloseTo(300,7);
   for(const ca of [s,o,c]){
    const a=ca.nodeDofs[1],b=ca.nodeDofs[2],expected=[a[0]+a[4],a[1]+a[5]-a[3],a[2]-a[4],a[3],a[4],a[5]];
    expected.forEach((x,i)=>expect(b[i]).toBeCloseTo(x,12));
    expect(ca.equilibrium.forceRelative).toBeLessThan(1e-8);expect(ca.equilibrium.momentRelative).toBeLessThan(1e-8);
   }
   expect(o.nodeDofs[2][0]-s.nodeDofs[2][0]).toBeCloseTo(.0024,10);
   const sr=s.rigidBodyPortLoads![0],cr=c.rigidBodyPortLoads![0];
   expect(sr.bodyId).toBe("V1");expect(sr.start.forceN[1]).toBeCloseTo(W,7);expect(sr.start.momentNm[0]).toBeCloseTo(-.6*W,7);expect(sr.start.momentNm[2]).toBeCloseTo(.4*W,7);
   expect(Math.hypot(...sr.end.forceN)).toBeLessThan(1e-8);expect(cr.end.forceN[1]).toBeCloseTo(-100,7);
   expect(cr.start.forceN[1]).toBeCloseTo(W+100,7);expect(cr.start.momentNm[0]).toBeCloseTo(-.6*W-100,7);expect(cr.start.momentNm[2]).toBeCloseTo(.4*W+100,7);
   expect(cr.forceRelative).toBeLessThan(1e-8);expect(cr.momentRelative).toBeLessThan(1e-8);
   expect(r.elementStresses.map(x=>x.elementId)).toEqual(["E1"]);expect(r.modalStatus).toContain("HOLD");
  }
  ts.caseResults!.forEach((c,k)=>c.nodeDofs.flat().forEach((v,i)=>expect(rust.caseResults![k].nodeDofs.flat()[i]).toBeCloseTo(v,10)));
 });
 it("projects offset support tangents and uses actual anchored port rather than arbitrary root",async()=>{
  const rest={...spec,supports:[...spec.supports,{kind:"rest_y" as const,nodeIndex:2,gapM:0,frictionMu:0,stiffnessNm:1e7}]};
  const anchored={...spec,supports:[{kind:"anchor" as const,nodeIndex:2}]};
  for(const model of [rest,anchored]){
    const a=solveNonlinearPipeStressTs(model),b=await new PipeStressClient().solvePipeStressWasm(model);
    for(const r of [a,b]){
      expect(r.caseResults![0].equilibrium.forceRelative).toBeLessThan(1e-8);
      expect(r.caseResults![0].equilibrium.momentRelative).toBeLessThan(1e-8);
      if(model===rest)expect(r.caseResults![0].supportReactions[1].forceN[1]).toBeGreaterThan(0);
      else{
        expect(r.caseResults![0].nodeDofs[2]).toEqual([0,0,0,0,0,0]);
        expect(r.caseResults![0].nodeDofs[1]).toEqual([0,0,0,0,0,0]);
      }
    }
    a.caseResults!.forEach((c,k)=>c.nodeDofs.flat().forEach((v,i)=>expect(b.caseResults![k].nodeDofs.flat()[i]).toBeCloseTo(v,9)));
  }
 });
 it("refuses duplicate anchors on one body, unresolved pressure or thermal authority",async()=>{
  for(const [s,error] of [[{...spec,supports:[...spec.supports,{kind:"anchor",nodeIndex:1},{kind:"anchor",nodeIndex:2}]},/multiple anchors/],[{...spec,elements:[{...spec.elements[0],pressurePa:1e6}]},/pressure thrust ownership/],[{...spec,rigidBodies:[{...spec.rigidBodies![0],zeroThermalStrainReviewed:false}]},/unreviewed rigid body/]] as const){
   const bad=s as unknown as NonlinearPipeStressSpec;expect(()=>solveNonlinearPipeStressTs(bad)).toThrow(error);await expect(new PipeStressClient().solvePipeStressWasm(bad)).rejects.toThrow(error);
  }
 });
});
