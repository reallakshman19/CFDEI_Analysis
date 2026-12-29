import {readFileSync} from "node:fs";import {describe,it,expect} from "vitest";
import {projectCiiIdentities,reviewNetworkForPipeStress,type PipingNetworkSpec,type PipeStressReviewInput} from "@g3d/core-contracts";
const net=JSON.parse(readFileSync(new URL("./fixtures/pipe-stress/authored-cii-identity-control.json",import.meta.url),"utf8")) as PipingNetworkSpec;
const op={pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0,corrosionAllowanceMm:0};
const review:PipeStressReviewInput={material:{youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,cyclicFactorF:1,useLiberalAllowable:false},operatingBySegment:{P1:op,P2:op},supportsByRecord:{A1:{kind:"anchor",nodeIndex:0}}};
describe("explicit exact CII station identity projection",()=>{
 it("restores only exact original coordinate and resolves source identity warning by explicit selection",()=>{
  const raw=JSON.stringify(net),r=projectCiiIdentities(net);expect(r.proposals).toHaveLength(1);expect(r.sectionProposals).toHaveLength(1);const p=r.proposals[0];
  expect(p.stationIds).toEqual(["20"]);expect(p.maxCorrectionMm).toBeCloseTo(.05,10);expect(p.diagnosticAnchorIds).toEqual(["P1:b"]);
  expect(reviewNetworkForPipeStress(net,review).spec).toBeNull();
  const s=reviewNetworkForPipeStress(net,{...review,selectedCiiIdentityProjectionIds:[p.id,r.sectionProposals[0].id]});
  expect(s.issues).toEqual([]);expect(s.spec?.nodesM[1][0]).toBeCloseTo(1.00005,12);expect(s.spec?.reviewedSource?.reviewedCiiIdentityProjectionIds).toEqual([p.id]);expect(s.spec?.elements[0].wallThicknessMm).toBe(8.184);expect(JSON.stringify(net)).toBe(raw);
 });
 it("rejects distinct source coordinates, unproven original station and same station reused remotely",()=>{
  const changed=structuredClone(net);(changed.structuralSource!.anchors[2].point as {x:number}).x=1000.06;
  expect(projectCiiIdentities(changed).held[0].reason).toContain("distinct coordinates");
  const different=structuredClone(net);(different.structuralSource!.anchors[2].meta as {ciiStationId:string}).ciiStationId="21";
  expect(projectCiiIdentities(different).held[0].reason).toContain("not proven");
  const remote=structuredClone(net);(remote.structuralSource!.anchors[3].meta as {ciiStationId:string}).ciiStationId="20";
  expect(projectCiiIdentities(remote).held.some(h=>h.reason.includes("multiple structural locations"))).toBe(true);
 });
});
