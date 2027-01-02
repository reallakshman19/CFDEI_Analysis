import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";import {resolve} from "node:path";
import {EmpiricalEngine} from "@g3d/ei-empirical";
import {CoherentPipeStressClient} from "@g3d/solver-fea";
import {OpenFoamCaseExporter} from "@g3d/exporter-cfd";
import {benchmarkRegistry,benchmarkCapabilities,checkEmpiricalBenchmark} from "../src/ui/piping/benchmarkStudies";
import {FIT_PSD_ID,FIP_CAP_ID,FIT_ROUND_ID,empiricalTube,tubeOverlay,solveFitPsd,solveFipCap,fitReferenceMpa,FIT_FIP_MESHES} from "../src/ui/piping/fitFipBenchmarks";
import {FIT_ROUND_SOURCE,roundPipeReplay,roundPipeDeck,type RoundPacket} from "../src/ui/piping/fitRoundPipeBenchmark";
import {decodeFrozen} from "../src/ui/piping/caG05Benchmark";
const engine=new EmpiricalEngine(),entries=benchmarkRegistry(engine),beam=new CoherentPipeStressClient();
describe("FIT/FIP source geometry plus physical controls",()=>{
 it("all 25 source spans/bores are separately loadable without invented supports or source forces",()=>{
  const emp=entries.filter(e=>e.empirical&&["FIT","FIP"].includes(e.mechanism));expect(emp).toHaveLength(25);
  for(const e of emp){const c=e.empirical!,t=empiricalTube(c,engine),m=tubeOverlay(t);expect(benchmarkCapabilities(e)).toMatchObject({geometry:"READY",cfd:"SOURCE_REQUIRED",fea:"SOURCE_REQUIRED",coupled:"SOURCE_REQUIRED"});expect(checkEmpiricalBenchmark(engine,c).status).toBe("PASS");expect(Math.max(...m.nodeCoordsF32.filter((_,i)=>i%3===0))).toBeCloseTo(t.lengthM,5);if(e.mechanism==="FIP")expect(t.kind).toBe("BORE_ONLY");}
  const us=emp.find(e=>e.id==="FIT-HAND-GAS-UNIT-INVARIANCE-005")!,si=emp.find(e=>e.id==="FIT-HAND-GAS-MEDIUM-STIFF-002")!;
  expect(empiricalTube(us.empirical!,engine).outerDiameterM).toBeCloseTo(empiricalTube(si.empirical!,engine).outerDiameterM,12);
  expect(empiricalTube(us.empirical!,engine).lengthM).toBeCloseTo(8,12);
  expect(()=>empiricalTube({...si.empirical!,inputs:{...si.empirical!.inputs,id_m:1}},engine)).toThrow("conflict");
 });
 it("solves exact synthetic FIT CSD and FIP pressure/force/displacement on three meshes",()=>{
  expect(fitReferenceMpa).toBeCloseTo(4.888747336309816,10);
  for(const n of FIT_FIP_MESHES){const a=solveFitPsd(beam,n),b=solveFipCap(beam,n);console.log(n,a.checks,b.checks);expect(a.passed).toBe(true);expect(b.passed).toBe(true);}
  expect(benchmarkCapabilities(entries.find(e=>e.id===FIT_PSD_ID)!).cfd).toBe("SOURCE_REQUIRED");expect(benchmarkCapabilities(entries.find(e=>e.id===FIP_CAP_ID)!).cfd).toBe("SOURCE_REQUIRED");expect(benchmarkCapabilities(entries.find(e=>e.id===FIT_ROUND_ID)!).fea).toBe("NOT_APPLICABLE");
 });
 it("recomputes signed and independent Hagen Poiseuille from actual archived raw cell and patch values, exports three exact decks",async()=>{
  const p=await decodeFrozen<RoundPacket>(readFileSync(resolve(import.meta.dirname,"../public/benchmarks/fit-fip/round-pipe.bin")),FIT_ROUND_SOURCE.packetSha256),r=roundPipeReplay(p);
  expect(r.status).toBe("PASS");expect(r.rows.map(x=>x.cells)).toEqual([640,1280,1920]);
  expect(r.rows[2].profileRmsPct).toBeCloseTo(.5248608666231844,10);expect(r.rows[2].errors[4]).toBeCloseTo(.39628688426046893,10);
  for(const n of [16,32,48])expect((await roundPipeDeck(new OpenFoamCaseExporter(),p,n)).length).toBeGreaterThan(0);
  const bad=structuredClone(p);bad.cases[0].outlet=bad.cases[0].outlet.map(x=>-x);expect(roundPipeReplay(bad).status).toBe("FAIL");
 });
});
