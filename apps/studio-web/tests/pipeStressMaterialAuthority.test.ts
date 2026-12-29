import {readFileSync} from "node:fs";import {beforeAll,describe,it,expect} from "vitest";
import type {NonlinearPipeStressSpec} from "@g3d/core-contracts";
import {solveNonlinearPipeStressTs,PipeStressClient} from "@g3d/solver-fea";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
const mat={youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6};
const el={outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight" as const,pressurePa:0,deltaTempC:100,fluidDensityKgM3:0,insulationMassKgM:0};
const spec:NonlinearPipeStressSpec={...mat,nodesM:[[0,0,0],[2,0,0],[5,0,0]],elements:[{...el,id:"M1",startNode:0,endNode:1},{...el,id:"M2",startNode:1,endNode:2}],supports:[{kind:"anchor",nodeIndex:0}],occasionalForces:[{nodeIndex:2,forceN:[1000,0,0]}],materialByElement:{M1:mat,M2:{...mat,youngsModulusPa:100e9,thermalAlphaPerK:18e-6,allowableShPa:100e6}},numModes:2};
describe("per member material authority",()=>{
 it("matches exact series axial compliance and separate thermal expansion and allowables",async()=>{
  const a=Math.PI/4*(.2191**2-(.2191-2*.00818)**2),expected=1000/a*(2/200e9+3/100e9),thermal=100*(2*12e-6+3*18e-6);
  const ts=solveNonlinearPipeStressTs(spec),rust=await new PipeStressClient().solvePipeStressWasm(spec);
  for(const r of [ts,rust]){
    const c=r.caseResults!.find(x=>x.caseId==="OCC")!,o=r.caseResults!.find(x=>x.caseId==="OPE")!;
    expect(c.nodeDofs[2][0]).toBeCloseTo(expected,11);expect(o.nodeDofs[2][0]).toBeCloseTo(thermal,10);
    expect(r.elementStresses[0].susAllowableMpa).toBe(138);expect(r.elementStresses[1].susAllowableMpa).toBe(100);
  }
 });
 it("refuses incomplete reviewed materials",async()=>{
  const invalid={...spec,materialByElement:{M1:mat}};
  expect(()=>solveNonlinearPipeStressTs(invalid)).toThrow(/per-member material/);
  await expect(new PipeStressClient().solvePipeStressWasm(invalid)).rejects.toThrow(/per-member material/);
 });
});
