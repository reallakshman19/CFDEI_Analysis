import {describe,it,expect} from "vitest";
import {installPiping, type PipingNetworkSpec, type PipingSupportRecordSpec} from "@g3d/core-contracts";
import {emptyNetwork,route,splitSpan} from "../src/ui/piping/modelCommands";
import {resolveIsoProcessDefaults,extendIsoRoute,assignIsoSupportFamily,spliceValveAssembly,spliceIsoFlangePair,updateIsoValveSpec,moveIsoNode} from "../src/ui/piping/isoDrawActions";
import {editIsoRestraint} from "../src/ui/piping/isoRestraintEdit";
import {restoreMatedFaces} from "../src/ui/piping/matedFittingGeometry";

function fixture(){
 const start=emptyNetwork(),a=start.nodes[0].id;
 const part={npsLabel:'8"',schedule:"40",outerDiameterMm:219.1,wallThicknessMm:8.18,sectionSource:"Owner section",
   fluidPhase:"liquid" as const,fluidDensityKgM3:997,fluidVelocityMs:2,speedOfSoundMs:1400,
   fluidViscosityPaS:0.001,operatingPressurePa:1250000,supportClass:"medium" as const};
 const r=route(start,a,[8,0,0],part);
 const tail=route(r.net,r.id,[0,0,4],{...part,operatingPressurePa:2500000,sectionSource:"Other span"});
 const first=tail.net.segments[0],n=r.id;
 const supports:PipingSupportRecordSpec[]=[
   {id:"rest",family:"REST",hostSegmentId:first.id,gapMm:0,sourceAttrs:{direction:[0,-1,0],opaque:"retain"}},
   {id:"guide",family:"GUIDE",hostSegmentId:first.id,gapMm:2,localGuide:{up:[0,-1,0],stiffnessNmm:750,restId:"rest"},sourceAttrs:{direction:[0,0,-1]}}
 ];
 const net={...tail.net,nodes:tail.net.nodes.map(q=>q.id===n?{...q,supports}:q)};
 return {net,a,n,first,part,supports};
}
describe("3D model ↔ ISO authored data falsifiers",()=>{
 it("routes from exact incident host, retaining dimensions, source, pressure, density and viscosity",()=>{
  const {net,a,part}=fixture(),def=resolveIsoProcessDefaults(net,undefined,a);
  expect(def.operatingPressurePa).toBe(1250000);expect(def.sectionSource).toBe("Owner section");
  const result=extendIsoRoute(net,{fromNodeId:a,deltaM:[-2.000123456,0,0],defaults:def})!;
  expect(result.net.nodes.at(-1)!.positionM).toEqual([-2.000123456,0,0]);
  expect(result.net.segments.at(-1)).toMatchObject(part);
  expect(result.net.segments.slice(0,-1)).toEqual(net.segments);
  expect(extendIsoRoute(net,{fromNodeId:a,deltaM:[8,0,0],defaults:def})?.net).toBe(net);
  expect(moveIsoNode(net,a,[0,0,0])).toBeNull();
 });
 it("edits exactly a selected law including gap and stiffness, without fabricating restraints",()=>{
  const {net,n,supports}=fixture();
  const edited=editIsoRestraint(net,n,"guide",{gapMm:3,stiffnessNmm:900})!.net;
  expect(edited.nodes.find(q=>q.id===n)?.supports).toEqual([supports[0],{...supports[1],gapMm:3,localGuide:{...supports[1].localGuide!,stiffnessNmm:900}}]);
  expect(net.nodes.find(q=>q.id===n)?.supports).toEqual(supports);
  expect(editIsoRestraint(net,n,"guide",{gapMm:-1})).toBeNull();
  expect(editIsoRestraint(net,n,"guide",{hostSegmentId:"missing"})).toBeNull();
  const sprung=assignIsoSupportFamily(net,n,"SPRING_CAN")!.net;
  const spring=sprung.nodes.find(q=>q.id===n)!.supports!.at(-1)!;
  expect(spring.springResolved).toBe(false);expect(sprung.nodes.find(q=>q.id===n)!.supports!.slice(0,2)).toEqual(supports);
  const done=editIsoRestraint(sprung,n,spring.id,{axis:"Y",sign:"-",springRateNPerMm:125,coldLoadN:600})!.net;
  expect(done.nodes.find(q=>q.id===n)!.supports!.at(-1)).toMatchObject({axis:"Y",sign:"-",springResolved:true,sourceAttrs:{springRateNPerMm:125,coldLoadN:600}});
 });
 it("preserves pair and host incidence on either split; no duplicate nodes",()=>{
  const {net,n,first,supports}=fixture();
  const cut:PipingNetworkSpec=splitSpan(net,first.id,3).net;
  const end=cut.segments.find(s=>s.endNodeId===n)!;
  expect(cut.nodes.find(q=>q.id===n)?.supports).toEqual(supports.map(s=>({...s,hostSegmentId:end.id})));
  expect(cut.segments[0].id).toBe(first.id);expect(cut.nodes.map(q=>q.id)).toHaveLength(net.nodes.length+1);
 });
 it("mates flange planes exactly; flip flow does not reset custom dimensions or relocate",()=>{
  const {net,first}=fixture(),def={...resolveIsoProcessDefaults(net,first),valveStyle:"ball" as const,ratingClass:600 as const};
  const asm=spliceValveAssembly(net,first.id,"centre",def)!.net;
  const v=asm.nodes.find(n=>n.kind==="valve")!;
  const mates=asm.segments.filter(s=>s.componentGraphic?.subtype==="FLANGE_MATE");
  expect(mates).toHaveLength(2);
  for(const m of mates)expect(installPiping(asm).spans.get(m.id)?.length).toBeCloseTo(0,8);
  const reversed=updateIsoValveSpec(asm,v.id,{flipFlow:true},resolveIsoProcessDefaults(net,first))!.net;
  expect(reversed).toEqual({...asm,nodes:asm.nodes.map(n=>n.id===v.id?{...n,componentGraphic:{...n.componentGraphic,flowDirection:"REVERSE"}}:n)});
  const altered=restoreMatedFaces({...asm,nodes:asm.nodes.map(n=>n.id===v.id?{...n,installed:{...n.installed!,sizeMm:n.installed!.sizeMm+10}}:n)},v.id);
  for(const m of mates)expect(installPiping(altered).spans.get(m.id)?.length).toBeCloseTo(0,8);
  const pair=spliceIsoFlangePair(net,first.id,"centre",def)!.net;
  expect(pair.nodes.filter(n=>n.kind==="flange")).toHaveLength(2);
  expect(pair.segments.filter(s=>s.componentGraphic?.subtype==="FLANGE_MATE")).toHaveLength(1);
  expect(installPiping(pair).issues.filter(i=>/Mating faces/.test(i.message))).toEqual([]);
 });
 it("cannot rewrite source-bound engineering records",()=>{
  const {net,n}=fixture();
  const source={...net,nodes:net.nodes.map(q=>q.id===n?{...q,sourceAnchorIds:["original"]}:q)} as PipingNetworkSpec;
  expect(editIsoRestraint(source,n,"guide",{gapMm:3})).toBeNull();
  expect(assignIsoSupportFamily(source,n,"FREE")).toBeNull();
  expect(moveIsoNode(source,n,[9,0,0])).toBeNull();
 });
});
