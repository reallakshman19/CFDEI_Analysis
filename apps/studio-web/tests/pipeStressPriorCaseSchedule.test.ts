import {beforeAll,describe,it,expect} from "vitest";import {readFileSync} from "node:fs";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
import {solveNonlinearPipeStressTs,PipeStressClient} from "@g3d/solver-fea";
import type {NonlinearPipeStressSpec} from "@g3d/core-contracts";
beforeAll(async()=>await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))}));
const sec={outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight" as const,pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0};
const mat={youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6};
const fractions=[.1,.25,.475,.725,.975,1],reference={id:"W+H-PRIOR",formula:"W+H" as const,authority:"OWNER_BENCHMARK_REFERENCE" as const,verified:true as const,evidenceRef:"Fabricated prior case",loadFractions:fractions};
const w=7850*Math.PI/4*(.2191**2-(.2191-2*.00818)**2)*9.80665;
const base:NonlinearPipeStressSpec={...mat,nodesM:[[0,0,0],[1,0,0],[1,0,0],[2,0,0]],elements:[{...sec,id:"P1",startNode:0,endNode:1},{...sec,id:"P2",startNode:2,endNode:3}],kinematicLinks:[{id:"CNode-1",startNode:1,endNode:2,evidenceRef:"Explicit coincident zero-mass prior source tie"}],supports:[{kind:"anchor",nodeIndex:0},{kind:"spring_hanger",nodeIndex:3,coldLoadN:36,springRateNm:0}],referenceCase:reference,supportStabilityProfile:"EXACT_NORMAL_REFERENCE"};
describe("prior cold source exact load schedule and kinematic-only ties",()=>{
 it("preserves original prior load fractions, full spring preload and signed equal/opposite link load",async()=>{
  const a=solveNonlinearPipeStressTs(base),b=await new PipeStressClient().solvePipeStressWasm(base);
  for(const r of [a,b]){
   expect(r.caseHistory?.map(h=>h.fraction)).toEqual(fractions);expect(r.caseHistory!.every(h=>h.accepted)).toBe(true);
   const c=r.caseResults![0];expect(c.supportReactions[0].forceN[1]).toBeCloseTo(2*w-36,6);expect(c.supportReactions[1].forceN[1]).toBeCloseTo(36,9);
   expect(c.nodeDofs[1]).toEqual(c.nodeDofs[2]);expect(c.kinematicLinkLoads).toHaveLength(1);const l=c.kinematicLinkLoads![0];
   expect(l.end.forceN[1]).toBeCloseTo(w-36,6);expect(l.start.forceN[1]).toBeCloseTo(-(w-36),6);expect(l.end.momentNm[2]).toBeCloseTo(w/2-36,6);expect(l.start.momentNm[2]).toBeCloseTo(-(w/2-36),6);expect(c.rigidBodyPortLoads).toEqual([]);
  }
 });
 it("holds noncoincident or source-unreviewed links and non-monotonic source schedule",()=>{
  expect(()=>solveNonlinearPipeStressTs({...base,nodesM:[[0,0,0],[1,0,0],[1.001,0,0],[2,0,0]]})).toThrow(/noncoincident/);
  expect(()=>solveNonlinearPipeStressTs({...base,referenceCase:{...reference,loadFractions:[.2,.1,1]}})).toThrow(/reference case authority/);
 });
});

it("scales W and H together on every explicit reviewed fraction and refuses original bilinear yield",async()=>{
 const s:NonlinearPipeStressSpec={...base,nodesM:[[0,0,0],[2,0,0]],elements:[{...sec,id:"P",startNode:0,endNode:1}],kinematicLinks:[],supports:[{kind:"anchor",nodeIndex:0},{kind:"normal_constraint",nodeIndex:1,direction:[0,1,0],gapM:0,bilateral:false,frictionMu:0,stiffnessNm:1e6,bilinear:{yieldForceN:200,postYieldStiffnessNm:1000,basis:"MONOTONIC_ELASTIC_BRANCH"}},{kind:"spring_hanger",nodeIndex:1,coldLoadN:36,springRateNm:0}]};
 for(const r of [solveNonlinearPipeStressTs(s),await new PipeStressClient().solvePipeStressWasm(s)]){
  const h=r.caseHistory!;expect(h.map(q=>q.fraction)).toEqual(fractions);const last=h.at(-1)!.exactContacts![0].normalForceN;
  h.forEach((v,i)=>{const q=v.exactContacts![0];expect(q.normalForceN).toBeCloseTo(last*fractions[i],6);expect(q.bilinearLawStatus).toBe("ELASTIC");expect(q.bilinearYieldMarginN).toBeCloseTo(200-q.normalForceN,7);});
 }
 const fail:NonlinearPipeStressSpec={...s,supports:s.supports.map(c=>c.kind==="normal_constraint"?{...c,bilinear:{yieldForceN:5,postYieldStiffnessNm:1000,basis:"MONOTONIC_ELASTIC_BRANCH"}}:c)};
 expect(()=>solveNonlinearPipeStressTs(fail)).toThrow(/reviewed fraction.*yield exceeded/);
 await expect(new PipeStressClient().solvePipeStressWasm(fail)).rejects.toThrow(/reviewed fraction.*yield exceeded/);
});
