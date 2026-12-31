import {readFileSync} from "node:fs";
import {describe,it,expect,beforeAll} from "vitest";
import type {NonlinearPipeStressSpec} from "@g3d/core-contracts";
import {PipeStressClient,solveNonlinearPipeStressTs} from "@g3d/solver-fea";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
const client=new PipeStressClient();
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
const L=8,ro=.2191/2,ri=ro-.00818,E=200e9,metal=7850,A=Math.PI*(ro**2-ri**2),Af=Math.PI*ri**2,I=Math.PI*(ro**4-ri**4)/4;
const frequency=(density:number,beta:number)=>beta**2/(2*Math.PI*L**2)*Math.sqrt(E*I/(metal*A+density*Af));
function pipe(n:number,density:number):NonlinearPipeStressSpec{return {nodesM:Array.from({length:n+1},(_,i)=>[L*i/n,0,0]),elements:Array.from({length:n},(_,i)=>({id:`member-${i}`,startNode:i,endNode:i+1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",pressurePa:0,deltaTempC:0,fluidDensityKgM3:density,insulationMassKgM:0,corrosionAllowanceMm:0})),supports:[{kind:"anchor",nodeIndex:0}],youngsModulusPa:E,poissonsRatio:.3,metalDensityKgM3:metal,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,numModes:4};}
const err=(a:number,b:number)=>100*Math.abs(a-b)/Math.abs(b);
describe("CA-EI01 straight-pipe wet and dry modal witnesses",()=>{
 it("matches classical cantilever frequencies, degenerate transverse pairs, mass shift across 1/4/8/16 elements",async()=>{
  const rows=[];
  for(const n of [1,4,8,16]){
   const cases=[];
   for(const rho of [0,1000]){
    const spec=pipe(n,rho),t=solveNonlinearPipeStressTs(spec),w=await client.solvePipeStressWasm(spec);
    const ref1=frequency(rho,1.875104068711961),ref2=frequency(rho,4.694091132974175);
    expect(t.susConverged&&w.susConverged).toBe(true);expect(t.modalStatus).toBeUndefined();expect(w.modalStatus).toBeUndefined();
    for(const modes of [t.coldModesHz,w.coldModesHz,w.hotOperatingModesHz]){
     expect(modes.length).toBeGreaterThanOrEqual(2);expect(err(modes[0],ref1)).toBeLessThan(5);expect(err(modes[1],ref1)).toBeLessThan(5);
     if(n>=4){expect(err(modes[2],ref2)).toBeLessThan(5);expect(err(modes[3],ref2)).toBeLessThan(5);}
    }
    const wt=(metal*A+rho*Af)*L*9.80665;
    expect(err(Math.abs(w.supportReactions[0].opeReactionN[1]),wt)).toBeLessThan(.01);
    expect(err(t.coldModesHz[0],w.coldModesHz[0])).toBeLessThan(1);
    cases.push(w.coldModesHz[0]);rows.push({n,rho,ref1,ref2,ts:t.coldModesHz,wasm:w.coldModesHz,massKg:(metal*A+rho*Af)*L});
   }
   expect(err(cases[1]/cases[0],Math.sqrt(metal*A/(metal*A+1000*Af)))).toBeLessThan(1);
  }
  console.info("CA-EI01 modal",JSON.stringify(rows));
 });
});
