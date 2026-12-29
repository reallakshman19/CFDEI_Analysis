import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {buildPipeStressFromEiNetwork,type NonlinearPipeStressSpec} from "@g3d/core-contracts";
import {parseUxmlToPipingNetwork,exportPipingNetworkToUxml} from "@g3d/ei-aviff";
import {solveNonlinearPipeStressTs} from "@g3d/solver-fea";
const beam=(fixedBoth=false,tee=false):NonlinearPipeStressSpec=>({nodesM:[[0,0,0],[8,0,0]],elements:[{id:"beam",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:tee?"unreinforced_tee":"straight",branchOdMm:tee?88.9:undefined,branchWallMm:tee?5.49:undefined,pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0}],supports:fixedBoth?[{kind:"anchor",nodeIndex:0},{kind:"anchor",nodeIndex:1}]:[{kind:"anchor",nodeIndex:0}],youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:1e6,allowableShPa:1e6,numModes:2});
describe("Source custody and release-critical structural falsifiers",()=>{
 it("recovers 8m cantilever and fixed-ended uniform self-weight stresses, including false pass",()=>{
  const R=.2191/2,r=R-.00818,A=Math.PI*(R*R-r*r),Z=Math.PI/4*(R**4-r**4)/R,w=7850*9.80665*A;
  for(const fixed of [false,true]){const a=solveNonlinearPipeStressTs(beam(fixed)),expected=w*8**2/(fixed?12:2)/Z/1e6;expect(a.susConverged&&a.opeConverged&&a.occConverged).toBe(true);expect(a.elementStresses[0].susStressMpa).toBeCloseTo(expected,5);expect(a.passesB313).toBe(false);}
 });
 it("matches explicit branch flexibility dimension witness rather than silently using k=1",()=>{
  const b=beam(false,true),a=solveNonlinearPipeStressTs(b);const h=219.1/8.18,d=88.9/219.1,t=5.49/8.18,k=(Math.max(1,.15*h**1.1*d**.5*t)+Math.max(1,.28*h**1.35*d**.85*t))/2;
  expect(a.elementStresses[0].flexibilityK).toBeCloseTo(k,10);expect(a.maxOpeDispMm).toBeCloseTo(173.03,1);
 });
 it("transfers WT01 source restraints, explicit offset, no isolated nodes or fitting supports",()=>{
  const path=resolve("apps/studio-web/tests/fixtures/uxml/WT01_C2.uxml"),raw=readFileSync(path,"utf8"),n=parseUxmlToPipingNetwork(raw,"WT01_C2.uxml").network;
  const offset=n.segments.find(s=>s.sourceRigidOffset);expect(offset?.sourceRigidOffset?.offsetMm).toBeCloseTo(84.15,7);
  const {pipeStressSpec:s}=buildPipeStressFromEiNetwork(n);expect(s.sourceBasis?.restraints).toHaveLength(12);expect(s.sourceBasis?.isolatedNodeIds).toEqual([]);expect(s.supports.length).toBeLessThanOrEqual(12);expect(s.rigidLinks).toHaveLength(1);expect(s.sourceBasis?.restraints?.filter(x=>x.status==="held").some(x=>x.kind==="SPRING")).toBe(true);
  expect(()=>solveNonlinearPipeStressTs(s)).toThrow(/transfer HELD/);
  // Deliberate bounded benchmark: reviewed source geometry, exact mapped restraints,
  // unprovided spring has no credit, editable model values explicit. Not a design release.
  const control={...s,sourceBasis:{...s.sourceBasis!,reviewed:true}};
  const result=solveNonlinearPipeStressTs(control);
  console.log(JSON.stringify({case:"WT01",nodes:s.nodesM.length,elements:s.elements.length,rigidOffsets:s.rigidLinks?.length,sourceRestraints:s.sourceBasis?.restraints?.length,mapped:s.supports.length,held:s.sourceBasis?.restraints?.filter(r=>r.status==="held").map(r=>({id:r.sourceId,kind:r.kind})),convergence:[result.susConverged,result.opeConverged,result.occConverged],maxDispMm:result.maxOpeDispMm}));
  expect(result.susConverged&&result.opeConverged&&result.occConverged).toBe(true);
  expect(result.elementStresses.every(e=>Number.isFinite(e.susStressMpa))).toBe(true);

  const reopened=parseUxmlToPipingNetwork(exportPipingNetworkToUxml(n),"WT01-roundtrip.uxml");
  expect(reopened.meta.supportCount).toBe(11);
  const round=reopened.network;
  const second=buildPipeStressFromEiNetwork(round).pipeStressSpec;
  expect(second.sourceBasis?.restraints).toEqual(s.sourceBasis?.restraints);
  expect(second.supports).toEqual(s.supports);
  expect(second.rigidLinks).toEqual(s.rigidLinks);
  expect(JSON.parse(JSON.stringify(round.segments))).toEqual(JSON.parse(JSON.stringify(n.segments)));
  expect(JSON.parse(JSON.stringify(round.nodes))).toEqual(JSON.parse(JSON.stringify(n.nodes)));
 });
 it("rejects incomplete or nonphysical explicit fitting header inputs",()=>{
  for(const patch of [{fittingHeaderOdMm:219.1},{fittingHeaderOdMm:219.1,fittingHeaderWallMm:120},{fittingHeaderOdMm:70,fittingHeaderWallMm:5}]){
   const b=beam(false,true); Object.assign(b.elements[0],patch);
   expect(()=>solveNonlinearPipeStressTs(b)).toThrow(/Invalid fitting header/);
  }
 });
 it("offset transformation preserves manual cantilever response and slave rigid kinematics",()=>{
  const s=beam();s.nodesM=[[0,0,0],[1,0,0],[8,0,0]];s.rigidLinks=[{id:"offset",masterNode:0,slaveNode:1}];s.elements[0].startNode=1;s.elements[0].endNode=2;
  const a=solveNonlinearPipeStressTs(s),b=beam();b.nodesM=[[1,0,0],[8,0,0]];const c=solveNonlinearPipeStressTs(b);expect(a.susConverged).toBe(true);expect(a.maxOpeDispMm).toBeCloseTo(c.maxOpeDispMm,8);expect(a.opeDispM[1]).toEqual([0,0,0]);
 });
});
