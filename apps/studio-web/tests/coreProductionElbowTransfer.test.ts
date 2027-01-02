import {describe,it,expect} from "vitest";
import {installPiping} from "@g3d/core-contracts";
import {insertEmpiricalIntoPipingNetwork} from "../src/ui/empirical/empiricalToPipingPreview";
import {emptyNetwork} from "../src/ui/piping/modelCommands";
const base={od_mm:273.05,wall_mm:9.27,bend_radius_m:0.381,pressure_bar:35,moment_nm:8500};
const dirs=(p:number[],q:number[])=>{const d=p.map((v,i)=>v-q[i]);const n=Math.hypot(...d);return d.map(x=>x/n);};
function verify(plane:string,angle:number,inlet:number[],outlet:number[]){
 const old=emptyNetwork();
 const inserted=insertEmpiricalIntoPipingNetwork(old,"b313_elbow",{...base,bend_plane:plane,bend_angle_deg:angle},undefined,undefined,true)!;
 expect(inserted).not.toBeNull();
 const net=inserted.network, elbow=net.nodes.find(n=>n.kind==="elbow")!;
 expect(net.nodes).toHaveLength(old.nodes.length+2);
 expect(net.segments).toHaveLength(2);
 const a=net.segments.find(s=>s.endNodeId===elbow.id)!,b=net.segments.find(s=>s.startNodeId===elbow.id)!;
 const start=net.nodes.find(n=>n.id===a.startNodeId)!,end=net.nodes.find(n=>n.id===b.endNodeId)!;
 const u=dirs(elbow.positionM,start.positionM),v=dirs(end.positionM,elbow.positionM);
 for(let k=0;k<3;k++){expect(u[k]).toBeCloseTo(inlet[k],10);expect(v[k]).toBeCloseTo(outlet[k],10);}
 const layout=installPiping(net),body=layout.bodies.get(elbow.id)!;
 expect(layout.issues).toEqual([]);
 expect(body.sweep! * 180 / Math.PI).toBeCloseTo(angle,8);
 expect(body.radiusMm).toBe(381);
 // Intersection-to-tangent distance, independently derived from R tan(theta/2).
 const tangent=0.381*Math.tan(angle*Math.PI/360);
 for(const p of body.ports)expect(Math.hypot(...p.point.map((x,k)=>x-elbow.positionM[k]))).toBeCloseTo(tangent,9);
 for(const s of net.segments){expect(s.outerDiameterMm).toBe(base.od_mm);expect(s.wallThicknessMm).toBe(base.wall_mm);expect(s.operatingPressurePa).toBe(3.5e6);expect(s.schedule).toBe("Custom");}
 return {old,net};
}
describe("CORE03 explicit empirical elbow geometry transfer",()=>{
 it("C1 XY 45° preserves the two specified directions and tangent takeout",()=>verify("XY",45,[1,0,0],[Math.SQRT1_2,Math.SQRT1_2,0]));
 it("C2 XZ 90° unchanged physically",()=>verify("XZ",90,[1,0,0],[0,0,1]));
 it("C3 YZ 135° uses actual YZ plane and obtuse turn",()=>verify("YZ",135,[0,1,0],[0,-Math.SQRT1_2,Math.SQRT1_2]));
 it("C4 175° template has finite non-overlapping tangents",()=>verify("XY",175,[1,0,0],[Math.cos(175*Math.PI/180),Math.sin(175*Math.PI/180),0]));
 it("C5 missing, 0, 180°, unsupported plane and impossible radius never fabricate a corner",()=>{
  const net=emptyNetwork(),json=JSON.stringify(net);
  for(const edit of [{bend_angle_deg:""},{bend_angle_deg:0},{bend_angle_deg:180},{bend_plane:"not-plane"},{bend_radius_m:0.01},{od_mm:""},{wall_mm:0}])
   expect(insertEmpiricalIntoPipingNetwork(net,"b313_elbow",{...base,bend_angle_deg:90,bend_plane:"XY",...edit},undefined,undefined,true)).toBeNull();
  expect(JSON.stringify(net)).toBe(json);
 });
 it("C6 explicit zero pressure remains exactly zero, no 20bar substitution",()=>{
  const net=insertEmpiricalIntoPipingNetwork(emptyNetwork(),"b313_elbow",{...base,bend_angle_deg:90,bend_plane:"XY",pressure_bar:0},undefined,undefined,true)!.network;
  expect(net.segments.map(s=>s.operatingPressurePa)).toEqual([0,0]);
 });
 it("G1 existing model is not mutated and previous span records are unchanged",()=>{
  const old=emptyNetwork(), first=insertEmpiricalIntoPipingNetwork(old,"fit",{od_m:.1683,wall_m:.00711,span_m:4,density_kg_m3:4,velocity_m_s:8,pressure_barg:0},undefined,undefined,true)!.network;
  const before=JSON.stringify(first),beforeSpans=JSON.stringify(first.segments);
  const result=insertEmpiricalIntoPipingNetwork(first,"b313_elbow",{...base,bend_angle_deg:45,bend_plane:"XZ"},first.nodes[1].id,first.segments[0].id,true)!;
  expect(JSON.stringify(first)).toBe(before);
  expect(JSON.stringify(result.network.segments.slice(0,first.segments.length))).toBe(beforeSpans);
 });
 it("G2 explicit matching line class retains its schedule without guessing a custom OD",()=>{
  const old={...emptyNetwork(),lineClass:{nps:"10",schedule:"40"}};
  const net=insertEmpiricalIntoPipingNetwork(old,"b313_elbow",{...base,od_mm:273.1,bend_angle_deg:90,bend_plane:"XY"},undefined,undefined,true)!.network;
  expect(net.segments.map(s=>s.schedule)).toEqual(["40","40"]);
 });
});
