import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
import {reviewTwoPortFittings,reviewNetworkForPipeStress,type PipingNetworkSpec,type PipeStressReviewInput} from "@g3d/core-contracts";
import {solveNonlinearPipeStressTs} from "@g3d/solver-fea";
const n=JSON.parse(readFileSync(new URL("./fixtures/pipe-stress/authored-cii-rigid-control.json",import.meta.url),"utf8")) as PipingNetworkSpec;
const op={pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0,corrosionAllowanceMm:0};
const r:PipeStressReviewInput={referenceCase:{id:"W-CONTROL",formula:"W",authority:"OWNER_BENCHMARK_REFERENCE",evidenceRef:"Fabricated control",verified:true},material:{youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,cyclicFactorF:1,useLiberalAllowable:false},operatingBySegment:{P1:op,P2:{...op,pressurePa:1e6}},supportsByRecord:{A1:{kind:"anchor",nodeIndex:0}},rigidBySegment:{P2:{massKg:294.1995/9.80665,cogM:[1.5,0,0],zeroThermalStrainReviewed:true,evidenceRef:"Reviewed source weight only, midpoint, zero strain."}}};
describe("source CII rigid two-port custody",()=>{
 it("does not infer unknown component stiffness; permits exact source typed weight and explicit review",()=>{
   const before=JSON.stringify(n);
   expect(reviewTwoPortFittings(n)[0].geometryEligible).toBe(false);
   const p=reviewTwoPortFittings(n,true)[0];expect(p).toMatchObject({geometryEligible:true,ciiRigid:{typeCode:4,weightN:294.1995,lengthMm:1000,midpointM:[1.5,0,0]}});
   expect(reviewNetworkForPipeStress(n,{...r,rigidBySegment:undefined}).spec).toBeNull();
   const v=reviewNetworkForPipeStress(n,r);expect(v.issues).toEqual([]);expect(v.spec?.elements.map(e=>e.id)).toEqual(["P1"]);expect(v.spec?.rigidBodies?.[0].massKg).toBeCloseTo(30,12);
   const q=solveNonlinearPipeStressTs(v.spec!);const pipe=7850*Math.PI/4*(.2191**2-(.2191-2*.00818)**2)*9.80665;expect(q.caseResults![0].supportReactions[0].forceN[1]).toBeCloseTo(pipe+294.1995,6);
   expect(q.caseResults![0].supportReactions[0].momentNm[2]).toBeCloseTo(pipe/2+294.1995*1.5,6);expect(JSON.stringify(n)).toBe(before);
 });
 it("explicit source zero body mass and all known typed axes; rejects mismatched weight, length, ownership and false endpoint",()=>{
  const clone=()=>structuredClone(n);
  for(const code of [0,1,2,3,4]){
   const c=clone(),s=c.structuralSource!,body=s.components[1],raw=body.rawAttributes as Record<string,unknown>;
   raw["CII-RIGID-TYPE"]=code;raw.WEIGHT=0;raw["CII-RIGID-WEIGHT-N"]=0;
   body.type=body.normalizedType=code===1?"VALVE":code===2?"FLANGE":"UNKNOWN";s.segments[0].type=code===1?"VALVE_AXIS":code===2?"FLANGE_AXIS":"RIGID_AXIS";
   expect(reviewTwoPortFittings(c,true)[0]).toMatchObject({geometryEligible:true,sourceDryMassKg:0});
  }
  const bad=clone();(bad.structuralSource!.components[1].rawAttributes as Record<string,unknown>).WEIGHT=29;expect(reviewTwoPortFittings(bad,true)[0].geometryEligible).toBe(false);
  const l=clone();(l.structuralSource!.components[1].rawAttributes as Record<string,unknown>).LENGTH=999;expect(reviewTwoPortFittings(l,true)[0].geometryEligible).toBe(false);
  const o=clone();o.structuralSource!.segments[0].id="other";expect(reviewTwoPortFittings(o,true)[0].geometryEligible).toBe(false);
  const e=clone();e.structuralSource!.ports[2].connectsTo="ENDPOINT";expect(reviewTwoPortFittings(e,true)[0].geometryEligible).toBe(false);
 });
});
