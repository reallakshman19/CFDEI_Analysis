import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
import {parseUxmlToPipingNetwork} from "@g3d/ei-aviff";
import {projectReviewedTees} from "@g3d/core-contracts";
describe("source exact tee geometry",()=>{
 it("reconciles all eligible actual WT01 tee branch roles and retains original source without mutation",()=>{
  const net=parseUxmlToPipingNetwork(readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml",import.meta.url),"utf8")).network,before=JSON.stringify(net),r=projectReviewedTees(net);
  console.log("WT01_TEE_PROPOSALS",JSON.stringify(r.proposals));
  expect(r.proposals).toHaveLength(2);expect(r.applied).toEqual([]);
  const p=projectReviewedTees(net,r.proposals.map(x=>x.id));expect(p.applied).toHaveLength(2);expect(p.network.nodes).toHaveLength(net.nodes.length+2);expect(p.network.segments).toHaveLength(net.segments.length);
  for(const x of p.applied){
    const b=p.network.segments.find(s=>s.id===x.branchSegmentId)!;expect(b.outerDiameterMm).toBe(x.branchOdMm);expect(b.wallThicknessMm).toBe(x.branchWallMm);
    expect(p.network.nodes.find(n=>n.id===x.centerNodeId)!.positionM).toEqual(p.network.nodes.find(n=>n.id===x.branchCenterNodeId)!.positionM);
  }
  expect(JSON.stringify(net)).toBe(before);
 });
});

it("transfers a source-exact fabricated zero-pressure tee only after explicit joint stiffness review",async()=>{
 const {reviewNetworkForPipeStress}=await import("@g3d/core-contracts");
 const {solveNonlinearPipeStressTs}=await import("@g3d/solver-fea");
 const net=JSON.parse(readFileSync(new URL("./fixtures/pipe-stress/authored-tee-control.json",import.meta.url),"utf8")) as import("@g3d/core-contracts").PipingNetworkSpec;
 const p=projectReviewedTees(net).proposals[0];expect(p.branchOdMm).toBe(114.3);
 const op={pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0,corrosionAllowanceMm:0};
 const review:import("@g3d/core-contracts").PipeStressReviewInput={material:{youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,cyclicFactorF:1,useLiberalAllowable:false},operatingBySegment:{L0:op,L1:op,L2:op},supportsByRecord:{"anchor-A":{kind:"anchor",nodeIndex:1}},selectedTeeProjectionIds:[p.id]};
 expect(reviewNetworkForPipeStress(net,review).spec).toBeNull();
 const k=[1e8,1e8,1e8,1e6,1e6,1e6].map((v,i)=>Array.from({length:6},(_,j)=>i===j?v:0));
 const r=reviewNetworkForPipeStress(net,{...review,teeByProjection:{[p.id]:{stiffness:k,evidenceRef:"Analytical supplied spring control"}}});expect(r.issues).toEqual([]);expect(r.spec?.elements[2].outerDiameterMm).toBe(114.3);expect(r.spec?.junctions).toHaveLength(1);
 const result=solveNonlinearPipeStressTs(r.spec!);expect(result.caseResults![0].junctionResults).toHaveLength(1);expect(result.caseResults![0].equilibrium.forceRelative).toBeLessThan(1e-6);
 const nonzero=structuredClone(net);nonzero.structuralSource!.operatingEvidence.T.pressure1Pa=1e6;
 expect(reviewNetworkForPipeStress(nonzero,{...review,teeByProjection:{[p.id]:{stiffness:k,evidenceRef:"Analytical supplied spring control"}}}).issues.some(x=>x.code==="TEE_PRESSURE")).toBe(true);
});
