import {readFileSync} from "node:fs";
import {describe,it,expect,beforeAll} from "vitest";
import type {NonlinearPipeStressSpec,SurgeNetworkSpec,Vec3} from "@g3d/core-contracts";
import {createSurgePressureHistoryReceipt,solveSurgePressureHistoryTs,deriveClosedCapSurgeHistory} from "@g3d/solver-fea";
import {runSurgeNetworkWasmBridge} from "../../../packages/solver-fea/src/surgeNetworkWasmAdapter";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
function fixture(step=100000,axis:Vec3=[1,0,0]){
 const p=axis.map(v=>v*100) as Vec3;
 const source:SurgeNetworkSpec={fluidDensityKgM3:1000,fluidBulkModulusPa:2.15e9,pipeYoungsModulusPa:200e9,vaporPressurePa:2339,initialRefPressurePa:1e6,simulationTimeS:.28,minReachesShortestPipe:20,enableDvcm:false,nodes:[{id:"reservoir",positionM:[0,0,0],kind:"reservoir",reservoirPressurePa:1e6,reservoirStepPressurePa:step},{id:"cap",positionM:p,kind:"dead_end"}],pipes:[{id:"main",startNode:0,endNode:1,innerDiameterMm:100,wallThicknessMm:7,initialFlowM3s:0,darcyFriction:0,waveSpeedOverrideMs:1000}]};
 const target:Pick<NonlinearPipeStressSpec,"nodesM"|"elements"|"reviewedSource">={nodesM:[[0,0,0],p],elements:[{id:"main",startNode:0,endNode:1,outerDiameterMm:114,wallThicknessMm:7,fittingKind:"straight",pressurePa:0,deltaTempC:0,fluidDensityKgM3:1000}],reviewedSource:{networkId:"surge-benchmark",nodeIds:["reservoir","cap"],supportRecordIds:[]}};
 return {source,target,binding:{nodeId:"cap",memberId:"main",physicalClosedCap:true as const,evidenceRef:"synthetic physically closed terminal"}};
}
describe("CA-EI06 synchronous incremental blind-cap pressure force",()=>{
 it("actual TS and historical Rust WASM step reflection, signed forces and reversal",async()=>{
  const results=[];for(const [dp,axis] of [[100000,[1,0,0]],[-100000,[-1,0,0]],[100000,[0,0,1]]] as [number,Vec3][]){
   const x=fixture(dp,axis),t=solveSurgePressureHistoryTs(x.source),w=createSurgePressureHistoryReceipt(x.source,await runSurgeNetworkWasmBridge(x.source,wasm),"Rust WASM");
   for(const pressure of [t,w]){const r=deriveClosedCapSurgeHistory(x.source,pressure,x.target,x.binding),a=r.history.find(s=>Math.abs(s.timeS-.05)<1e-8)!,b=r.history.find(s=>Math.abs(s.timeS-.15)<1e-8)!;
    expect(a.deltaPressurePa).toBeCloseTo(0,4);expect(b.deltaPressurePa).toBeCloseTo(2*dp,4);axis.forEach((v,i)=>expect(b.forceN[i]).toBeCloseTo(v*2*dp*Math.PI*.1**2/4,5));
    expect(r.history[0].forceN.map(Math.abs)).toEqual([0,0,0]);results.push({dp,axis,runtime:pressure.runtime,dt:r.dtS,first:a,reflected:b});}
  }console.info("CA-EI06 cap step",JSON.stringify(results));
 });
 it("refuses stale source, decimated timeline, nearest nodes and unsupported cavitation",()=>{
  const x=fixture(),r=solveSurgePressureHistoryTs(x.source);expect(()=>deriveClosedCapSurgeHistory({...x.source,fluidDensityKgM3:999},r,x.target,x.binding)).toThrow(/Stale/);
  expect(()=>deriveClosedCapSurgeHistory(x.source,{...r,result:{...r.result,history:r.result.history.slice(1)}},x.target,x.binding)).toThrow(/non-decimated/);
  expect(()=>deriveClosedCapSurgeHistory(x.source,r,{...x.target,nodesM:[[0,0,0],[100.1,0,0]]},x.binding)).toThrow(/coordinates/);
  expect(()=>deriveClosedCapSurgeHistory(x.source,{...r,result:{...r.result,cavitationOccurred:true}},x.target,x.binding)).toThrow(/Intact-liquid/);
 });
});
