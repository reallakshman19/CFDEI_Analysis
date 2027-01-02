import type {EmpiricalFieldMap,PipingNetworkSpec as Net,PipingNodeSpec as Node,PipingSegmentSpec as Span,Vec3} from "@g3d/core-contracts";
import {numberInput,positive,type TransferMethod} from "./empiricalTransferValidation";

/** Explicit bounded local geometry, separate from empirical source loads and solver eligibility.
 * Chords locate intersections; fitting face takeouts are independently supplied. */
export type GeometryMethod="aiv_t27"|"multiphase_slug"|"transient"|"cavitation"|"bs7608_fatigue"|"b313_elbow";
export const geometryMethods:GeometryMethod[]=["aiv_t27","multiphase_slug","transient","cavitation","bs7608_fatigue","b313_elbow"];
export const isExplicitGeometryMethod=(m:TransferMethod):m is GeometryMethod=>geometryMethods.includes(m as GeometryMethod);
type Point={p:Vec3;kind:Node["kind"];label:string;installed?:Node["installed"];branchOdMm?:number};
type Edge={a:number;b:number;od:number;t:number;label:string};
export type LocalGeometry={points:Point[];edges:Edge[];note:string};
export type GeometryResult={geometry:LocalGeometry;error?:never}|{geometry?:never;error:string};
const near=(a:number,b:number)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
const difference=(a:Vec3,b:Vec3):Vec3=>a.map((v,j)=>v-b[j]) as Vec3;
const length=(a:Vec3)=>Math.hypot(...a);
const point=(p:Vec3,label:string,kind:Node["kind"]="free"):Point=>({p,label,kind});
const edge=(a:number,b:number,od:number,t:number,label:string):Edge=>({a,b,od,t,label});
const fail=(error:string):GeometryResult=>({error});
export function geometryFieldKeys(m:GeometryMethod):string[]{
 switch(m){
 case "aiv_t27":return ["main_od_mm","main_wall_mm","branch_od_mm","branch_wall_mm","span_m","length_m","station_frac","tee_run_takeout_mm","tee_branch_takeout_mm"];
 case "multiphase_slug":return ["od_m","wall_m","span_m","outlet_m","bend_angle_deg","bend_radius_m"];
 case "transient":return ["pipe_id_m","wall_m","reach_m","route_z_m","elev_y_m","axis_x_sign"];
 case "cavitation":return ["pipe_id_m","wall_m","span_m","station_frac","valve_ftf_mm","valve_body_od_mm"];
 case "b313_elbow":return ["od_mm","wall_mm","span_m","outlet_m","bend_angle_deg","bend_radius_m"];
 case "bs7608_fatigue":return ["od_mm","wall_mm","span_m","route_z_m","elev_y_m","axis_x_sign"];
 }
}
export function buildMechanismGeometry(m:GeometryMethod,i:EmpiricalFieldMap):GeometryResult{
 const n=(k:string)=>numberInput(i,k);
 const needed=geometryFieldKeys(m).filter(k=>n(k)===undefined);
 if(needed.length)return fail("This study does not define a complete editable "+m+" geometry. Enter explicit "+needed.join(", ")+". No illustrative dimensions transferred.");
 if(["aiv_t27","multiphase_slug","cavitation"].includes(m)&&["route_z_m","elev_y_m","axis_x_sign"].some(k=>i[k]!==undefined&&i[k]!==""&&(n(k)===undefined||!near(n(k)!,k==="axis_x_sign"?1:0))))return fail("This bounded local pattern uses a +X inlet and XZ plane. Set both route offsets to zero and axial sign +1, or author an arbitrary route in 3D.");
 const od=m==="aiv_t27"?n("main_od_mm")!:(m==="bs7608_fatigue"||m==="b313_elbow")?n("od_mm")!:m==="multiphase_slug"?n("od_m")!*1000:(n("pipe_id_m")!+2*n("wall_m")!)*1000;
 const t=m==="aiv_t27"?n("main_wall_mm")!:(m==="bs7608_fatigue"||m==="b313_elbow")?n("wall_mm")!:n("wall_m")!*1000;
 const L=n(m==="transient"?"reach_m":"span_m")!;
 if(!positive(od,t,L)||od<=2*t)return fail("Invalid pipe annulus or chord length.");
 const root=point([0,0,0],"Inlet"),out=point([L,0,0],"Outlet");
 if(m==="aiv_t27"){
  const bo=n("branch_od_mm")!,bt=n("branch_wall_mm")!,bl=n("length_m")!,f=n("station_frac")!,r=n("tee_run_takeout_mm")!,b=n("tee_branch_takeout_mm")!;
  if(!positive(bo,bt,bl,r,b)||bo<=2*bt||bo>od||f<=0||f>=1||L*Math.min(f,1-f)<=r/1000||bl<=b/1000)return fail("Invalid tee annuli, station or overlapping face takeouts.");
  const tee=point([L*f,0,0],"AIV tee","tee");
  tee.branchOdMm=bo;tee.installed={kind:"tee",sizeMm:r,branchMm:b,reference:"User-entered EI local tee dimensions"};
  return {geometry:{points:[root,tee,out,point([L*f,0,bl],"Branch end")],edges:[edge(0,1,od,t,"Main inlet"),edge(1,2,od,t,"Main outlet"),edge(1,3,bo,bt,"Branch")],note:"Explicit local +X header and perpendicular +Z tee. Acoustic source location, trim, support and weld qualification are not inferred."}};
 }
 if(m==="multiphase_slug"||m==="b313_elbow"){
  const angle=n("bend_angle_deg")!,radius=n("bend_radius_m")!,outlet=n("outlet_m")!,theta=angle*Math.PI/180,takeout=radius*Math.tan(theta/2);
  if(!positive(angle,radius,outlet)||angle>=179.99||radius*1000<=od/2||Math.min(L,outlet)<=takeout)return fail("Elbow radius/angle and both centreline chords must leave positive clear spans.");
  const plane=m==="multiphase_slug"?"XZ":i.bend_plane;
  if(!["XY","XZ","YZ"].includes(String(plane)))return fail("Select an explicit elbow plane.");
  const coord=(u:number,v:number):Vec3=>plane==="XY"?[u,v,0]:plane==="YZ"?[0,u,v]:[u,0,v];
  const bend=point(coord(L,0),"Elbow","elbow");bend.installed={kind:"elbow",sizeMm:radius*1000,reference:"User-entered elbow radius"};
  return {geometry:{points:[root,bend,point(coord(L+outlet*Math.cos(theta),outlet*Math.sin(theta)),"Outlet")],edges:[edge(0,1,od,t,"Inlet leg"),edge(1,2,od,t,"Outlet leg")],note:m==="multiphase_slug"?"Explicit +X inlet, positive XZ turn. Two-phase force/time history requires separate source qualification.":"Explicit elbow chords and radius in "+plane+". SIF and material/load qualification remain study-owned."}};
 }
 if(m==="cavitation"){
  const f=n("station_frac")!,ftf=n("valve_ftf_mm")!,body=n("valve_body_od_mm")!;
  if(i.device_kind!=="valve"||!(f>0&&f<1)||!positive(ftf,body)||body<od||L*Math.min(f,1-f)<=ftf/2000)return fail("Valve route requires valve device, valid body OD, station and positive clear lengths. No orifice/trim inferred.");
  const valve=point([L*f,0,0],"Control valve","valve");valve.installed={kind:"valve",sizeMm:ftf,bodyOdMm:body,reference:"User-entered inline valve dimensions"};
  return {geometry:{points:[root,valve,out],edges:[edge(0,1,od,t,"Valve upstream"),edge(1,2,od,t,"Valve downstream")],note:"Explicit +X inline valve body. Actual trim, pressure recovery and CFD geometry remain unverified."}};
 }
 const y=n("elev_y_m")!,z=n("route_z_m")!,sign=n("axis_x_sign")!,sq=L*L-y*y-z*z;
 if(sq<0||![1,-1].includes(sign))return fail("Inconsistent chord and offsets, or axial sign must be +1 or -1.");
 out.p=[sign*Math.sqrt(sq),y,z];
 return {geometry:{points:[root,out],edges:[edge(0,1,od,t,"Study pipe")],note:m==="transient"?"Explicit hydraulic reach. Reservoir, event pressure and waveform are study inputs, not invented geometry.":"Explicit fatigue host pipe only; actual weld geometry, class, toe and stress history remain study-owned and unqualified."}};
}

export type GeometryBinding={inputs:EmpiricalFieldMap;nodes:Node[];spans:Span[]};
export function readMechanismGeometry(m:GeometryMethod,net:Net,host:Span):GeometryBinding|undefined{
 const plain=(s:Span)=>(!s.componentClass||s.componentClass==="PIPE")&&!s.componentGraphic;
 if(!plain(host))return;
 const map=new Map(net.nodes.map(n=>[n.id,n])),a=map.get(host.startNodeId),b=map.get(host.endNodeId);
 if(!a||!b)return;const delta=difference(b.positionM,a.positionM),L=length(delta);
 if(!positive(L,host.wallThicknessMm,host.outerDiameterMm)||host.outerDiameterMm<=2*host.wallThicknessMm)return;
 const nodes=[a,b],spans=[host],i:EmpiricalFieldMap={},same=(s:Span)=>near(s.outerDiameterMm,host.outerDiameterMm)&&near(s.wallThicknessMm,host.wallThicknessMm);
 const links=(id:string)=>net.segments.filter(s=>s.startNodeId===id||s.endNodeId===id);
 const outgoing=(id:string)=>links(id).filter(s=>s.startNodeId===id);
 if(m==="transient"||m==="bs7608_fatigue"){
  Object.assign(i,m==="transient"?{pipe_id_m:(host.outerDiameterMm-2*host.wallThicknessMm)/1000,wall_m:host.wallThicknessMm/1000,reach_m:L}:{od_mm:host.outerDiameterMm,wall_mm:host.wallThicknessMm,span_m:L},{route_z_m:delta[2],elev_y_m:delta[1],axis_x_sign:Math.sign(delta[0])||1});
 }else if(m==="b313_elbow"){
  if(b.kind!=="elbow"||b.installed?.kind!=="elbow"||links(b.id).length!==2)return;
  const next=outgoing(b.id);if(next.length!==1||!same(next[0]))return;
  const s=next[0],end=map.get(s.endNodeId);if(!end)return;const q=difference(end.positionM,b.positionM);
  const plane=delta[0]>0&&near(delta[1],0)&&near(delta[2],0)?(q[1]>0&&near(q[2],0)?"XY":q[2]>0&&near(q[1],0)?"XZ":undefined):delta[1]>0&&near(delta[0],0)&&near(delta[2],0)&&q[2]>0&&near(q[0],0)?"YZ":undefined;
  if(!plane)return;const axes=plane==="XY"?[0,1]:plane==="YZ"?[1,2]:[0,2];
  Object.assign(i,{od_mm:host.outerDiameterMm,wall_mm:host.wallThicknessMm,span_m:L,outlet_m:length(q),bend_angle_deg:Math.atan2(q[axes[1]],q[axes[0]])*180/Math.PI,bend_radius_m:b.installed.sizeMm/1000,bend_plane:plane});
  nodes.push(end);spans.push(s);
 }else{
  if(!near(delta[1],0)||!near(delta[2],0)||delta[0]<=0)return;
  const next=outgoing(b.id);
  if(m==="aiv_t27"){
   if(b.kind!=="tee"||b.installed?.kind!=="tee"||links(b.id).length!==3||next.length!==2)return;
   const main=next.find(s=>{const e=map.get(s.endNodeId);if(!e)return false;const q=difference(e.positionM,b.positionM);return q[0]>0&&near(q[1],0)&&near(q[2],0)&&same(s);});
   const branch=next.find(s=>s!==main),end=main&&map.get(main.endNodeId),tip=branch&&map.get(branch.endNodeId);
   if(!main||!branch||!end||!tip)return;const h=difference(end.positionM,a.positionM),v=difference(tip.positionM,b.positionM);
   if(!near(v[0],0)||!near(v[1],0)||v[2]<=0)return;
   Object.assign(i,{main_od_mm:host.outerDiameterMm,main_wall_mm:host.wallThicknessMm,branch_od_mm:branch.outerDiameterMm,branch_wall_mm:branch.wallThicknessMm,span_m:h[0],station_frac:L/h[0],length_m:v[2],tee_run_takeout_mm:b.installed.sizeMm,tee_branch_takeout_mm:b.installed.branchMm});
   nodes.push(end,tip);spans.push(main,branch);
  }else{
   if(links(b.id).length!==2||next.length!==1||!same(next[0]))return;
   const s=next[0],end=map.get(s.endNodeId);if(!end)return;const q=difference(end.positionM,b.positionM);
   if(!near(q[1],0))return;
   if(m==="multiphase_slug"){
    if(b.kind!=="elbow"||b.installed?.kind!=="elbow"||q[2]<=0)return;
    Object.assign(i,{od_m:host.outerDiameterMm/1000,wall_m:host.wallThicknessMm/1000,span_m:L,outlet_m:length(q),bend_angle_deg:Math.atan2(q[2],q[0])*180/Math.PI,bend_radius_m:b.installed.sizeMm/1000});
   }else{
    if(b.kind!=="valve"||b.installed?.kind!=="valve"||q[0]<=0||!near(q[2],0))return;
    Object.assign(i,{device_kind:"valve",pipe_id_m:(host.outerDiameterMm-2*host.wallThicknessMm)/1000,wall_m:host.wallThicknessMm/1000,span_m:L+q[0],station_frac:L/(L+q[0]),valve_ftf_mm:b.installed.sizeMm,valve_body_od_mm:b.installed.bodyOdMm});
   }
   nodes.push(end);spans.push(s);
  }
 }
 if(["aiv_t27","multiphase_slug","cavitation"].includes(m))Object.assign(i,{route_z_m:0,elev_y_m:0,axis_x_sign:1});
 if(!spans.every(plain)||!buildMechanismGeometry(m,i).geometry)return;
 return {inputs:i,nodes,spans};
}
