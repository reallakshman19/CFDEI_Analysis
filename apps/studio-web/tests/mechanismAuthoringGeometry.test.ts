import {describe,it,expect} from "vitest";
import {installPiping,type EmpiricalFieldMap} from "@g3d/core-contracts";
import {emptyNetwork} from "../src/ui/piping/modelCommands";
import {buildMechanismGeometry,readMechanismGeometry,type GeometryMethod} from "../src/ui/empirical/mechanismAuthoringGeometry";
import {planEmpiricalTransfer} from "../src/ui/empirical/empiricalTransferEngine";
import {acceptTransfer,type TransferIntent} from "../src/ui/empirical/empiricalTransferValidation";
import {applyLinkedModelToMethod} from "../src/ui/empirical/empiricalModelBridge";
import {buildEmpirical3dPreview} from "../src/ui/empirical/empiricalToPipingPreview";

const service={density_kg_m3:20,velocity_m_s:0,pressure_barg:0,sound_m_s:400,phase:"gas",support:"medium"};
const cases:[GeometryMethod,EmpiricalFieldMap,number,number,string,number][]=[
 ["aiv_t27",{main_od_mm:300,main_wall_mm:10,branch_od_mm:100,branch_wall_mm:5,span_m:6,length_m:1.5,station_frac:.4,tee_run_takeout_mm:180,tee_branch_takeout_mm:150},4,3,"length_m",2],
 ["multiphase_slug",{od_m:.3,wall_m:.01,span_m:4,outlet_m:3,bend_radius_m:.45,bend_angle_deg:60},3,2,"outlet_m",4],
 ["transient",{pipe_id_m:.25,wall_m:.01,reach_m:10,elev_y_m:3,route_z_m:4,axis_x_sign:-1,wave_speed_m_s:1200},2,1,"reach_m",12],
 ["cavitation",{pipe_id_m:.25,wall_m:.01,span_m:4,station_frac:.4,valve_ftf_mm:400,valve_body_od_mm:400,device_kind:"valve"},3,2,"station_frac",.6],
 ["bs7608_fatigue",{od_mm:300,wall_mm:10,span_m:4,route_z_m:0,elev_y_m:0,axis_x_sign:1},2,1,"span_m",5],
 ["b313_elbow",{od_mm:300,wall_mm:10,span_m:4,outlet_m:3,bend_radius_m:.5,bend_angle_deg:45,bend_plane:"YZ"},3,2,"outlet_m",4],
];
function insert(method:GeometryMethod,i:EmpiricalFieldMap){
 const base=emptyNetwork(),intent:TransferIntent={mode:"insert",method,inputs:{...service,...i}},p=planEmpiricalTransfer(base,intent);
 expect(p.status,p.summary).toBe("REVIEW");expect(acceptTransfer(p,base,intent).accepted).toBe(false);
 const net=acceptTransfer(p,base,intent,true).network!;expect(net).toBeDefined();
 expect(installPiping(net).issues).toEqual([]);return net;
}
describe("MF-06B authored local mechanisms",()=>{
 for(const [method,i,n,s,key,val] of cases)it(method+" explicit shape, reverse read, no-op, edit and preview",()=>{
  const net=insert(method,i),first=net.segments[0];expect(net.nodes).toHaveLength(n);expect(net.segments).toHaveLength(s);
  const linked=readMechanismGeometry(method,net,first)!;expect(linked).toBeDefined();
  const reversed={...net,nodes:[...net.nodes].reverse(),segments:[first,...net.segments.slice(1).reverse()]};
  expect(readMechanismGeometry(method,reversed,first)!.inputs).toEqual(linked.inputs);
  const {inputs}=applyLinkedModelToMethod(method,{}, {},reversed,"SA_106_B",20,"METRIC_BAR");
  for(const [k,v] of Object.entries(linked.inputs))expect(inputs[k],k).toEqual(v);
  const noop=planEmpiricalTransfer(net,{mode:"update",method,hostId:first.id,inputs:linked.inputs});
  expect(noop.status,noop.summary).toBe("NO_CHANGE");
  const edit={...linked.inputs,[key]:val};
  const p=planEmpiricalTransfer(net,{mode:"update",method,hostId:first.id,inputs:edit});expect(p.status,p.summary).toBe("READY");
  const changed=p.network!;expect(changed.segments).toEqual(net.segments);expect(changed.nodes.map(x=>x.id)).toEqual(net.nodes.map(x=>x.id));
  expect(Number(readMechanismGeometry(method,changed,changed.segments[0])!.inputs[key])).toBeCloseTo(val,10);
  expect(installPiping(changed).issues).toEqual([]);
  const preview=buildEmpirical3dPreview(method,edit);expect(preview.missing).toEqual([]);expect(preview.network.segments).toHaveLength(s);
  const subset=buildMechanismGeometry(method,edit).geometry!;
  for(let j=0;j<s;j++){expect(preview.network.segments[j].a).toEqual(subset.points[subset.edges[j].a].p);expect(preview.network.segments[j].b).toEqual(subset.points[subset.edges[j].b].p);}
 });
 it("rejects incomplete, noncanonical, overlapping, invalid or ambiguous shape instead of fabricating",()=>{
  for(const [method,i] of cases){const p=planEmpiricalTransfer(emptyNetwork(),{method,mode:"insert",inputs:{...i,span_m:undefined,reach_m:undefined}});expect(p.status).toBe("HOLD");}
  const [a,i]=cases[0],net=insert(a,i);
  expect(buildMechanismGeometry(a,{...i,branch_wall_mm:60}).error).toBeTruthy();
  expect(buildMechanismGeometry(a,{...i,station_frac:.01}).error).toBeTruthy();
  expect(buildMechanismGeometry(a,{...i,route_z_m:2}).error).toBeTruthy();
  expect(buildMechanismGeometry("multiphase_slug",{...cases[1][1],bend_radius_m:5,bend_angle_deg:150}).error).toBeTruthy();
  expect(buildMechanismGeometry("cavitation",{...cases[3][1],device_kind:"orifice"}).error).toBeTruthy();
  const changed=structuredClone(net);changed.nodes[3].kind="anchor";
  const update=planEmpiricalTransfer(changed,{method:a,mode:"update",hostId:changed.segments[0].id,inputs:{...i,length_m:2}});
  expect(update.status).toBe("HOLD");expect(update.issues.some(x=>x.code==="TOPOLOGY")).toBe(true);
  const first=net.segments[0];
  expect(planEmpiricalTransfer(net,{method:a,mode:"update",hostId:net.segments[1].id,inputs:i}).status).toBe("HOLD");
  const protectedNet=structuredClone(net);protectedNet.segments[0].sourceBinding={componentId:"p",segmentId:"s",startAnchorId:"a",endAnchorId:"b"};
  expect(planEmpiricalTransfer(protectedNet,{method:a,mode:"update",hostId:first.id,inputs:i}).status).toBe("HOLD");
 });
 it("changes actual fitting geometry and refuses attached endpoints or non-pipe spans",()=>{
  const net=insert("b313_elbow",cases[5][1]),first=net.segments[0],r=readMechanismGeometry("b313_elbow",net,first)!;
  const p=planEmpiricalTransfer(net,{method:"b313_elbow",mode:"update",hostId:first.id,inputs:{...r.inputs,bend_angle_deg:90,bend_radius_m:.6}});
  expect(p.status,p.summary).toBe("READY");expect(p.network!.nodes[1].installed!.sizeMm).toBe(600);
  expect(installPiping(p.network!).bodies.get(net.nodes[1].id)!.sweep).toBeCloseTo(Math.PI/2,10);
  const connected=structuredClone(net),tail=connected.nodes[2];
  connected.nodes.push({id:"extra",label:"Extra",kind:"free",positionM:[0,10,8]});
  connected.segments.push({...connected.segments[1],id:"extra-span",startNodeId:tail.id,endNodeId:"extra"});
  expect(planEmpiricalTransfer(connected,{method:"b313_elbow",mode:"update",hostId:first.id,inputs:{...r.inputs,outlet_m:5}}).status).toBe("HOLD");
  const other=structuredClone(net);other.segments[0].componentClass="VALVE";
  expect(readMechanismGeometry("b313_elbow",other,other.segments[0])).toBeUndefined();
 });
 it("independent hand geometry, including installed clear face spans",()=>{
  const a=insert("aiv_t27",cases[0][1]),layout=installPiping(a);
  expect(a.nodes[1].positionM).toEqual([2.4000000000000004,0,0]);expect(a.nodes[3].positionM[2]).toBe(1.5);
  expect(layout.spans.get(a.segments[0].id)!.length).toBeCloseTo(2.4-.18,10);expect(layout.spans.get(a.segments[2].id)!.length).toBeCloseTo(1.5-.15,10);
  const s=insert("multiphase_slug",cases[1][1]),end=s.nodes[2].positionM;
  expect(end[0]).toBeCloseTo(5.5,10);expect(end[2]).toBeCloseTo(3*Math.sqrt(3)/2,10);
  expect(installPiping(s).spans.get(s.segments[0].id)!.length).toBeCloseTo(4-.45/Math.sqrt(3),10);
  const t=insert("transient",cases[2][1]);expect(t.nodes[1].positionM).toEqual([-Math.sqrt(75),3,4]);expect(t.segments[0].outerDiameterMm).toBeCloseTo(270);expect(t.segments[0].speedOfSoundMs).toBe(1200);
  const c=insert("cavitation",cases[3][1]);expect(installPiping(c).spans.get(c.segments[0].id)!.length).toBeCloseTo(1.4);expect(installPiping(c).spans.get(c.segments[1].id)!.length).toBeCloseTo(2.2);
 });
});
