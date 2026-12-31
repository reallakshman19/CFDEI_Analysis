import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {beforeAll,it,expect} from "vitest";
import {createAcceptedPipeReferenceReceipt,canonicalPriorEvidenceJson,type NonlinearPipeStressSpec} from "@g3d/core-contracts";
import {PipeStressClient,solveNonlinearPipeStressTs} from "@g3d/solver-fea";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
beforeAll(async()=>await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))}));
const material={youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850},elem={outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight" as const,pressurePa:0,deltaTempC:0,fluidDensityKgM3:0};
const reference={id:"W-DD",formula:"W" as const,authority:"OWNER_BENCHMARK_REFERENCE" as const,evidenceRef:"Synthetic source high precision control",verified:true as const,beamTheory:"EULER_BERNOULLI_SOURCE_REFERENCE" as const,precisionMethod:"DOUBLE_DOUBLE_SPARSE_REFERENCE" as const};
const client=new PipeStressClient();
it("actual compiled Rust high precision 6006-DOF physical frame, strict equilibrium and independent analytical displacement",async()=>{
 const n=1000,L=10,ids=Array.from({length:n},(_,j)=>"P"+j),s:NonlinearPipeStressSpec={...material,referenceCase:{...reference,loadFractions:[1]},supportStabilityProfile:"EXACT_NORMAL_REFERENCE",nodesM:Array.from({length:n+1},(_,i)=>[L*i/n,0,0]),elements:ids.map((id,i)=>({...elem,id,startNode:i,endNode:i+1})),supports:[{kind:"anchor",nodeIndex:0}],mechanicalReferenceMaterialByElement:Object.fromEntries(ids.map(id=>[id,material]))};
 expect(()=>solveNonlinearPipeStressTs(s)).toThrow(/Rust WASM worker/);
 const r=await client.solvePipeStressWasm(s),a=Math.PI/4*(.2191**2-(.2191-2*.00818)**2),I=Math.PI/64*(.2191**4-(.2191-2*.00818)**4),w=a*7850*9.80665,d=-w*L**4/(8*200e9*I),c=r.caseResults![0];
 expect(r.referenceCase?.precisionMethod).toBe("DOUBLE_DOUBLE_SPARSE_REFERENCE");expect(r.dofCount).toBe(6006);expect(Math.abs((c.nodeDofs[n][1]-d)/d)).toBeLessThan(1e-7);expect(c.equilibrium.forceRelative).toBeLessThan(1e-8);expect(c.equilibrium.momentRelative).toBeLessThan(1e-8);expect(r.caseHistory![0].residual).toBeLessThan(1e-8);expect(r.passesB313).toBeNull();
 const digest=async(v:string)=>createHash("sha256").update(v).digest("hex"),receipt=await createAcceptedPipeReferenceReceipt(s,r,digest);const {receiptSha256,...body}=receipt;expect(receiptSha256).toBe(await digest(canonicalPriorEvidenceJson(body)));await expect(createAcceptedPipeReferenceReceipt(s,{...r,maxSusRatio:0},digest)).rejects.toThrow(/code-only/);
},90000);
it("actual high precision coupled ideal contact sticks/slides with same-normal law and original step closure",async()=>{
 for(const mu of [.3,.01]){const s:NonlinearPipeStressSpec={...material,referenceCase:reference,supportStabilityProfile:"EXACT_NORMAL_REFERENCE",nodesM:[[0,0,0],[2,1,0]],elements:[{...elem,id:"P",startNode:0,endNode:1}],supports:[{kind:"anchor",nodeIndex:0},{kind:"normal_constraint",nodeIndex:1,direction:[0,1,0],gapM:0,bilateral:false,frictionMu:mu}],mechanicalReferenceMaterialByElement:{P:material}};
  const r=await client.solvePipeStressWasm(s),baseline=await client.solvePipeStressWasm({...s,referenceCase:{...reference,precisionMethod:undefined}});const c=r.caseResults![0],R=c.supportReactions[1].forceN;
  expect(c.supportReactions[1].status).toBe(mu===.3?"STICK":"SLIDING");expect(Math.hypot(R[0],R[2])).toBeLessThanOrEqual(mu*R[1]+1e-6);expect(Math.abs(c.nodeDofs[1][1])).toBeLessThan(1e-10);expect(c.equilibrium.forceRelative).toBeLessThan(1e-8);
  const receipts=r.caseHistory!.flatMap(h=>h.accepted?h.exactContacts??[]:[]);expect(receipts.every(x=>x.normalClosureResidualM<=1e-10&&x.coulombResidualN<=1e-6&&x.slipOppositionResidualN<=1e-6)).toBe(true);
  c.supportReactions.forEach((q,i)=>q.forceN.forEach((x,j)=>expect(x).toBeCloseTo(baseline.caseResults![0].supportReactions[i].forceN[j],5)));
 }
});
it("synthetic canonical source transfer preserves source material, chord/rigid/tie ownership and exact paired fractions",async()=>{
 const {auditPriorColdEvidence,preparePriorColdProjection,verifyPriorColdSchedule,buildPriorColdMechanicalSpec}=await import("@g3d/core-contracts");
 const read=(f:string)=>readFileSync(new URL("./fixtures/pipe-stress/"+f,import.meta.url)),sha=(v:string|Buffer)=>createHash("sha256").update(v).digest("hex");
 const source=JSON.parse(read("fabricated-prior-projection.json").toString()),peer=JSON.parse(read("fabricated-prior-paired-result.json").toString()),i=auditPriorColdEvidence(source,sha(read("fabricated-prior-control.cii")),sha(canonicalPriorEvidenceJson(source.input)));
 const p=preparePriorColdProjection(source,i),schedule=await verifyPriorColdSchedule(source,undefined,peer,i,async v=>sha(v)),s=buildPriorColdMechanicalSpec(p,schedule,"DOUBLE_DOUBLE_SPARSE_REFERENCE");
 const r=await client.solvePipeStressWasm(s);expect(r.dofCount).toBe(132);expect(r.caseHistory!.filter(x=>x.accepted).map(x=>x.fraction)).toEqual([.1,1]);expect(r.caseResults![0].kinematicLinkLoads).toHaveLength(1);expect(r.caseResults![0].rigidBodyPortLoads).toHaveLength(1);expect(r.caseResults![0].equilibrium.forceRelative).toBeLessThan(1e-8);expect(r.caseResults![0].equilibrium.momentRelative).toBeLessThan(1e-8);
 const receipt=await createAcceptedPipeReferenceReceipt(s,r,async v=>sha(v));expect(receipt.spec.reviewedSource?.priorCanonical?.sourceSha256).toBe(i.sourceSha256);expect(receipt.spec.allowableScPa).toBeUndefined();
});
it("industrial 100-contact high-precision source frame preserves all 300 accepted stick/disk/closure receipts",async()=>{
 const n=200,ids=Array.from({length:n},(_,i)=>"P"+i),s:NonlinearPipeStressSpec={...material,referenceCase:{...reference,loadFractions:[.1,.5,1]},supportStabilityProfile:"EXACT_NORMAL_REFERENCE",nodesM:Array.from({length:n+1},(_,i)=>[i*.1,i*.01,0]),elements:ids.map((id,i)=>({...elem,id,startNode:i,endNode:i+1})),supports:[{kind:"anchor",nodeIndex:0},...Array.from({length:100},(_,i)=>({kind:"normal_constraint" as const,nodeIndex:2*(i+1),direction:[0,1,0] as [number,number,number],gapM:0,bilateral:false,frictionMu:.3}))],mechanicalReferenceMaterialByElement:Object.fromEntries(ids.map(id=>[id,material]))};
 const r=await client.solvePipeStressWasm(s),stages=r.caseHistory!.filter(x=>x.accepted),rows=stages.flatMap(x=>x.exactContacts??[]);expect(r.dofCount).toBe(1206);expect(stages.map(x=>x.fraction)).toEqual([.1,.5,1]);expect(rows).toHaveLength(300);expect(stages.every(x=>x.residual!==null&&x.residual<1e-8)).toBe(true);expect(rows.every(x=>x.normalClosureResidualM<=1e-10&&x.coulombResidualN<=1e-6&&x.slipOppositionResidualN<=1e-6)).toBe(true);expect(stages.at(-1)!.exactContacts!.every(x=>x.status==="STICK")).toBe(true);
},90000);
