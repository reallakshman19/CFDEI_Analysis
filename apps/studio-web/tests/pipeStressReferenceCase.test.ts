import {readFileSync} from "node:fs";
import {beforeAll,describe,it,expect} from "vitest";
import {reviewNetworkForPipeStress,validPipeStressReferenceCase,type PipingNetworkSpec,type PipeStressReviewInput,type NonlinearPipeStressSpec,type PipeStressReferenceCase} from "@g3d/core-contracts";
import {solveNonlinearPipeStressTs,PipeStressClient} from "@g3d/solver-fea";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
const material={youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,cyclicFactorF:1,useLiberalAllowable:false};
const net:PipingNetworkSpec={id:"W-control",name:"W-control",nodes:[{id:"A",label:"A",kind:"anchor",positionM:[0,0,0],supports:[{id:"A1",family:"ANCHOR"}]},{id:"B",label:"B",kind:"free",positionM:[2,0,0],supports:[{id:"H1",family:"SPRINGHANGER",axis:"Y",sourceAttrs:{coldLoadN:36,springRateNPerMm:0}}]}],segments:[{id:"P1",label:"P1",startNodeId:"A",endNodeId:"B",sourceBinding:{componentId:"P",segmentId:"P:seg",startAnchorId:"P:a",endAnchorId:"P:b"},npsLabel:"8",schedule:"40",outerDiameterMm:219.1,wallThicknessMm:8.18,fluidPhase:"gas",fluidDensityKgM3:0,fluidVelocityMs:0,speedOfSoundMs:420,operatingPressurePa:1e6,supportClass:"medium"}],structuralSource:{version:"uxml-structural-source/1",units:{coordinates:"MM"},axes:{version:"1",storedUp:"+Y",storedUnit:"mm"},components:[{id:"P",type:"PIPE"}],anchors:[],ports:[],segments:[],supports:[],topologyHints:[],lossContract:[],operatingEvidence:{P:{componentId:"P",componentKind:"PIPE",pressure1Pa:1e6,installationTempC:20,temperature1C:100}}}};
const base:PipeStressReviewInput={material,operatingBySegment:{P1:{pressurePa:1e6,deltaTempC:80,fluidDensityKgM3:0,insulationMassKgM:0,corrosionAllowanceMm:0}},supportsByRecord:{A1:{kind:"anchor",nodeIndex:0},H1:{kind:"spring_hanger",nodeIndex:1,coldLoadN:36,springRateNm:0}}};
const reference=(formula:"W"|"W+H"):PipeStressReferenceCase=>({id:"Reference-"+formula,formula,authority:"OWNER_BENCHMARK_REFERENCE",evidenceRef:"Independent analytical cold reference",verified:true});
describe("reviewed named cold references preserve source operating and hanger authority",()=>{
 it("retains source pressure/thermal and hanger data, solves exactly W or W+H and never claims code compliance",async()=>{
  const original=JSON.stringify(net);const w=7850*Math.PI/4*(.2191**2-(.2191-2*.00818)**2)*9.80665;
  for(const f of ["W","W+H"] as const){
   const r=reviewNetworkForPipeStress(net,{...base,referenceCase:reference(f)});expect(r.issues).toEqual([]);const s=r.spec!;
   expect(s.elements[0].pressurePa).toBe(0);expect(s.elements[0].deltaTempC).toBe(0);expect(s.reviewedSource?.originalOperatingBySegment?.P1).toEqual({pressurePa:1e6,deltaTempC:80});expect(s.reviewedSource?.originalSpringPreloadByRecord?.H1).toBe(36);
   expect((s.supports[1] as any).coldLoadN).toBe(f==="W"?0:36);expect(JSON.stringify(net)).toBe(original);
   for(const out of [solveNonlinearPipeStressTs(s),await new PipeStressClient().solvePipeStressWasm(s)]){
    expect(out.referenceCase).toEqual(reference(f));expect(out.codeAssessmentStatus).toBe("NOT_EVALUATED_REFERENCE_CASE");expect(out.passesB313).toBeNull();expect(out.caseResults).toHaveLength(1);expect(out.caseResults![0].caseId).toBe(reference(f).id);expect(out.caseHistory!.every(h=>h.caseId===reference(f).id)).toBe(true);
    expect(out.caseResults![0].supportReactions[0].forceN[1]).toBeCloseTo(2*w-(f==="W"?0:36),7);
    expect(out.caseResults![0].supportReactions[0].momentNm[2]).toBeCloseTo(2*w-(f==="W"?0:72),7);
   }
  }
  const normal=reviewNetworkForPipeStress(net,base);expect(normal.spec?.elements[0].pressurePa).toBe(1e6);expect(normal.spec?.elements[0].deltaTempC).toBe(80);
 });
 it("refuses unverified case, altered source operating or inconsistent direct solver input",async()=>{
  const bad={...reference("W"),verified:false} as unknown as PipeStressReferenceCase;expect(validPipeStressReferenceCase(bad)).toBe(false);
  expect(reviewNetworkForPipeStress(net,{...base,referenceCase:bad}).spec).toBeNull();
  expect(reviewNetworkForPipeStress(net,{...base,referenceCase:reference("W"),operatingBySegment:{P1:{...base.operatingBySegment.P1,pressurePa:0}}}).issues.some(x=>x.code==="REFERENCE_SOURCE_OPERATING")).toBe(true);
  const s=reviewNetworkForPipeStress(net,{...base,referenceCase:reference("W")}).spec!;const invalid:NonlinearPipeStressSpec={...s,elements:[{...s.elements[0],pressurePa:1e6}]};
  expect(()=>solveNonlinearPipeStressTs(invalid)).toThrow(/named W\/W\+H/);await expect(new PipeStressClient().solvePipeStressWasm(invalid)).rejects.toThrow(/named W\/W\+H/);
 });
});

it("named W authority permits the reviewed pressure-free outlet reference without altering original positive source pressure",()=>{
 const source=JSON.parse(readFileSync(new URL("./fixtures/pipe-stress/authored-outlet-control.json",import.meta.url),"utf8")) as PipingNetworkSpec;
 source.structuralSource!.operatingEvidence.O.pressure1Pa=1e6;
 const op={pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0,corrosionAllowanceMm:0},id="outlet-projection:O";
 const k=Array.from({length:6},(_,i)=>Array.from({length:6},(_,j)=>i===j?(i<3?1e8:1e6):0));
 const review:PipeStressReviewInput={material,operatingBySegment:{H1:op,H2:op,O1:{...op,pressurePa:1e6},P1:op},supportsByRecord:{"anchor-A":{kind:"anchor",nodeIndex:0}},selectedOutletProjectionIds:[id],outletByProjection:{[id]:{stiffness:k,evidenceRef:"Independent supplied shell-neck control",masslessOffsetReviewed:true,neckAnnulusReviewed:true}}};
 expect(reviewNetworkForPipeStress(source,review).spec).toBeNull();
 const original=JSON.stringify(source);const result=reviewNetworkForPipeStress(source,{...review,referenceCase:reference("W")});expect(result.issues).toEqual([]);expect(result.spec?.elements.every(e=>e.pressurePa===0&&e.deltaTempC===0)).toBe(true);
 expect(result.spec?.reviewedSource?.originalOperatingBySegment?.O1.pressurePa).toBe(1e6);
 const solved=solveNonlinearPipeStressTs(result.spec!);expect(solved.passesB313).toBeNull();expect(solved.caseResults).toHaveLength(1);expect(JSON.stringify(source)).toBe(original);
});
