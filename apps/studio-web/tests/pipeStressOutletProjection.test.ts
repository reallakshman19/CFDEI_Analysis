import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
import {parseUxmlToPipingNetwork} from "@g3d/ei-aviff";
import {projectReviewedOutlets,reviewNetworkForPipeStress} from "@g3d/core-contracts";
describe("exact radial outlet source projection",()=>{
 it("reconciles actual WT01 host station, root offset and neck geometry without mutation",()=>{
  const net=parseUxmlToPipingNetwork(readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml",import.meta.url),"utf8")).network,before=JSON.stringify(net),r=projectReviewedOutlets(net);
  console.log("WT01_OLET_PROPOSALS",JSON.stringify(r.proposals));
  expect(r.proposals).toHaveLength(1);const a=r.proposals[0];expect(a.stationMm).toBeCloseTo(848,9);expect(a.shellRadiusM).toBeCloseTo(.08415,10);expect(a.neckLengthM).toBeCloseTo(.0381,10);expect(a.neckOdMm).toBe(88.9);expect(a.neckWallMm).toBeCloseTo(11.905,10);
  const p=projectReviewedOutlets(net,[a.id]);expect(p.applied).toHaveLength(1);expect(p.network.nodes).toHaveLength(net.nodes.length+1);expect(p.network.segments).toHaveLength(net.segments.length);
  expect(p.network.nodes.find(n=>n.id===a.shellNodeId)?.positionM).toEqual(p.network.nodes.find(n=>n.id===a.outletRootNodeId)?.positionM);
  expect(p.network.segments.find(s=>s.id===a.outletSegmentId)?.outerDiameterMm).toBe(88.9);
  expect(p.network.nodes.find(n=>n.id===a.outletRootNodeId)?.positionM).toEqual(a.rootM);
  expect(p.network.nodes.find(n=>n.id===a.outletFaceNodeId)?.positionM).toEqual(a.faceM);
  const k=Array.from({length:6},(_,i)=>Array.from({length:6},(_,j)=>i===j?1e7:0));
  const review={material:{youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,cyclicFactorF:1,useLiberalAllowable:false},operatingBySegment:{},supportsByRecord:{},selectedOutletProjectionIds:[a.id],outletByProjection:{[a.id]:{stiffness:k,evidenceRef:"Fabricated refusal control",masslessOffsetReviewed:true as const,neckAnnulusReviewed:true as const}}};
  expect(reviewNetworkForPipeStress(net,review).issues.some(x=>x.code==="OUTLET_PRESSURE")).toBe(true);
  expect(JSON.stringify(net)).toBe(before);
 });
});

it("admits explicit source-independent zero-pressure shell-neck stiffness and massless radial arm",async()=>{
 const net=JSON.parse(readFileSync(new URL("./fixtures/pipe-stress/authored-outlet-control.json",import.meta.url),"utf8")) as import("@g3d/core-contracts").PipingNetworkSpec;
 const p=projectReviewedOutlets(net).proposals[0];expect(p.stationMm).toBe(1000);
 const material={youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,cyclicFactorF:1,useLiberalAllowable:false};
 const op={pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0,corrosionAllowanceMm:0};
 const review:import("@g3d/core-contracts").PipeStressReviewInput={material,operatingBySegment:{H1:op,H2:op,O1:op,P1:op},supportsByRecord:{"anchor-A":{kind:"anchor",nodeIndex:0}},selectedOutletProjectionIds:[p.id]};
 expect(reviewNetworkForPipeStress(net,review).spec).toBeNull();
 const k=Array.from({length:6},(_,i)=>Array.from({length:6},(_,j)=>i===j?(i<3?1e8:1e6):0));
 const r=reviewNetworkForPipeStress(net,{...review,outletByProjection:{[p.id]:{stiffness:k,evidenceRef:"Independent radial outlet control",masslessOffsetReviewed:true,neckAnnulusReviewed:true}}});expect(r.issues).toEqual([]);
 expect(r.spec?.rigidBodies).toHaveLength(1);expect(r.spec?.rigidBodies![0].massKg).toBe(0);expect(r.spec?.junctions).toHaveLength(1);
 const {solveNonlinearPipeStressTs,PipeStressClient}=await import("@g3d/solver-fea");const ts=solveNonlinearPipeStressTs(r.spec!);
 const wasm=await import("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js");await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});
 const rust=await new PipeStressClient().solvePipeStressWasm(r.spec!);
 const weight=7850*Math.PI/4*(.08**2-(.08-2*.008)**2)*9.80665*1.05;
 for(const result of [ts,rust]){
  const s=result.caseResults![0];expect(s.junctionResults![0].localWrench[0]).toBeCloseTo(-weight,7);expect(s.rigidBodyPortLoads![0].massKg).toBe(0);expect(s.equilibrium.forceRelative).toBeLessThan(1e-6);
 }
 const unsupported=structuredClone(net);const raw=unsupported.structuralSource!.components.find(c=>c.id==="P")!;raw.normalizedType="UNKNOWN";
 expect(reviewNetworkForPipeStress(unsupported,{...review,outletByProjection:{[p.id]:{stiffness:k,evidenceRef:"Independent radial outlet control",masslessOffsetReviewed:true,neckAnnulusReviewed:true}}}).issues.some(x=>x.code==="SOURCE_COMPONENT_REVIEW")).toBe(true);
 ts.caseResults!.forEach((c,i)=>c.nodeDofs.flat().forEach((v,j)=>expect(rust.caseResults![i].nodeDofs.flat()[j]).toBeCloseTo(v,9)));
});
