import {describe,it,expect,beforeAll} from "vitest";
import {readFileSync} from "node:fs";
import {runSurgeNetworkWasmBridge} from "../../../packages/solver-fea/src/surgeNetworkWasmAdapter";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
import {createSurgePressureHistoryReceipt,solveSurgePressureHistoryTs,deriveClosedCapSurgeHistory,solveSurgeAxialTransientCandidate} from "@g3d/solver-fea";
import {surgeSpec,surgeReference,compareSurge,SURGE_MESHES,SURGE_STEPS} from "../src/ui/piping/surgeBenchmark";
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
describe("same-case independent surge reference",()=>{
 it("checks discrete reflection and signed modal response, with source and geometry falsifiers",async()=>{
  for(const step of SURGE_STEPS)for(const mesh of SURGE_MESHES){
   const {model,input}=surgeSpec(step,mesh),ref=surgeReference(step),sourcePressure=solveSurgePressureHistoryTs(input.source),cap=deriveClosedCapSurgeHistory(input.source,sourcePressure,model,input.binding),result=solveSurgeAxialTransientCandidate(model,cap,input.settings);
   // TS is a separate reference; compare the actual WASM source and fresh axial FE below.
   for(let i=0;i<71;i++)expect(cap.history[i].deltaPressurePa, "step "+i).toBeCloseTo(ref.pressure[i],3);
   const receipt={source:input.source,sourcePressure,cap,result};
   expect(()=>compareSurge(step,mesh,receipt)).toThrow(/runtime/);
   const wp=createSurgePressureHistoryReceipt(input.source,await runSurgeNetworkWasmBridge(input.source,wasm),"Rust WASM"),wc=deriveClosedCapSurgeHistory(input.source,wp,model,input.binding);
   const candidate={source:input.source,sourcePressure:wp,cap:wc,result:solveSurgeAxialTransientCandidate(model,wc,input.settings)};
   const row=compareSurge(step,mesh,candidate);console.log(step,mesh,row.rmsPct,row.peakPct);expect(row.passed).toBe(true);
   const bad=structuredClone(candidate);bad.cap.history[30].forceN[0]*=-1;expect(compareSurge(step,mesh,bad).passed).toBe(false);
   expect(()=>compareSurge(-step,mesh,candidate)).toThrow();
   const changed=structuredClone(candidate);changed.source.pipes[0].innerDiameterMm+=1;expect(()=>compareSurge(step,mesh,changed)).toThrow();
  }
 });
});
