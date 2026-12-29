import { readFileSync } from "node:fs";
import { describe, it, expect, beforeAll } from "vitest";
import type { NonlinearPipeStressSpec } from "@g3d/core-contracts";
import { PipeStressClient, solveNonlinearPipeStressTs } from "@g3d/solver-fea";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
const client=new PipeStressClient();
beforeAll(async()=>{ await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))}); });
const spec: NonlinearPipeStressSpec = {
  nodesM:[[0,0,0],[8,0,0]],
  elements:[{id:"oracle",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0}],
  supports:[{kind:"anchor",nodeIndex:0}], youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,numModes:2
};
describe("actual candidate Rust WASM — exact client serialization and gravity recovery",()=>{
  it("independently recovers cantilever and fixed-fixed bending, refuses false PASS",async()=>{
    const r=await client.solvePipeStressWasm(spec);
    expect(r.supportReactions[0].opeMomentNm[2]).toBeCloseTo(13352.458894444242,6);
    expect(r.elementStresses[0].susStressMpa).toBeCloseTo(48.456766569499216,7);
    const fixed=await client.solvePipeStressWasm({...spec,allowableScPa:1e6,allowableShPa:1e6,supports:[...spec.supports,{kind:"anchor",nodeIndex:1}]});
    expect(fixed.elementStresses[0].susStressMpa).toBeCloseTo(8.076127761583203,7);
    expect(fixed.passesB313).toBe(false);
    const ro=.2191/2,ri=ro-.00818,L=8,w=7850*Math.PI*(ro*ro-ri*ri)*9.80665,I=Math.PI/4*(ro**4-ri**4);
    const refCant=w*L**2/2/(I/ro)/1e6,refFixed=w*L**2/12/(I/ro)/1e6;
    const tsCant=solveNonlinearPipeStressTs(spec).elementStresses[0].susStressMpa;
    const tsFixed=solveNonlinearPipeStressTs({...spec,allowableScPa:1e6,allowableShPa:1e6,supports:[...spec.supports,{kind:"anchor",nodeIndex:1}]}).elementStresses[0].susStressMpa;
    console.info("CA-B03/B04",JSON.stringify({refCant,refFixed,tsCant,tsFixed,wasmCant:r.elementStresses[0].susStressMpa,wasmFixed:fixed.elementStresses[0].susStressMpa,fixedFalsePass:fixed.passesB313}));
  });
  it("preserves branch OD/wall through the real WASM adapter",async()=>{
    const tee={...spec,elements:[{...spec.elements[0],fittingKind:"unreinforced_tee" as const,branchOdMm:88.9,branchWallMm:5.49}]};
    const ts=solveNonlinearPipeStressTs(tee), rust=await client.solvePipeStressWasm(tee);
    expect(ts.elementStresses[0].flexibilityK).toBeCloseTo(4.888159162711177,8);
    expect(rust.elementStresses[0].flexibilityK).toBeCloseTo(ts.elementStresses[0].flexibilityK,8);
    expect(rust.maxOpeDispMm).toBeCloseTo(ts.maxOpeDispMm,7);
    expect(rust.elementStresses[0].susStressMpa).toBeCloseTo(ts.elementStresses[0].susStressMpa,7);
    console.info("CA-B05 parity only",JSON.stringify({tsK:ts.elementStresses[0].flexibilityK,wasmK:rust.elementStresses[0].flexibilityK,tsDispMm:ts.maxOpeDispMm,wasmDispMm:rust.maxOpeDispMm}));
  });
  it("replays staged friction and matches all signed accepted case vectors",async()=>{
    const q={...spec,elements:[{...spec.elements[0],deltaTempC:200,fluidDensityKgM3:1000}],supports:[...spec.supports,{kind:"rest_y" as const,nodeIndex:1,gapM:0,frictionMu:.3,stiffnessNm:1e9}]};
    const ts=solveNonlinearPipeStressTs(q),rust=await client.solvePipeStressWasm(q);
    expect(ts.caseHistory!.filter(x=>x.accepted).length).toBeGreaterThanOrEqual(24);
    expect(rust.caseHistory!.filter(x=>x.accepted).length).toBeGreaterThanOrEqual(24);
    for(const name of ["SUS","OPE","OCC"]){
      const a=ts.caseResults!.find(c=>c.caseId===name)!,b=rust.caseResults!.find(c=>c.caseId===name)!;
      expect(b.equilibrium.forceRelative).toBeLessThanOrEqual(1e-6);expect(b.equilibrium.momentRelative).toBeLessThanOrEqual(1e-6);
      a.nodeDofs.flat().forEach((v,i)=>expect(b.nodeDofs.flat()[i]).toBeCloseTo(v,8));
      a.supportReactions.forEach((v,i)=>{v.forceN.forEach((n,j)=>expect(b.supportReactions[i].forceN[j]).toBeCloseTo(n,4));v.momentNm.forEach((n,j)=>expect(b.supportReactions[i].momentNm[j]).toBeCloseTo(n,4));});
      a.memberEndForces.forEach((v,i)=>v.localEndForces.forEach((n,j)=>expect(b.memberEndForces[i].localEndForces[j]).toBeCloseTo(n,4)));
    }
  });
  it("rejects topology and invalid inputs before invoking WASM",async()=>{
    await expect(client.solvePipeStressWasm({...spec,nodesM:[...spec.nodesM,[1,1,1]]})).rejects.toThrow(/isolated/);
    await expect(client.solvePipeStressWasm({...spec,supports:[]})).rejects.toThrow(/unanchored/);
  });
});
