import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {describe,it,expect} from "vitest";
import {B313_PACK_SHA256,matchColdMaterial,validateB313MaterialPack,reviewNetworkForPipeStress,type PipingNetworkSpec,type PipeStressReviewInput} from "@g3d/core-contracts";
import {solveNonlinearPipeStressTs} from "@g3d/solver-fea";
const raw=readFileSync(new URL("../public/materials/b313-code-3.json",import.meta.url));
const pack=validateB313MaterialPack(JSON.parse(raw.toString("utf8")));
const n=JSON.parse(readFileSync(new URL("./fixtures/pipe-stress/authored-cii-material-control.json",import.meta.url),"utf8")) as PipingNetworkSpec;
const op={pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0,corrosionAllowanceMm:0};
const p1=matchColdMaterial(pack,{number:106},21),p2=matchColdMaterial(pack,{number:213,name:"A358 316"},21);
if("reason" in p1||"reason" in p2)throw Error("Fixture source match failed.");
const r:PipeStressReviewInput={referenceCase:{id:"W-MAT",formula:"W",authority:"OWNER_BENCHMARK_REFERENCE",verified:true,evidenceRef:"Fabricated explicit reference"},material:{...p1.properties,cyclicFactorF:1,useLiberalAllowable:false},operatingBySegment:{P1:op,P2:op},supportsByRecord:{A1:{kind:"anchor",nodeIndex:0}}};
describe("authorized exact cold reference material mapping",()=>{
 it("pins complete bytes and exact four material source rows, refuses mismatches or extrapolation",()=>{
  expect(createHash("sha256").update(raw).digest("hex")).toBe(B313_PACK_SHA256);
  expect(pack.materials).toHaveLength(201);
  for(const [number,name,E,density,nu,allow] of [[106,"A106 Grade B",202.71e9,7800,.292,137.895e6],[177,"A333 6",202.71e9,7800,.292,137.895e6],[213,"A358 316",195.12e9,8000,.292,137.895e6],[393,"B423 N08825",196.5e9,8100,.3,160.648e6]] as const){
    expect(matchColdMaterial(pack,{number,name},21)).toMatchObject({properties:{youngsModulusPa:E,metalDensityKgM3:density,poissonsRatio:nu,allowableScPa:allow,allowableShPa:allow}});
  }
  expect(matchColdMaterial(pack,{number:106,name:"unmatched alloy"},21)).toHaveProperty("reason");
  expect(matchColdMaterial(pack,{number:106},99999)).toHaveProperty("reason");
  expect(matchColdMaterial(pack,{number:106},NaN)).toHaveProperty("reason");
  expect(matchColdMaterial(pack,{name:"ASTM A106 Gr. B"},21)).toMatchObject({receipt:{number:106}});
  const invalid=structuredClone(pack);invalid.materials[0].rows[1][0]=invalid.materials[0].rows[0][0];expect(()=>validateB313MaterialPack(invalid)).toThrow();
 });
 it("mixed numeric grades require exact member map, transferable provenance and unchanged original source",()=>{
  expect(reviewNetworkForPipeStress(n,r).spec).toBeNull();
  const before=JSON.stringify(n),review={...r,materialBySegment:{P1:p1.properties,P2:p2.properties},reviewedMaterialBySegment:{P1:p1.receipt,P2:p2.receipt}};
  const out=reviewNetworkForPipeStress(n,review);expect(out.issues).toEqual([]);expect(out.spec?.reviewedSource?.reviewedMaterialBySegment?.P2.name).toBe("A358 316");
  const area=Math.PI/4*(.2191**2-(.2191-2*.00818)**2),w1=7800*area*9.80665,w2=8000*area*9.80665;
  const q=solveNonlinearPipeStressTs(out.spec!);expect(q.caseResults![0].supportReactions[0].forceN[1]).toBeCloseTo(w1+w2,6);expect(q.caseResults![0].supportReactions[0].momentNm[2]).toBeCloseTo(w1/2+1.5*w2,6);
  expect(JSON.stringify(n)).toBe(before);
  expect(reviewNetworkForPipeStress(n,{...review,materialBySegment:{...review.materialBySegment,P2:{...p2.properties,metalDensityKgM3:7800}}}).spec).toBeNull();
  expect(reviewNetworkForPipeStress(n,{...review,referenceCase:undefined}).spec).toBeNull();
 });
});
