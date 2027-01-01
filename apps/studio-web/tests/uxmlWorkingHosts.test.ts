import {readFileSync} from "node:fs";
import {describe,expect,it} from "vitest";
import {installPiping,projectReviewedVisualMarkers,type PipingNetworkSpec} from "@g3d/core-contracts";
import {parseUxmlToPipingNetwork,exportPipingNetworkToUxml} from "@g3d/ei-aviff";
import {bindUxmlWorkingHosts} from "../../../packages/ei-aviff/src/uxmlWorkingHosts";
const xml=readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml",import.meta.url),"utf8");
const parse=()=>parseUxmlToPipingNetwork(xml).network;
const laws=(n:PipingNetworkSpec)=>n.nodes.flatMap(node=>(node.supports??[]).map(law=>({node,law})));
const sample=()=>{
 const net=parse(), {node,law}=laws(net).find(x=>x.law.id==="S-05#2")!;
 const source=String(law.sourceAttrs?.sourceHostSegmentId??law.hostSegmentId);
 law.hostSegmentId=source;
 return {net,node,law,source};
};
describe("RT09 source restraint working span identity",()=>{
 it("C1 all 12 original laws bind to an incident working piece of the exact source host",()=>{
  const net=parse();expect(laws(net)).toHaveLength(12);
  for(const {node,law} of laws(net)){
   const host=net.segments.find(s=>s.id===law.hostSegmentId)!;
   expect(host).toBeDefined();expect([host.startNodeId,host.endNodeId]).toContain(node.id);
   expect(host.sourceBinding?.segmentId).toEqual(law.sourceAttrs?.sourceHostSegmentId);
   expect(host.endNodeId===node.id?host.sourceBinding?.endStationMm:host.sourceBinding?.startStationMm).toBeCloseTo(Number(law.sourceAttrs?.stationMm),8);
  }
  expect(installPiping(net).issues.filter(x=>x.message==="Attachment host is no longer incident")).toHaveLength(0);
 });
 it("C2 original source bytes, explicit marker review and body topology stay unchanged",()=>{
  const net=parse();expect(net.nodes).toHaveLength(44);expect(net.segments).toHaveLength(34);
  expect(projectReviewedVisualMarkers(net).proposals).toHaveLength(8);
  expect(installPiping(net).issues.filter(x=>x.message.startsWith("Detached island"))).toHaveLength(9);
  expect(exportPipingNetworkToUxml(net)).toBe(xml);
 });
 it("C3 rejects a mismatched physical anchor",()=>{
  const {net,node,law,source}=sample();bindUxmlWorkingHosts(net.nodes,net.segments,()=>[node.positionM[0]+.001,node.positionM[1],node.positionM[2]]);
  expect(law.hostSegmentId).toBe(source);
 });
 it("C4 rejects a mismatched station, never guesses nearest piece",()=>{
  const {net,node,law,source}=sample();law.sourceAttrs!.stationMm=1e9;
  bindUxmlWorkingHosts(net.nodes,net.segments,()=>node.positionM);expect(law.hostSegmentId).toBe(source);
 });
 it("C5 rejects ambiguous duplicate incident pieces",()=>{
  const {net,node,law,source}=sample();const host=net.segments.find(s=>s.endNodeId===node.id&&s.sourceBinding?.segmentId===source)!;
  net.segments.push({...host,id:"ambiguous"});
  bindUxmlWorkingHosts(net.nodes,net.segments,()=>node.positionM);expect(law.hostSegmentId).toBe(source);
 });
 it("G1 legacy source-host references remain valid for explicit visual marker review",()=>{
  const net=parse();for(const {law} of laws(net)) {law.hostSegmentId=String(law.sourceAttrs?.sourceHostSegmentId);delete law.sourceAttrs?.sourceHostSegmentId}
  expect(projectReviewedVisualMarkers(net).proposals).toHaveLength(8);
 });
 it("G2 raw restraint directions, gaps and unknown spring stiffness survive the bind",()=>{
  const net=parse(), raw=net.structuralSource!.supports;
  for(const {law} of laws(net)) {
   const orig=raw.find(r=>r.componentId===law.id.split("#")[0])!.restraint as Record<string,unknown>;
   const expected=law.id.endsWith("#2")?(orig.additionalRestraints as Record<string,unknown>[])[0]:orig;
   for(const [key,value] of Object.entries(expected))expect(law.sourceAttrs?.[key]).toEqual(value);
  }
  expect(laws(net).find(x=>x.law.family==="SPRING")!.law.springResolved).not.toBe(true);
 });
});
