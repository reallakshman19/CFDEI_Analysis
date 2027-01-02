import {describe,it,expect} from "vitest";
import {updateInstalledHosts} from "@g3d/core-contracts";
import {emptyNetwork,resection} from "../src/ui/piping/modelCommands";
import {canvasSourceProtected} from "../src/ui/piping/pipingCanvasActions";
import {applyLinkedModelToMethod,buildBlankInputsForMethod} from "../src/ui/empirical/empiricalModelBridge";
import {planEmpiricalTransfer,insertEmpiricalIntoPipingNetwork,syncPreviewIntoPipingNetwork} from "../src/ui/empirical/empiricalTransferEngine";
import {acceptTransfer,resolveAttachment,type TransferIntent} from "../src/ui/empirical/empiricalTransferValidation";
const fit={od_m:.2191,wall_m:.00818,span_m:4,pressure_barg:0,velocity_m_s:0,density_kg_m3:1000,phase:"liquid",sound_m_s:1500,support:"medium",axis_x_sign:1,elev_y_m:0,route_z_m:0};
const blank=()=>emptyNetwork();
function host(){const n=blank();return insertEmpiricalIntoPipingNetwork(n,"fit",fit,n.nodes[0]?.id,undefined,true)!.network;}
const plan=(n:ReturnType<typeof blank>,i:TransferIntent)=>planEmpiricalTransfer(n,i);
describe("MF-06A common transfer contract: preserve source fidelity",()=>{
 it("F01: explicit zero is not 20 bar or 12 m/s; missing service values require explicit review",()=>{
  const n=blank(),intent:TransferIntent={mode:"insert",method:"fit",inputs:fit},p=plan(n,intent);
  expect(p.status).toBe("READY");const c=acceptTransfer(p,n,intent);expect(c.network!.segments[0]).toMatchObject({operatingPressurePa:0,fluidVelocityMs:0,fluidPhase:"liquid"});
  const missing={...intent,inputs:{od_m:.2191,wall_m:.00818,span_m:4}},r=plan(n,missing);
  expect(r.status).toBe("REVIEW");expect(r.issues.some(x=>x.code==="TEMPLATE_SERVICE")).toBe(true);expect(acceptTransfer(r,n,missing).accepted).toBe(false);
  const reviewed=acceptTransfer(r,n,missing,true);expect(reviewed.accepted).toBe(true);expect(reviewed.network!.segments[0].sectionHistory?.join()).toContain("template assumption");
  expect(n.segments).toHaveLength(0);
  const conflict={...intent,inputs:{...fit,flow_basis:"mass_flow",mass_flow_kg_s:1}};
  const v=plan(n,conflict);expect(v.status).toBe("REVIEW");expect(v.issues.some(x=>x.code==="FLOW_BASIS")).toBe(true);expect(acceptTransfer(v,n,conflict).accepted).toBe(false);
  expect(plan(n,{...intent,inputs:{...fit,flow_basis:"mass_flow"}}).status).toBe("HOLD");
  expect(plan(n,{...intent,inputs:{...fit,pressure_bar:1}}).status).toBe("HOLD");
 });
 it("F01: blank AIV no generic pipe; physical-source-only methods HOLD without a fabricated run",()=>{
  const n=blank(),before=JSON.stringify(n);
  for(const method of ["aiv_t27","transient","multiphase_slug","bs7608_fatigue"] as const){
   const p=plan(n,{mode:"insert",method,inputs:buildBlankInputsForMethod(method).inputs});expect(p.status).toBe("HOLD");expect(p.network).toBeUndefined();}
  expect(insertEmpiricalIntoPipingNetwork(n,"aiv_t27",{},undefined,undefined,true)).toBeNull();expect(JSON.stringify(n)).toBe(before);
 });
 it("F02: both authoring directions use same source-bound guard; no revision bypass",()=>{
  const n=host(),s=n.segments[0];s.sourceBinding={componentId:"P",segmentId:"P:seg",startAnchorId:"P:a",endAnchorId:"P:b",startStationMm:0,endStationMm:4000};
  const before=JSON.stringify(n);expect(canvasSourceProtected(n)).toBe(true);
  const up=plan(n,{mode:"update",method:"fit",inputs:{...fit,span_m:5,od_m:.2731},hostId:s.id}),ins=plan(n,{mode:"insert",method:"fit",inputs:fit,nodeId:s.endNodeId,hostId:s.id});
  for(const p of [up,ins]){expect(p.status).toBe("HOLD");expect(p.issues.some(x=>x.code==="PROTECTED")).toBe(true);}
  expect(syncPreviewIntoPipingNetwork(n,"fit",{...fit,span_m:5},s.id)).toBe(n);expect(JSON.stringify(n)).toBe(before);
  const b=host();b.nodes[0].sourceAnchorIds=["anchor-source"];expect(plan(b,{mode:"update",method:"fit",inputs:fit,hostId:b.segments[0].id}).status).toBe("HOLD");
 });
 it("F03: impossible and missing geometry is never clamped; signed orientation exact",()=>{
  const n=blank();for(const i of [{...fit,span_m:1,route_z_m:2},{...fit,span_m:0},{...fit,wall_m:""},{...fit,elev_y_m:""}])expect(plan(n,{mode:"insert",method:"fit",inputs:i}).status).toBe("HOLD");
  const i={...fit,span_m:.4,route_z_m:.2,axis_x_sign:-1},p=plan(n,{mode:"insert",method:"fit",inputs:i});expect(p.status).toBe("READY");
  const s=p.network!.segments[0],a=p.network!.nodes.find(x=>x.id===s.startNodeId)!,b=p.network!.nodes.find(x=>x.id===s.endNodeId)!;
  expect(Math.hypot(...b.positionM.map((x,j)=>x-a.positionM[j]))).toBeCloseTo(.4,12);expect(b.positionM[0]-a.positionM[0]).toBeLessThan(0);
 });
 it("F03: requires exact host and selected attachment endpoint; puts FIP, SBC and TW on their actual node",()=>{
  const n=host(),s=n.segments[0],before=JSON.stringify(n),node=s.endNodeId;
  for(const method of ["fip_t26","sbc","thermowell_ei_t4"] as const)expect(plan(blank(),{mode:"insert",method,inputs:{}}).status).toBe("HOLD");
  const f=plan(n,{mode:"insert",method:"fip_t26",hostId:s.id,nodeId:node,inputs:{main_id_m:.20274,diameter_m:.05,length_m:.3,end_correction_factor:.4}});
  expect(f.status).toBe("READY");expect(f.network!.segments).toEqual(n.segments);expect(f.network!.nodes.find(x=>x.id===node)!.deadLeg).toEqual({hostSegmentId:s.id,geometryAuthority:"EXPLICIT_ATTACHMENT",lengthM:.3,branchIdMm:50,chamferedEntrance:false});
  const q=plan(n,{mode:"insert",method:"sbc",hostId:s.id,nodeId:node,inputs:{od_m:.02,id_m:.014,length_m:.2,tip_mass_kg:1,braced_two_planes:false,socket_welded:false}});
  expect(q.status).toBe("READY");expect(q.network!.nodes.find(x=>x.id===node)!.sbc).toMatchObject({hostSegmentId:s.id,branchOdMm:20,branchWallMm:3,overhangLengthM:.2,cantileverMassKg:1});
  const tw=plan(n,{mode:"insert",method:"thermowell_ei_t4",hostId:s.id,nodeId:node,inputs:{shape:"tapered",length_m:.225,root_od_m:.0265,tip_od_m:.018,bore_m:.008}});
  expect(tw.status).toBe("READY");expect(tw.network!.nodes.find(x=>x.id===node)!.thermowell).toMatchObject({hostSegmentId:s.id,shape:"tapered",lengthMm:225,rootOdMm:26.5,tipOdMm:18,boreMm:8});
  expect(JSON.stringify(n)).toBe(before);
  const updated=updateInstalledHosts(f.network!);expect(updated.nodes.find(x=>x.id===node)!.deadLeg!.branchIdMm).toBe(50);expect(updated.nodes.find(x=>x.id===node)!.deadLeg!.lengthM).toBe(.3);
  const hostEdit=resection(updated,s.id,{outerDiameterMm:273.1,wallThicknessMm:9.27});expect(hostEdit.nodes.find(x=>x.id===node)!.deadLeg!.branchIdMm).toBe(50);
  const materialized=structuredClone(f.network!);const branch=materialized.nodes.find(x=>x.id===node)!;branch.kind="dead_leg";delete branch.deadLeg!.geometryAuthority;
  expect(updateInstalledHosts(materialized).nodes.find(x=>x.id===node)!.deadLeg!.branchIdMm).toBeCloseTo(202.74);
  expect(plan(materialized,{mode:"update",method:"fip_t26",hostId:s.id,attachmentId:node,inputs:{length_m:.4,diameter_m:.06}}).status).toBe("HOLD");
 });
 it("ambiguous host read/write is symmetric HOLD, explicit bound attachment is stable under reorder or stale replacement",()=>{
  const n=host(),s=n.segments[0];n.nodes[0].deadLeg={hostSegmentId:s.id,lengthM:.3,branchIdMm:50};n.nodes[1].deadLeg={hostSegmentId:s.id,lengthM:.65,branchIdMm:80};
  for(const model of [n,{...n,nodes:[...n.nodes].reverse()}]){
   expect(resolveAttachment(model,s,"fip_t26").issue).toMatch(/Multiple/);
   expect(plan(model,{mode:"update",method:"fip_t26",hostId:s.id,inputs:{length_m:.7,diameter_m:.08}}).status).toBe("HOLD");
   const read=applyLinkedModelToMethod("fip_t26",{length_m:.2,diameter_m:.03},{},model,"SA_106_B",20,"METRIC_BAR");expect(read.inputs.length_m).toBe("");expect(read.inputs.diameter_m).toBe("");
  }
  const id=n.nodes[1].id;const reversed={...n,nodes:[...n.nodes].reverse()};
  const selectedRead=applyLinkedModelToMethod("fip_t26",{}, {},reversed,"SA_106_B",20,"METRIC_BAR",id);
  expect(selectedRead.inputs.length_m).toBe(.65);expect(selectedRead.inputs.diameter_m).toBe(.08);
  const r=plan(n,{mode:"update",method:"fip_t26",hostId:s.id,attachmentId:id,inputs:{length_m:.7,diameter_m:.08}});
  expect(r.status).toBe("READY");expect(r.network!.nodes[0]).toEqual(n.nodes[0]);expect(r.network!.nodes[1].deadLeg!.lengthM).toBe(.7);
  const equal=structuredClone(n);equal.nodes[0].deadLeg={...equal.nodes[1].deadLeg!};expect(resolveAttachment(equal,s,"fip_t26",id).node!.id).toBe(id);
  const deleted={...n,nodes:n.nodes.map(x=>x.id===id?{...x,deadLeg:undefined}:x)};
  expect(plan(deleted,{mode:"update",method:"fip_t26",hostId:s.id,attachmentId:id,inputs:{length_m:.7,diameter_m:.08}}).status).toBe("HOLD");
 });
 it("no-op, one property update, exact revision/key, cancellation and tamper guard",()=>{
  const n=host(),s=n.segments[0],intent:TransferIntent={mode:"update",method:"fit",inputs:fit,hostId:s.id,revision:4,linkedRevision:4};
  expect(plan(n,intent).status).toBe("NO_CHANGE");
  const edit={...intent,inputs:{...fit,span_m:5}},p=plan(n,edit);expect(p.status).toBe("READY");expect(p.network!.segments[0]).toEqual(s);expect(p.network!.nodes.find(x=>x.id===s.endNodeId)!.positionM[0]).toBe(5);
  expect(acceptTransfer(p,n,{...edit,revision:5}).accepted).toBe(false);expect(plan(n,{...edit,revision:5}).status).toBe("HOLD");
  expect(acceptTransfer(p,n,{...edit,inputs:{...fit,span_m:6}}).accepted).toBe(false);
  expect(acceptTransfer(p,n,edit).accepted).toBe(true);
  p.network!.segments[0].operatingPressurePa=2e6;expect(acceptTransfer(p,n,edit).accepted).toBe(false);expect(n.segments[0].operatingPressurePa).toBe(0);
 });
});
