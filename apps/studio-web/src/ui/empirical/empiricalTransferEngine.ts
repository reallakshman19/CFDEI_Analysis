import {installPiping} from "@g3d/core-contracts";
import {buildMechanismGeometry,isExplicitGeometryMethod,readMechanismGeometry,type GeometryMethod} from "./mechanismAuthoringGeometry";
import type {EmpiricalFieldMap,PipingNetworkSpec,PipingNodeSpec,PipingSegmentSpec,Vec3} from "@g3d/core-contracts";
import {lookupAsmeB1610Valve,lookupPipeCatalogSection,matchCatalogNps} from "../piping/pipingSpecCatalog";
import {newId} from "../piping/modelCommands";
import {acceptTransfer,numberInput,positive,transferKey,validateTransfer,type TransferIntent,type TransferIssue,type TransferMethod,type TransferPlan} from "./empiricalTransferValidation";

type Context=ReturnType<typeof validateTransfer>;
type Candidate={network:PipingNetworkSpec;summary:string};
const finite=(...v:(number|undefined)[])=>v.every(n=>typeof n==="number"&&Number.isFinite(n));
const mm=(v:number|undefined)=>v===undefined?undefined:v*1000;
function dimension(i:EmpiricalFieldMap,method:TransferMethod){
 return method==="aiv_t27"?[numberInput(i,"main_od_mm"),numberInput(i,"main_wall_mm")]:
 method==="b313_elbow"||method==="bs7608_fatigue"?[numberInput(i,"od_mm"),numberInput(i,"wall_mm")]:
 [mm(numberInput(i,"od_m")),mm(numberInput(i,"wall_m"))];
}
function routeVector(i:EmpiricalFieldMap,old?:Vec3):Vec3|undefined{
 const L=numberInput(i,"span_m"),dy=numberInput(i,"elev_y_m")??old?.[1]??0,dz=numberInput(i,"route_z_m")??old?.[2]??0;
 if(!positive(L)||!finite(dy,dz)||i.elev_y_m!==undefined&&numberInput(i,"elev_y_m")===undefined||i.route_z_m!==undefined&&numberInput(i,"route_z_m")===undefined)return;
 const square=L!**2-dy**2-dz**2;if(square< -1e-10)return;
 const sign=numberInput(i,"axis_x_sign")??(Math.sign(old?.[0]??1)||1);if(sign!==1&&sign!==-1)return;
 return [sign*Math.sqrt(Math.max(0,square)),dy,dz];
}
function attachValues(method:TransferMethod,i:EmpiricalFieldMap,c:Context,existing?:PipingNodeSpec):Partial<PipingNodeSpec>|undefined{
 const L=numberInput(i,"length_m");
 if(method==="fip_t26"){
  if(existing?.kind==="dead_leg"&&existing.deadLeg?.geometryAuthority!=="EXPLICIT_ATTACHMENT"){c.hold("MATERIALIZED_BRANCH","This dead leg is derived from an installed branch segment. Edit its actual geometry in 3D, not the attachment dimensions.");return;}
  const d=numberInput(i,"diameter_m");if(!positive(L,d)){c.hold("GEOMETRY","Enter positive dead-leg length and branch ID.");return;}
  const main=numberInput(i,"main_id_m"),hostBore=(c.host!.outerDiameterMm-2*c.host!.wallThicknessMm)/1000;
  if(main!==undefined&&Math.abs(main-hostBore)>.0001){c.hold("HOST_BORE","Dead-leg source main bore disagrees with the selected host. Re-link or review the correct host.");return;}
  const ec=numberInput(i,"end_correction_factor");let chamfer=existing?.deadLeg?.chamferedEntrance;
  if(!existing&&(ec===.4||ec===.45))chamfer=ec===.45;
  if(!existing&&chamfer===undefined){c.review("DEAD_LEG_ASSUMPTION","Entrance chamfer unspecified; review template assumption of unchamfered entrance.");chamfer=false;}
  return {deadLeg:{...existing?.deadLeg,geometryAuthority:"EXPLICIT_ATTACHMENT" as const,lengthM:L!,branchIdMm:d!*1000,...(chamfer!==undefined?{chamferedEntrance:chamfer}:{}),hostSegmentId:c.host!.id}};
 }
 if(method==="sbc"){
  const od=numberInput(i,"od_m"),id=numberInput(i,"id_m"),mass=existing?.sbc?.cantileverMassKg??numberInput(i,"tip_mass_kg");
  if(!positive(L,od,id)||id!>=od!||mass===undefined||mass<0){c.hold("GEOMETRY","Enter valid SBC OD, bore, length and nonnegative tip mass.");return;}
  const braced=existing?.sbc?.bracedTwoPlanes??(typeof i.braced_two_planes==="boolean"?i.braced_two_planes:undefined);
  const socket=existing?.sbc?.socketWelded??(typeof i.socket_welded==="boolean"?i.socket_welded:undefined);
  if(braced===undefined||socket===undefined)c.review("SBC_ASSUMPTION","Template assumes unbraced and non-socket-welded unless specified; engineering mounting/weld qualification remains HOLD.");
  return {sbc:{...existing?.sbc,branchOdMm:od!*1000,branchWallMm:(od!-id!)*500,overhangLengthM:L!,cantileverMassKg:mass,bracedTwoPlanes:braced??false,socketWelded:socket??false,hostSegmentId:c.host!.id}};
 }
 const ptc=method==="thermowell_ptc193",length=mm(ptc?numberInput(i,"insertion_m"):L),root=ptc?numberInput(i,"root_od_mm"):mm(numberInput(i,"root_od_m")),tip=ptc?numberInput(i,"tip_od_mm"):mm(numberInput(i,"tip_od_m")),bore=ptc?numberInput(i,"bore_id_mm"):mm(numberInput(i,"bore_m"));
 if(!positive(length,root,tip,bore)||bore!>=Math.min(root!,tip!)){c.hold("GEOMETRY","Enter valid thermowell insertion, root/tip OD and bore.");return;}
 const requested=i.shape??existing?.thermowell?.shape;let shape:NonNullable<PipingNodeSpec["thermowell"]>["shape"]|undefined=requested==="straight"||requested==="tapered"||requested==="stepped"?requested:undefined;
 if(!shape){shape=root===tip?"straight":"tapered";c.review("TW_SHAPE","Review geometry-derived thermowell shape: "+shape+".");}
 if(shape==="straight"&&Math.abs(root!-tip!)>1e-8){c.hold("GEOMETRY","Straight thermowell requires equal root and tip OD.");return;}
 const reduced=mm(numberInput(i,"reduced_length_m"))??existing?.thermowell?.reducedLengthMm;
 if(shape==="stepped"&&(!positive(reduced)||reduced!>=length!)){c.hold("GEOMETRY","Stepped thermowell requires a valid reduced length.");return;}
 return {thermowell:{...existing?.thermowell,shape,lengthMm:length!,rootOdMm:root!,tipOdMm:tip!,boreMm:bore!,...(shape==="stepped"?{reducedLengthMm:reduced}:{}),hostSegmentId:c.host!.id}};
}
function explicitMechanism(net:PipingNetworkSpec,intent:TransferIntent,c:Context,method:GeometryMethod):Candidate|undefined{
 const i=intent.inputs,plan=buildMechanismGeometry(method,i);
 if(!plan.geometry){c.hold("SOURCE_GEOMETRY",plan.error);return;}
 const g=plan.geometry,old=intent.mode==="update"?readMechanismGeometry(method,net,c.host!):undefined;
 if(intent.mode==="update"&&!old){c.hold("TOPOLOGY","Select the inlet of a matching explicit local geometry; arbitrary/ambiguous topology remains model-owned.");return;}
 const root=old?.nodes[0]??c.node,origin=root?.positionM??[0,0,0],nodeIds=g.points.map((_,j)=>old?.nodes[j]?.id??(j===0?root?.id:undefined)??newId("node"));
 const spanIds=g.edges.map((_,j)=>old?.spans[j]?.id??newId("seg"));
 const close=(a:number,b:number)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
 if(!old&&root){
  const adjoining=net.segments.filter(s=>s.startNodeId===root.id||s.endNodeId===root.id);
  if(adjoining.length){
   const e=g.edges[0],v=g.points[e.b].p,prev=adjoining[0],other=net.nodes.find(n=>n.id===(prev.startNodeId===root.id?prev.endNodeId:prev.startNodeId));
   const q=other?.positionM.map((x,j)=>root.positionM[j]-x)??[],len=Math.hypot(...q)*Math.hypot(...v);
   if(adjoining.length!==1||root.installed||!other||!len||q.reduce((sum,x,j)=>sum+x*v[j],0)/len<.999999||!close(prev.outerDiameterMm,e.od)||!close(prev.wallThicknessMm,e.t)){c.hold("TOPOLOGY","This local pattern cannot append without an explicit matching collinear connection; author the junction/transition in 3D.");return;}
  }
 }
 const scope=new Set(spanIds);
 const moving=(a:Vec3,b:Vec3)=>a.some((v,j)=>!close(v,b[j]));
 const nodes=g.points.map((p,j):PipingNodeSpec=>{
  const existing=old?.nodes[j]??(j===0?root:undefined),position=p.p.map((v,k)=>origin[k]+v) as Vec3;
  if(existing){
   if(j>0&&moving(existing.positionM,position)&&(net.segments.some(s=>!scope.has(s.id)&&(s.startNodeId===existing.id||s.endNodeId===existing.id))||existing.supports?.length||existing.sbc||existing.deadLeg||existing.thermowell||existing.acousticSource||existing.kind==="anchor"||existing.kind==="guide"))c.hold("TOPOLOGY","Cannot move "+existing.label+" with adjoining geometry, restraints or attachments. Edit in 3D.");
   if(j===0)return existing;
   const changedPart=p.installed&&(!close(existing.installed?.sizeMm??NaN,p.installed.sizeMm)||(p.installed.branchMm!==undefined&&!close(existing.installed?.branchMm??NaN,p.installed.branchMm))||(p.installed.bodyOdMm!==undefined&&!close(existing.installed?.bodyOdMm??NaN,p.installed.bodyOdMm)));
   return {...existing,...(moving(existing.positionM,position)?{positionM:position}:{}),...(changedPart&&p.installed?{installed:{...existing.installed,...p.installed,reference:"Reviewed 2D fitting-dimension update"}}:{}),...(p.branchOdMm!==undefined&&p.branchOdMm!==existing.branchOdMm?{branchOdMm:p.branchOdMm}:{})};
  }
  return {id:nodeIds[j],label:p.label,kind:p.kind,positionM:position,...(p.installed?{installed:p.installed}:{}),...(p.branchOdMm!==undefined?{branchOdMm:p.branchOdMm}:{})};
 });
 const spans=g.edges.map((e,j):PipingSegmentSpec=>{
  const existing=old?.spans[j];
  if(existing){
   if(close(existing.outerDiameterMm,e.od)&&close(existing.wallThicknessMm,e.t))return existing;
   if(existing.componentClass&&existing.componentClass!=="PIPE"||existing.componentGraphic){c.hold("SECTION","Non-plain source component section must be edited in 3D.");return existing;}
   return {...existing,outerDiameterMm:e.od,wallThicknessMm:e.t,npsLabel:"OD "+e.od+" mm",schedule:"Custom",sectionSource:"Reviewed explicit method geometry"};
  }
  // Preserve explicit source phase and speed when physically usable; not invent an acoustic/slug load.
  const source={...i,...(method==="transient"?{sound_m_s:i.wave_speed_m_s}:{}),...(method==="multiphase_slug"?{phase:"two_phase"}:{})};
  return {id:spanIds[j],label:e.label,startNodeId:nodeIds[e.a],endNodeId:nodeIds[e.b],outerDiameterMm:e.od,wallThicknessMm:e.t,npsLabel:"OD "+e.od+" mm",schedule:"Custom",sectionSource:"Explicit EI local authoring; "+g.note,...service(source,method,c.host,c,e.od,e.t)};
 });
 if(c.issues.some(x=>x.severity==="HOLD"))return;
 const byNode=new Map(nodes.map(n=>[n.id,n])),bySpan=new Map(spans.map(s=>[s.id,s]));
 const candidate={...net,nodes:[...net.nodes.map(n=>byNode.get(n.id)??n),...nodes.filter(n=>!net.nodes.some(o=>o.id===n.id))],segments:[...net.segments.map(s=>bySpan.get(s.id)??s),...spans.filter(s=>!net.segments.some(o=>o.id===s.id))]};
 const prior=new Set(installPiping(net).issues.map(x=>JSON.stringify(x)));
 const issues=installPiping(candidate).issues.filter(x=>!prior.has(JSON.stringify(x)));
 if(issues.length){for(const x of issues)c.hold("FITTING",x.message);return;}
 if(intent.mode==="insert")c.review("LOCAL_GEOMETRY",g.note+" Service assumptions and source limitations remain visible.");
 return {network:candidate,summary:(intent.mode==="insert"?"Inserted explicit local geometry: ":"Updated bound local geometry: ")+g.note};
}
function update(net:PipingNetworkSpec,intent:TransferIntent,c:Context):Candidate|undefined{
 const {method,inputs:i}=intent,s=c.host!,start=net.nodes.find(n=>n.id===s.startNodeId)!,end=net.nodes.find(n=>n.id===s.endNodeId)!;
 if(c.kind){const a=attachValues(method,i,c,c.attachment);if(!a)return;return {network:{...net,nodes:net.nodes.map(n=>n.id===c.attachment!.id?{...n,...a}:n)},summary:"Updated bound "+c.kind+" at "+c.attachment!.label};}
 if(isExplicitGeometryMethod(method))return explicitMechanism(net,intent,c,method);
 const [od,t]=dimension(i,method);if(!positive(od,t)||od!<=2*t!){c.hold("GEOMETRY","Enter valid explicit OD and wall.");return;}
 let nodes=net.nodes;
 if(["fit","mechanical","multiphase_slug"].includes(method)){
  const old=end.positionM.map((v,j)=>v-start.positionM[j]) as Vec3,delta=routeVector(i,old);
  if(!delta){c.hold("GEOMETRY","Requested span and offsets are inconsistent or missing.");return;}
  const point=start.positionM.map((v,j)=>v+delta[j]) as Vec3;
  if(point.some((v,j)=>Math.abs(v-end.positionM[j])>1e-8)){
   if(net.segments.some(p=>p.id!==s.id&&(p.startNodeId===end.id||p.endNodeId===end.id))){c.hold("TOPOLOGY","End is connected to another span; edit via the 3D model.");return;}
   nodes=nodes.map(n=>n.id===end.id?{...n,positionM:point}:n);
  }
 }
 const changed=od!==s.outerDiameterMm||t!==s.wallThicknessMm;
 const segment=changed?{...s,outerDiameterMm:od!,wallThicknessMm:t!,sectionSource:"Reviewed 2D geometry update",schedule:"Custom",npsLabel:"OD "+od+" mm"}:s;
 return {network:{...net,nodes,segments:net.segments.map(p=>p.id===s.id?segment:p)},summary:"Updated geometry only for "+s.label+"; existing process inputs preserved."};
}
function service(i:EmpiricalFieldMap,method:TransferMethod,host:PipingSegmentSpec|undefined,c:Context,od:number,t:number){
 const read=(key:string, fallback:number, message:string,other?:number)=>{
  const input=numberInput(i,key);
  if(input!==undefined)return input;
  if(i[key]!==undefined&&i[key]!==""){c.hold("SERVICE","Invalid "+key+".");return 0;}
  if(other!==undefined){c.review("INHERIT",key+" inherited from selected host: "+other+".");return other;}
  c.review("TEMPLATE_SERVICE",message+": "+fallback+" (template assumption, not source).");return fallback;
 };
 const rho=read(method==="mechanical"?"contents_kg_m3":"density_kg_m3",24,"Fluid density kg/m³",host?.fluidDensityKgM3);
 // Explicit velocity, or mass flow and geometry determine it. Never use a truthy fallback.
 let velocity=numberInput(i,"velocity_m_s");
 const mass=numberInput(i,"mass_flow_kg_s");
 if(method==="fit"&&i.flow_basis==="mass_flow"){
  if(mass===undefined||rho<=0||mass<0){c.hold("FLOW_BASIS","Mass-flow basis selected but valid mass flow/density is missing.");}
  else{const derived=mass/(rho*Math.PI*((od-2*t)/2000)**2);if(velocity!==undefined&&Math.abs(velocity-derived)>1e-8)c.review("FLOW_BASIS","Selected mass-flow basis gives "+derived+" m/s; separate entered velocity "+velocity+" m/s will not be used. Review this conflict.");velocity=derived;}
 }
 if(velocity===undefined)velocity=read("velocity_m_s",12,"Fluid velocity m/s",host?.fluidVelocityMs);
 const p1=numberInput(i,"pressure_bar"),p2=numberInput(i,"pressure_barg");
 if(p1!==undefined&&p2!==undefined&&p1!==p2)c.hold("PRESSURE_BASIS","Conflicting gauge pressure fields. Reconcile before transfer.");
 const pressureKey=i.pressure_bar!==undefined&&i.pressure_bar!==""?"pressure_bar":"pressure_barg";
 const p=read(pressureKey,20,"Operating gauge pressure bar",host===undefined?undefined:host.operatingPressurePa/1e5);
 const sound=read("sound_m_s",420,"Speed of sound m/s",host?.speedOfSoundMs);
 const phase=i.phase;let fluidPhase:PipingSegmentSpec["fluidPhase"];
 if(phase==="liquid"||phase==="gas"||phase==="two_phase"||phase==="unknown")fluidPhase=phase;
 else if(phase==="multiphase")fluidPhase="two_phase";
 else {fluidPhase=host?.fluidPhase??"unknown";c.review("TEMPLATE_SERVICE","Fluid phase "+fluidPhase+"; confirm or specify actual phase.");}
 if(rho<0||velocity<0||p<0||sound<=0)c.hold("SERVICE","Fluid density, velocity, pressure and sound speed must lie in the supported domain.");
 const sup=i.support;const supportClass=sup==="stiff"||sup==="medium_stiff"||sup==="medium"||sup==="flexible"?sup:host?.supportClass??"medium";
 if(sup===undefined)c.review("TEMPLATE_SERVICE","Support class "+supportClass+"; not a structural restraint law.");
 return {fluidPhase,fluidDensityKgM3:rho,fluidVelocityMs:velocity,speedOfSoundMs:sound,operatingPressurePa:p*1e5,supportClass,fluidViscosityPaS:numberInput(i,"viscosity_pa_s")??host?.fluidViscosityPaS};
}
function insert(net:PipingNetworkSpec,intent:TransferIntent,c:Context):Candidate|undefined{
 const {method,inputs:i}=intent,attach=c.node;
 if(c.kind){const a=attachValues(method,i,c);if(!a||!attach)return;return {network:{...net,nodes:net.nodes.map(n=>n.id===attach.id?{...n,...a}:n)},summary:"Inserted "+c.kind+" at "+attach.label+" on explicitly selected host."};}
 const legacyCatalogValve=method==="cavitation"&&i.pipe_id_m===undefined&&i.valve_ftf_mm===undefined&&i.valve_body_od_mm===undefined&&positive(numberInput(i,"od_m"),numberInput(i,"wall_m"),numberInput(i,"span_m"));
 if(isExplicitGeometryMethod(method)&&!legacyCatalogValve&&(method!=="b313_elbow"||i.span_m!==undefined||i.outlet_m!==undefined))return explicitMechanism(net,intent,c,method);
 const [od,t]=dimension(i,method);
 if(!positive(od,t)||od!<=2*t!){c.hold("GEOMETRY","Enter explicit positive OD and wall with a positive bore. No geometry created from missing inputs.");return;}
 const base:Vec3=attach?[...attach.positionM]:[0,0,0],startId=attach?.id??newId("node"),nodes:PipingNodeSpec[]=attach?net.nodes:[...net.nodes,{id:startId,label:"Origin",kind:"anchor",positionM:base}];
 const nps=matchCatalogNps(od!),catalogue=net.lineClass&&lookupPipeCatalogSection(nps,net.lineClass.schedule);
 const match=catalogue&&Math.abs(catalogue.outerDiameterMm-od!)<1e-8&&Math.abs(catalogue.wallThicknessMm-t!)<1e-8;
 const common={npsLabel:match?nps+'"':"OD "+od+" mm",schedule:match?net.lineClass!.schedule:"Custom",outerDiameterMm:od!,wallThicknessMm:t!,...service(i,method,c.host,c,od!,t!),sectionSource:"Reviewed 2D authoring; explicit dimensions; template service assumptions reviewed"};
 if(method==="b313_elbow"){
  const radius=numberInput(i,"bend_radius_m"),angle=numberInput(i,"bend_angle_deg"),plane=i.bend_plane;
  if(!positive(radius,angle)||radius!<=od!/2000||angle!>=180||!["XY","XZ","YZ"].includes(String(plane))){c.hold("GEOMETRY","Enter valid elbow radius, angle (0–180°), and plane.");return;}
  const theta=angle!*Math.PI/180,takeout=radius!*Math.tan(theta/2),leg=Math.max(1.5,(numberInput(i,"span_m")??0)*.6,takeout+radius!);
  c.review("GENERATED_LEADS","Generated elbow template leads "+leg.toFixed(3)+" m; not measured pipe lengths.");
  const axes=plane==="YZ"?[1,2]:plane==="XY"?[0,1]:[0,2],elb:Vec3=[...base],out:Vec3=[...base];elb[axes[0]]+=leg;out[axes[0]]=elb[axes[0]]+leg*Math.cos(theta);out[axes[1]]=elb[axes[1]]+leg*Math.sin(theta);
  const eid=newId("node"),oid=newId("node");
  return {network:{...net,nodes:[...nodes,{id:eid,label:"ELB",kind:"elbow",positionM:elb,installed:{kind:"elbow",sizeMm:radius!*1000,reference:"Explicit empirical elbow · "+angle+"° "+plane}},{id:oid,label:"Outlet",kind:"free",positionM:out}],segments:[...net.segments,{...common,id:newId("seg"),label:"Elbow inlet",startNodeId:startId,endNodeId:eid},{...common,id:newId("seg"),label:"Elbow outlet",startNodeId:eid,endNodeId:oid}]},summary:"Inserted explicit elbow with reviewed generated leads."};
 }
 const delta=routeVector(i);if(i.elev_y_m===undefined||i.route_z_m===undefined||i.axis_x_sign===undefined)c.review("ROUTE_ORIENTATION","Review authoring route direction: unspecified offsets are zero, unspecified axial direction is +X.");if(!delta){c.hold("GEOMETRY","Requested span and offsets are inconsistent or missing. No clamping.");return;}
 if(method==="cavitation"){
  if(!c.host||!net.lineClass?.ratingClass){c.hold("SOURCE_GEOMETRY","Cavitation valve template requires explicit host, OD/wall/span and reviewed class.");return;}
  const cls=net.lineClass.ratingClass,v=lookupAsmeB1610Valve(nps,cls,"globe_control"),L=numberInput(i,"span_m")!;
  if(L<=v.faceToFaceMm/1000){c.hold("GEOMETRY","Valve face-to-face will not fit supplied span.");return;}
  c.review("VALVE_TEMPLATE","Reviewed catalogue globe-control valve template; actual trim and pressure distribution not transferred.");
  const vid=newId("node"),oid=newId("node"),mid=base.map((x,j)=>x+delta[j]/2) as Vec3,out=base.map((x,j)=>x+delta[j]) as Vec3;
  return {network:{...net,nodes:[...nodes,{id:vid,label:"VAL",kind:"valve",positionM:mid,installed:{kind:"valve",sizeMm:v.faceToFaceMm,bodyOdMm:v.bodyOdMm,reference:v.reference}},{id:oid,label:"Outlet",kind:"free",positionM:out}],segments:[...net.segments,{...common,id:newId("seg"),label:"Valve upstream",startNodeId:startId,endNodeId:vid},{...common,id:newId("seg"),label:"Valve downstream",startNodeId:vid,endNodeId:oid}]},summary:"Inserted reviewed valve template."};
 }
 const oid=newId("node"),out=base.map((v,j)=>v+delta[j]) as Vec3;
 return {network:{...net,nodes:[...nodes,{id:oid,label:"N-"+(nodes.length+1),kind:"free",positionM:out}],segments:[...net.segments,{...common,id:newId("seg"),label:"Inserted run",startNodeId:startId,endNodeId:oid}]},summary:"Inserted explicit straight run."};
}
export function planEmpiricalTransfer(net:PipingNetworkSpec,intent:TransferIntent):TransferPlan{
 intent=structuredClone(intent);
 const c=validateTransfer(net,intent),sourceKey=transferKey(net,intent.revision);
 let candidate:Candidate|undefined;
 if(!c.issues.some(x=>x.severity==="HOLD"))candidate=intent.mode==="insert"?insert(net,intent,c):update(net,intent,c);
 const issues:TransferIssue[]=[...new Map(c.issues.map(x=>[JSON.stringify(x),x])).values()];
 if(candidate&&intent.mode==="insert"){
  const history=issues.filter(x=>x.severity==="REVIEW").map(x=>x.code+": "+x.message);
  if(history.length){const ids=new Set(net.segments.map(s=>s.id));candidate={...candidate,network:{...candidate.network,segments:candidate.network.segments.map(s=>ids.has(s.id)?s:{...s,sectionHistory:[...(s.sectionHistory??[]),...history]})}};}
 }
 if(issues.some(x=>x.severity==="HOLD")||!candidate)return {status:"HOLD",issues,intent,sourceKey,summary:issues.map(x=>x.message).join(" ")||"No valid transfer."};
 candidate={...candidate,network:structuredClone(candidate.network)};
 if(JSON.stringify(candidate.network)===JSON.stringify(net))return {status:"NO_CHANGE",issues,intent,sourceKey,proposalKey:JSON.stringify(net),network:structuredClone(net),summary:"No geometry change; source network unchanged."};
 return {status:issues.some(x=>x.severity==="REVIEW")?"REVIEW":"READY",issues,intent,sourceKey,proposalKey:JSON.stringify(candidate.network),...candidate};
}
/** Existing non-UI callers must explicitly authorize any template assumptions. */
export function insertEmpiricalIntoPipingNetwork(net:PipingNetworkSpec,method:TransferMethod,inputs:EmpiricalFieldMap,attachNodeId?:string,hostId?:string,reviewed=false){
 const intent:TransferIntent={mode:"insert",method,inputs,nodeId:attachNodeId,hostId};const plan=planEmpiricalTransfer(net,intent);const result=acceptTransfer(plan,net,intent,reviewed);return result.accepted&&result.network?{network:result.network,summary:plan.summary}:null;
}
export function syncPreviewIntoPipingNetwork(net:PipingNetworkSpec,method:TransferMethod,inputs:EmpiricalFieldMap,hostId?:string,attachmentId?:string){
 const intent:TransferIntent={mode:"update",method,inputs,hostId,attachmentId};const plan=planEmpiricalTransfer(net,intent);const result=acceptTransfer(plan,net,intent);return result.accepted&&result.network?result.network:net;
}
