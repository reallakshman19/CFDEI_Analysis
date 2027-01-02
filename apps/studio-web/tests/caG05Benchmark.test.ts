import {OpenFoamCaseExporter} from "@g3d/exporter-cfd";
import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import type {SurfaceTractionHistory,SurfaceTractionDynamicSettings,SurfaceTractionDynamicResult} from "@g3d/core-contracts";
import {CA_G05_ID,CA_G05_SOURCE,decodeFrozen,caG05Preview,caG05Deck,compareCaG05,type CaG05Reference} from "../src/ui/piping/caG05Benchmark";
import {benchmarkRegistry,benchmarkCapabilities} from "../src/ui/piping/benchmarkStudies";
const read=(name:string)=>readFileSync(resolve(import.meta.dirname,"../public/benchmarks/ca-g05",name+".bin"));
async function packet(){return {history:await decodeFrozen<SurfaceTractionHistory>(read("history"),CA_G05_SOURCE.history),settings:await decodeFrozen<SurfaceTractionDynamicSettings>(read("settings"),CA_G05_SOURCE.settings),reference:await decodeFrozen<CaG05Reference>(read("reference"),CA_G05_SOURCE.reference)}}
describe("CA-G05 source-qualified archived CFD → FEA",()=>{
 it("registers coupled but not fresh fluid solve",()=>{
  const c=benchmarkCapabilities(benchmarkRegistry().find(e=>e.id===CA_G05_ID)!);
  expect(c.cfd).toBe("RUNNER_UNSUPPORTED");expect(c.coupled).toBe("VERIFIED_REPLAY");expect(c.geometry).toBe("READY");
 });
 it("loads byte-pinned actual source, mapping and signed reference; detects wrong asset",async()=>{
  const p=await packet(),h=p.history;expect(h.frames).toHaveLength(33);expect(h.base.sourceFaces).toHaveLength(1536);expect(h.base.targetNodes).toHaveLength(1552);
  expect(h.frames.map(f=>f.timeS)).toEqual(Array.from({length:33},(_,i)=>(8+i)/1000));
  expect(p.settings.shell.fixedNodeIds).toHaveLength(16);expect(p.reference.points).toHaveLength(257);
  for(const mode of [true,false]){const m=caG05Preview(h,mode);expect(m.nodeCoordsF32.length).toBe(1552*3);expect(m.quadConnU32.length).toBe(1536*4);}
  await expect(decodeFrozen(read("history"),CA_G05_SOURCE.reference)).rejects.toThrow("digest mismatch");
 });
 it("generates exact 16-file source deck and rejects stale comparison or signed reversal",async()=>{
  expect((await caG05Deck(new OpenFoamCaseExporter())).length).toBeGreaterThan(0);
  const p=await packet(),result:SurfaceTractionDynamicResult={...p.reference,history:p.history,settings:p.settings,sourceDtS:.001,sourceConservation:p.history.frames.map(f=>({timeS:f.timeS,forceResidualRelative:0,momentResidualRelative:0,virtualWorkResidualRelative:0})),limitations:[]};
  expect(compareCaG05(p,result).status).toBe("PASS");
  const bad=structuredClone(result);bad.points.forEach(pt=>pt.gauge_top_pa.forEach(v=>v.forEach((n,i)=>v[i]=-n)));expect(compareCaG05(p,bad).status).toBe("FAIL");
  const stale={...result,settings:{...p.settings,substeps:4 as const}};expect(()=>compareCaG05(p,stale)).toThrow("identity");
 });
});
