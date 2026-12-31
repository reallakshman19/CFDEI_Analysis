import type { EmpiricalFieldMap, EmpiricalResult, EmpiricalWorkspaceTabId, PipingNetworkSpec } from "@g3d/core-contracts";
import type { SectionScene, SectionPoint } from "@g3d/viewport-gpu";
type Tab=Exclude<EmpiricalWorkspaceTabId,"benchmarks">;

// A drawing cannot be passed to the piping solver. Missing lengths below set the
// scale of the sketch only and are reported to the operator.
export function buildEmpirical3dPreview(method:Tab,i:EmpiricalFieldMap,_result?:EmpiricalResult){
  const missing:string[]=[];
  function size(key:string,illustration:number){
    const v=Number(i[key]);
    if(v>0&&Number.isFinite(v))return v;
    missing.push(key);return illustration;
  }
  const network:SectionScene={name:method,nodes:[],segments:[]};
  const node=(id:string,p:SectionPoint)=>{network.nodes.push({id,p});return p;};
  const run=(id:string,a:SectionPoint,b:SectionPoint,od:number,bore=0,tip=od)=>{
    network.segments.push({id,a,b,od,bore,tip});
  };
  const origin=node("inlet",[0,0,0]);
  if(method==="thermowell_ei_t4"||method==="thermowell_ptc193"||method==="sbc"){
    const ptc=method==="thermowell_ptc193",sbc=method==="sbc",f=ptc?1000:1;
    const len=size(ptc?"insertion_m":"length_m",sbc?0.35:0.225);
    const root=size(ptc?"root_od_mm":sbc?"od_m":"root_od_m",(sbc?0.0603:0.0265)*f)/f;
    const tip=sbc||i.shape==="straight"?root:size(ptc?"tip_od_mm":"tip_od_m",0.018*f)/f;
    const bore=size(ptc?"bore_id_mm":sbc?"id_m":"bore_m",(sbc?0.0492:0.008)*f)/f;
    const end=node("tip",[len,0,0]);
    if(i.shape==="stepped"){
      const step=node("shoulder",[len-size("reduced_length_m",len*0.45),0,0]);
      run("root",origin,step,root,bore);run("tip",step,end,tip,bore);
    }else run("body",origin,end,root,bore,tip);
  }else if(method==="b313_elbow"){
    const r=size("bend_radius_m",0.381),angle=size("bend_angle_deg",90)*Math.PI/180;
    const od=size("od_mm",273.05)/1000,bore=od-2*size("wall_mm",9.27)/1000;
    const plane=i.bend_plane??"XZ";
    const point=(u:number,v:number):SectionPoint=>plane==="XZ"?[u,0,v]:plane==="YZ"?[0,u,v]:[u,v,0];
    const x=r*Math.sin(angle),y=r*(1-Math.cos(angle));
    run("arc",origin,node("outlet",point(x,y)),od,bore);
    network.arc={r,angle,plane:String(plane)};
  }else if(method==="bs7608_fatigue"){
    const od=size("od_mm",273.05)/1000,bore=od-size("wall_mm",12)/500;
    const weld=node("weld",[od,0,0]);
    run("pipe",origin,weld,od,bore);run("joint",weld,node("outlet",[2*od,0,0]),od,bore);
    network.marker=[od,(i.weld_toe==="BOTTOM"?-1:1)*od/2,0];
  }else{
    const trans=method==="transient",aiv=method==="aiv_t27",fip=method==="fip_t26",hyd=trans||method==="cavitation";
    const length=size(trans?"reach_m":"span_m",trans?100:6.4);
    const y=Number(i.elev_y_m)||0,z=Number(i.route_z_m)||0;
    const x=Math.sqrt(Math.max(0,length**2-y**2-z**2))*(i.axis_x_sign===-1?-1:1);
    if(Math.hypot(y,z)>length)missing.push("offset exceeds length");
    const station=Math.min(0.9,Math.max(0.1,Number(i.station_frac)||0.5));
    const od=aiv?size("main_od_mm",508)/1000:fip?size("main_id_m",0.154):hyd?size("pipe_id_m",0.25):size("od_m",0.1683);
    const bore=fip||hyd?0:od-2*(aiv?size("main_wall_mm",9.53)/1000:size("wall_m",0.00711));
    const end=node("outlet",[x,y,z]);
    if(fip||aiv){
      const tee=node("tee",[x*station,y*station,z*station]);
      run("inlet-run",origin,tee,od,bore);run("outlet-run",tee,end,od,bore);
      run("branch",tee,node("branch",[tee[0],tee[1],tee[2]+size("length_m",1.5)]),
        aiv?size("branch_od_mm",168.3)/1000:size("diameter_m",0.06));
    }else{
      run("pipe",origin,end,od,bore);
      if(hyd)network.marker=[station*x,station*y,station*z];
      if(method==="multiphase_slug"){
        const theta=size("bend_angle_deg",90)*Math.PI/180,l=size("outlet_m",length*0.45);
        const ex=x/length,ez=z/length,n=Math.hypot(ex,ez)||1;
        const a=l*Math.cos(theta)/length,b=l*Math.sin(theta)/n;
        run("elbow-out",end,node("exit",[x*(1+a)-ez*b,y*(1+a),z*(1+a)+ex*b]),od,bore);
      }
    }
  }
  if(network.segments.some(s=>s.bore<0||s.bore>=Math.min(s.od,s.tip)))missing.push("invalid bore");
  return {network,missing};
}

/** Update only an identified host or its local attachment. Preserve service loads and topology. */
export function syncPreviewIntoPipingNetwork(existing:PipingNetworkSpec,method:Tab,i:EmpiricalFieldMap,
  segmentId=existing.segments[0]?.id):PipingNetworkSpec{
  const source=existing.segments.find(s=>s.id===segmentId);
  if(!source)return existing;
  const start=existing.nodes.find(n=>n.id===source.startNodeId),end=existing.nodes.find(n=>n.id===source.endNodeId);
  if(!start||!end||start===end)return existing;
  const positive=(...ns:number[])=>ns.every(n=>Number.isFinite(n)&&n>0);
  const seg={...source};
  const nodes=existing.nodes.map(n=>({...n}));
  const belongs=(id:string,host?:string)=>host?host===seg.id:id===start.id||id===end.id;
  const L=Number(i.length_m);
  if(method==="fip_t26"){
    const list=nodes.filter(n=>n.deadLeg&&belongs(n.id,n.deadLeg.hostSegmentId));
    const target=list[0],d=Number(i.diameter_m);
    if(list.length!==1||!target.deadLeg||!positive(L,d))return existing;
    target.deadLeg={...target.deadLeg,lengthM:L,branchIdMm:d*1000};
  }else if(method==="thermowell_ei_t4"||method==="thermowell_ptc193"){
    const list=nodes.filter(n=>n.thermowell&&belongs(n.id,n.thermowell.hostSegmentId));
    const target=list[0],ptc=method==="thermowell_ptc193";
    const lengthMm=1000*(ptc?Number(i.insertion_m):L);
    const rootOdMm=ptc?Number(i.root_od_mm):1000*Number(i.root_od_m);
    const tipOdMm=ptc?Number(i.tip_od_mm):1000*Number(i.tip_od_m);
    const boreMm=ptc?Number(i.bore_id_mm):1000*Number(i.bore_m);
    if(list.length!==1||!target.thermowell||!positive(lengthMm,boreMm,tipOdMm-boreMm,rootOdMm-boreMm))return existing;
    target.thermowell={...target.thermowell,lengthMm,rootOdMm,tipOdMm,boreMm};
  }else if(method==="sbc"){
    const list=nodes.filter(n=>n.sbc&&belongs(n.id,n.sbc.hostSegmentId));
    const target=list[0],od=Number(i.od_m),d=Number(i.id_m);
    if(list.length!==1||!target.sbc||!positive(od-d,d,L))return existing;
    target.sbc={...target.sbc,branchOdMm:od*1000,branchWallMm:(od-d)*500,overhangLengthM:L};
  }else{
    if(method==="fit"||method==="mechanical"||method==="multiphase_slug"){
      seg.outerDiameterMm=1000*Number(i.od_m);seg.wallThicknessMm=1000*Number(i.wall_m);
      const [x,y,z]=start.positionM;
      const dy=Number(i.elev_y_m??end.positionM[1]-y),dz=Number(i.route_z_m??end.positionM[2]-z);
      const len=Number(i.span_m),square=len**2-dy**2-dz**2;
      if(!positive(len)||square < -1e-10||!Number.isFinite(square))return existing;
      const dx=Math.sqrt(Math.max(0,square))*(Math.sign(end.positionM[0]-x)||1);
      const point:[number,number,number]=[x+dx,y+dy,z+dz];
      if(point.some((v,j)=>Math.abs(v-end.positionM[j])>1e-8)){
        if(existing.segments.some(s=>s!==source&&(s.startNodeId===end.id||s.endNodeId===end.id)))return existing;
        nodes.find(n=>n.id===end.id)!.positionM=point;
      }
    }else if(method==="aiv_t27"){
      seg.outerDiameterMm=Number(i.main_od_mm);seg.wallThicknessMm=Number(i.main_wall_mm);
    }else if(method==="b313_elbow"||method==="bs7608_fatigue"){
      seg.outerDiameterMm=Number(i.od_mm??source.outerDiameterMm);seg.wallThicknessMm=Number(i.wall_mm);
    }else return existing;
    if(!positive(seg.outerDiameterMm-2*seg.wallThicknessMm,seg.wallThicknessMm))return existing;
    if(seg.outerDiameterMm!==source.outerDiameterMm||seg.wallThicknessMm!==source.wallThicknessMm){
      seg.sectionSource="Custom template";seg.schedule="Custom";seg.npsLabel="OD "+seg.outerDiameterMm+" mm";
    }
  }
  return {...existing,nodes,segments:existing.segments.map(s=>s===source?seg:s)};
}
