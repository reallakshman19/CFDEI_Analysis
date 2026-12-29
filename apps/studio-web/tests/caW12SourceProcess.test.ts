import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {buildPipeStressFromEiNetwork,type NonlinearPipeStressSpec} from "@g3d/core-contracts";
import {parseUxmlToPipingNetwork,exportPipingNetworkToUxml} from "@g3d/ei-aviff";
import {solveNonlinearPipeStressTs} from "@g3d/solver-fea";
describe("Explicit source process and component dry mass",()=>{
 it("maps original temperature, insulation, corrosion and dry weight once per physical source component",()=>{
  const raw=readFileSync("apps/studio-web/tests/fixtures/uxml/WT01_C2.uxml","utf8");
  const n=parseUxmlToPipingNetwork(raw,"WT01").network,s=buildPipeStressFromEiNetwork(n).pipeStressSpec;
  const round=parseUxmlToPipingNetwork(exportPipingNetworkToUxml(n),"round").network;
  expect(round.segments.map(v=>v.structuralSource)).toEqual(n.segments.map(v=>v.structuralSource));
  expect(s.elements.filter(e=>e.componentDryMassKg!==undefined).reduce((v,e)=>v+e.componentDryMassKg!,0)).toBeCloseTo(181.058,8);
  expect(new Set(s.elements.map(e=>e.deltaTempC))).toEqual(new Set([229,159,99]));
  expect(s.elements.every(e=>e.corrosionAllowanceMm===1.5)).toBe(true);
  expect(s.elements.filter(e=>e.metalDensityKgM3===undefined).map(e=>e.sourceComponentId?.split(":").at(-1)).sort()).toEqual(["INLET_GASKET","OUTLET_GASKET"]);
  expect(s.elements.filter(e=>e.metalDensityKgM3!==undefined).every(e=>e.metalDensityKgM3===7850)).toBe(true);
  expect(s.elements.every(e=>(e.insulationMassKgM??0)>0)).toBe(true);
  expect(s.sourceBasis?.reviewed).toBe(false);
  expect(s.sourceBasis?.restraints?.filter(r=>r.status==="held")).toHaveLength(2);
  const result=solveNonlinearPipeStressTs({...s,sourceBasis:{...s.sourceBasis!,reviewed:true}});
  expect(result.susConverged&&result.opeConverged&&result.occConverged).toBe(true);
  expect(result.massSummary!.weightN).toBeGreaterThan(10000);
 });
 it("replaces rather than double counts dry component mass; the uniform load hand calculation remains exact",()=>{
  const s:NonlinearPipeStressSpec={nodesM:[[0,0,0],[8,0,0]],elements:[{id:"test",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,componentDryMassKg:100,insulationMassKgM:0}],supports:[{kind:"anchor",nodeIndex:0}],youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:1e6,allowableShPa:1e6,numModes:2};
  const a=solveNonlinearPipeStressTs(s),r=.2191/2,ri=r-.00818,Z=Math.PI*(r**4-ri**4)/(4*r),expected=100*9.80665/8*64/(2*Z)/1e6;
  expect(a.massSummary).toEqual({dryMassKg:100,fluidMassKg:0,insulationMassKg:0,totalMassKg:100,weightN:980.665});
  expect(a.elementStresses[0].susStressMpa).toBeCloseTo(expected,6);
  expect(a.supportReactions[0].susReactionN[1]).toBeCloseTo(980.665,5);
  const invalid={...s,elements:[{...s.elements[0],componentDryMassKg:-1}]};expect(()=>solveNonlinearPipeStressTs(invalid)).toThrow(/Invalid pipe stress element/);
 });
});
