import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
import {FluidDynamicsEngine} from "@g3d/solver-fea";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";
import {SLUG_PACKET_SHA,validateSlugPacket,slugSpec,waspRows,h02Row,runElbow,elbowBore,slugBore,WASP_ID,compareElbow,type SlugPacket} from "../src/ui/piping/slugBenchmark";
const raw=readFileSync(resolve(__dirname,"../public/benchmarks/slug/slug-replay.json")),p=validateSlugPacket(JSON.parse(raw.toString()) as SlugPacket);
describe("Frozen real slug receipts and separate signed prescribed elbow",()=>{
 it("verifies frozen packet and all six exact 17-file CFD decks, retains source windows and missing stations",()=>{
  expect(createHash("sha256").update(raw).digest("hex")).toBe(SLUG_PACKET_SHA);
  for(const c of p.cases){
   const b=generateOpenFoamCaseBundle(slugSpec(c));expect(b.files).toHaveLength(17);for(const f of b.files)expect(createHash("sha256").update(f.content).digest("hex"),c.tag+"/"+f.path).toBe(c.deck[f.path]);
   if(c.family==="wasp")for(const t of ["0.7","0.8","0.9"]){const r=waspRows(c,t);expect(r[2].qualifiedWindowS).toBeCloseTo(5.866692058655494,12);expect(r[3].qualifiedWindowS).toBeCloseTo(5.723862121500667,12);expect(r[6].qualifiedCount).toBeNull();expect(r[6].qualifiedHz).toBeNull();expect(r[3].publishedApproxHz).toBe(.55);}
   else for(const t of ["0.8","0.85","0.9"]){const r=h02Row(c,t);expect(r.speedQualifiedEvents).toBe(0);expect(r.meanTransitLengthProxyOverD).toBeNull();expect(r.publishedApproxHz).toBe(.671841);}
  }
  const seeded=p.cases.find(c=>c.family==="wasp"&&c.tag==="fine_seed");if(!seeded||seeded.family!=="wasp")throw Error("Missing seed sensitivity");const r=waspRows(seeded,"0.7");expect(r[3].rawCount).toBe(3);expect(r[3].qualifiedCount).toBe(2);expect(r[3].qualifiedHz).toBeCloseTo(.34941442640404574,13);
  const bad=structuredClone(seeded);bad.result.stationResults[3].velocityDiscrimination!["0.7"].frequencyHz=2/6;expect(()=>waspRows(bad,"0.7")).toThrow(/denominator/);
  const last=structuredClone(seeded);last.result.stationResults[6].qualifiedFastFrontEvents=0;expect(()=>waspRows(last,"0.7")).toThrow(/denominator/);
  expect(Math.max(...slugBore(WASP_ID,true).nodeCoordsF32.filter((_,i)=>i%3===0))).toBe(37);
  expect(Math.max(...slugBore(WASP_ID).nodeCoordsF32.filter((_,i)=>i%3===0))).toBe(8);
 });
 it("fresh long/short signed reaction and impulse, both directions, no fabricated FEA",()=>{
  const engine=new FluidDynamicsEngine();
  for(const length of [.1,.4])for(const rot of [false,true]){
   const a=runElbow(engine,length,rot);console.log(length,rot,a.maxForceErrorN,a.maxExcess,a.impulse,a.impulseErrorPct);expect(a.passed).toBe(true);expect(a.maxWet).toBeCloseTo(Math.min(length,Math.PI*.2/2),12);
   if(length===.1){expect(a.maxExcess).toBeCloseTo(15.389400725088148,8);expect(a.referenceImpulse[0]).toBeCloseTo(1.5550883635269477,8);}
   expect(a.result.status).toBe("HOLD_TOTAL_FORCE_AND_STRUCTURAL_TRANSFER");expect(()=>compareElbow({...a.spec,plugLengthM:.2},a.result)).toThrow();
   const m=elbowBore(rot);expect(m.nodeCoordsF32.length).toBe(33*32*3);
  }
 });
});
