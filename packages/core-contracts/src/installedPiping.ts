import type {PipingNetworkSpec as Network,PipingNodeSpec as Node,PipingSegmentSpec as Span} from "./pipingContracts";
import type {Vec3 as V} from "./math3d";

export interface InstalledPart {
  kind:"tee"|"elbow"|"flange"|"valve"|"reducer";
  /** Tangent radius, run takeout or face-to-face dimension, per kind. */
  sizeMm:number;
  branchMm?:number;
  bodyOdMm?:number;
  flatSide?:V;
  reference:string;
}
export interface PortFace {span:string; point:V; outward:V; odMm:number;wallMm:number}
export interface InstalledBody {
  node:string;kind:InstalledPart["kind"];ports:PortFace[];center:V;
  radiusMm?:number;sweep?:number;normal?:V;offset?:V;bodyOdMm?:number;
}
export interface PipeIssue {id:string;message:string}
export const plus=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
export const times=(a:V,s:number):V=>[a[0]*s,a[1]*s,a[2]*s];
export const minus=(a:V,b:V)=>plus(a,times(b,-1));
export const dot3=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const cross3=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export function unit3(a:V):V{
  const length=Math.hypot(...a);
  if(!(length>1e-9)) throw Error("Degenerate direction");
  return times(a,1/length);
}
export function component(start:string,edges:Map<string,Span[]>,exclude?:string){
  const reached=new Set([start]);
  for(const id of reached)for(const s of edges.get(id)??[]){
    if(s.id!==exclude)reached.add(s.startNodeId===id?s.endNodeId:s.startNodeId);
  }
  return reached;
}
export function pipeFrame(axis:V,up:V){
  const tangent=unit3(axis),lateral=unit3(cross3(tangent,up));
  return {tangent,lateral,vertical:cross3(lateral,tangent)};
}

/** Route intersections stay editable. Face stations, actual centers and offsets are derived in metres. */
export function installPiping(net:Network){
  const nodes=new Map<string,Node>(),edges=new Map<string,Span[]>(),locations=new Map<string,string>();
  const issues:PipeIssue[]=[],centers=new Map<string,V>(),bodies=new Map<string,InstalledBody>();
  const spans=new Map<string,{a:V;b:V;length:number}>();
  const warn=(id:string,message:string)=>issues.push({id,message});
  for(const n of net.nodes){
    if(nodes.has(n.id))warn(n.id,"Duplicate node ID");
    nodes.set(n.id,n);edges.set(n.id,[]);centers.set(n.id,n.positionM);
  }
  const ids=new Set<string>();
  for(const s of net.segments){
    if(ids.has(s.id))warn(s.id,"Duplicate span ID");
    ids.add(s.id);
    if(!nodes.has(s.startNodeId)||!nodes.has(s.endNodeId)){warn(s.id,"Missing end port");continue;}
    if(!(s.wallThicknessMm>0&&s.outerDiameterMm>2*s.wallThicknessMm))warn(s.id,"Invalid annulus");
    edges.get(s.startNodeId)!.push(s);edges.get(s.endNodeId)!.push(s);
  }
  const seen=new Set<string>();
  for(const n of net.nodes)if(!seen.has(n.id)){
    if(seen.size)warn(n.id,"Detached island at "+n.label);
    for(const id of component(n.id,edges))seen.add(id);
  }
  // A flat-side transition shifts only its downstream connected component. Loops require explicit routing.
  const offsets=new Map<string,V>();
  for(const n of net.nodes){
    const f=n.installed;
    if(f?.kind!=="reducer"||!f.flatSide||n.kind!==f.kind)continue;
    const links=edges.get(n.id)!;
    const inlet=links.find(s=>s.endNodeId===n.id),outlet=links.find(s=>s.startNodeId===n.id);
    if(!inlet||!outlet||links.length!==2)continue;
    const downstream=component(outlet.endNodeId,edges,outlet.id);
    if(downstream.has(n.id)){warn(n.id,"Eccentric offset in closed loop needs an explicit transition");continue;}
    const axis=minus(n.positionM,nodes.get(inlet.startNodeId)!.positionM);
    if(Math.abs(dot3(axis,f.flatSide))>1e-8||Math.abs(Math.hypot(...f.flatSide)-1)>1e-8){
      warn(n.id,"Flat side must be a unit normal to the run");continue;
    }
    const offset=times(f.flatSide,(inlet.outerDiameterMm-outlet.outerDiameterMm)/2000);
    offsets.set(n.id,offset);
    for(const id of downstream)centers.set(id,plus(centers.get(id)!,offset));
  }
  for(const n of net.nodes){
    const point=centers.get(n.id)!,key=point.map(x=>Math.round(x*1e6)).join("/");
    if(locations.has(key))warn(n.id,"Coincident unjoined ports with "+locations.get(key));
    locations.set(key,n.label);
    const links=edges.get(n.id)!;
    for(const a of [n.sbc,n.thermowell,n.acousticSource,n.deadLeg,...n.supports??[]]){
      if(a?.hostSegmentId&&!links.some(s=>s.id===a.hostSegmentId))warn(n.id,"Attachment host is no longer incident");
    }
    for(const g of n.supports??[])if(g.localGuide){
      const r=n.supports?.find(s=>s.id===g.localGuide!.restId);
      if(!r||r.family!=="REST"||!g.hostSegmentId||r.hostSegmentId!==g.hostSegmentId||!(g.gapMm!>=0&&g.localGuide.stiffnessNmm>0))
        warn(n.id,"Check rest, guide host, clearance and stiffness");
      const host=links.find(s=>s.id===g.hostSegmentId);
      if(host){
        try{pipeFrame(minus(nodes.get(host.endNodeId)!.positionM,nodes.get(host.startNodeId)!.positionM),g.localGuide.up);}
        catch{warn(n.id,"Guide up is parallel to the pipe. Choose a new axis.");}
      }
    }
    if(links.length>2&&n.kind!=="tee")warn(n.id,"Junction needs an explicit tee");
    if(n.kind==="dead_leg"&&links.length!==1)warn(n.id,"Blind end must terminate exactly one span");
    const f=n.installed;
    if(!f){
      if(["elbow","flange","reducer","valve","tee"].includes(n.kind))warn(n.id,n.label+" is a marker without dimensions");
      continue;
    }
    try{
      if(f.kind!==n.kind||links.length!==(f.kind==="tee"?3:2))throw Error("Incorrect fitting type or number of ports");
      if(!Number.isFinite(f.sizeMm)||f.sizeMm<=0||!f.reference.trim())throw Error("Enter dimensions and their source");
      const faces=links.map(s=>{
        const incoming=s.endNodeId===n.id;
        const d=minus(nodes.get(incoming?s.startNodeId:s.endNodeId)!.positionM,n.positionM);
        return {span:s.id,point,outward:unit3(d),odMm:s.outerDiameterMm,wallMm:s.wallThicknessMm};
      });
      const body:InstalledBody={node:n.id,kind:f.kind,center:point,ports:faces};
      if(f.kind==="tee"){
        const branch=faces.find(p=>!faces.some(q=>dot3(p.outward,q.outward)<-0.999999));
        const run=faces.filter(p=>p!==branch);
        if(!branch||run[0].odMm!==run[1].odMm||dot3(run[0].outward,run[1].outward)>-0.999999||
          Math.abs(dot3(run[0].outward,branch.outward))>1e-6)throw Error("Tee needs equal opposed run ODs and a perpendicular branch");
        if(!(f.branchMm!>0))throw Error("Enter branch takeout");
        body.ports=[...run,branch];
        for(const p of faces)p.point=plus(point,times(p.outward,(p===branch?f.branchMm!:f.sizeMm)/1000));
      }else if(f.kind==="elbow"){
        const [a,b]=faces,R=f.sizeMm/1000;
        const turn=Math.acos(Math.min(1,Math.max(-1,-dot3(a.outward,b.outward))));
        if(turn<1e-5||turn>Math.PI-1e-5||a.odMm!==b.odMm||a.wallMm!==b.wallMm||f.sizeMm<=a.odMm/2)
          throw Error("Check elbow angle, radius and matching sections");
        for(const p of faces)p.point=plus(point,times(p.outward,R*Math.tan(turn/2)));
        body.center=plus(point,times(unit3(plus(a.outward,b.outward)),R/Math.cos(turn/2)));
        body.radiusMm=f.sizeMm;body.sweep=turn;body.normal=unit3(cross3(b.outward,a.outward));
      }else{
        if(dot3(faces[0].outward,faces[1].outward)>-0.999999)throw Error("Inline ports must be collinear");
        for(const p of faces)p.point=plus(point,times(p.outward,f.sizeMm/2000));
        if(f.kind==="reducer"){
          if(links.filter(s=>s.startNodeId===n.id).length!==1||faces[0].odMm===faces[1].odMm)
            throw Error("Reducer needs distinct incoming and outgoing diameters");
          if(links[0].startNodeId===n.id)faces.reverse();
          body.offset=offsets.get(n.id);
          if(body.offset)faces[1].point=plus(faces[1].point,body.offset);
        }else{
          if(faces[0].odMm!==faces[1].odMm||!(f.bodyOdMm!>=faces[0].odMm))throw Error("Check body OD and both adjoining pipe diameters");
          body.bodyOdMm=f.bodyOdMm;
        }
      }
      bodies.set(n.id,body);
    }catch(e){warn(n.id,n.label+" · "+String(e));}
  }
  const face=(n:string,s:string)=>bodies.get(n)?.ports.find(p=>p.span===s)?.point??centers.get(n);
  for(const s of net.segments){
    const a=face(s.startNodeId,s.id),b=face(s.endNodeId,s.id);
    if(!a||!b)continue;
    const d=minus(b,a),length=Math.hypot(...d);
    if(s.componentGraphic?.subtype==="FLANGE_MATE"){
      const first=bodies.get(s.startNodeId),last=bodies.get(s.endNodeId);
      const pa=first?.ports.find(p=>p.span===s.id),pb=last?.ports.find(p=>p.span===s.id);
      if(!pa||!pb||!(first?.kind==="flange"||last?.kind==="flange")||length>1e-7||dot3(pa.outward,pb.outward)>-0.999999)
        warn(s.id,"Mating faces are separated, overlapping or misoriented");
    }else if(length<1e-7||dot3(d,minus(nodes.get(s.endNodeId)!.positionM,nodes.get(s.startNodeId)!.positionM))<=0)
      warn(s.id,"Overlapping faces or zero clear span");
    spans.set(s.id,{a,b,length});
  }
  return {centers,spans,bodies,edges,issues};
}
export type InstalledLayout=ReturnType<typeof installPiping>;

/** Mainline attachment dimensions authored explicitly must not follow the host bore or clear span. */
export function deadLegTracksHostGeometry(deadLeg:Network["nodes"][number]["deadLeg"]):boolean{
  return !!deadLeg&&deadLeg.geometryAuthority!=="EXPLICIT_ATTACHMENT";
}
/** Keep materialized support directions aligned after edits and JSON round trips. */
export function updateInstalledHosts(net:Network):Network{
  if(net.structuralSource||net.uxmlMeta||!net.nodes.some(n=>n.deadLeg||n.supports?.some(s=>s.localGuide)))return net;
  const layout=installPiping(net);
  return {...net,nodes:net.nodes.map(n=>{
    const guide=n.supports?.find(s=>s.localGuide);
    const span=layout.edges.get(n.id)?.find(s=>s.id===n.deadLeg?.hostSegmentId);
    const lengthM=span&&layout.spans.get(span.id)?.length;
    const next=n.deadLeg&&deadLegTracksHostGeometry(n.deadLeg)&&span&&lengthM?{...n,deadLeg:{...n.deadLeg,lengthM,branchIdMm:span.outerDiameterMm-2*span.wallThicknessMm}}:n;
    if(!guide?.localGuide||!guide.hostSegmentId)return next;
    const host=layout.spans.get(guide.hostSegmentId);
    if(!host)return next;
    let frame;
    try{frame=pipeFrame(minus(host.b,host.a),guide.localGuide.up);}catch{return next;}
    return {...next,supports:n.supports?.map(s=>{
      const direction=s.id===guide.id?frame.lateral:s.id===guide.localGuide!.restId?frame.vertical:null;
      return direction?{...s,sourceAttrs:{...s.sourceAttrs,direction}}:s;
    })};
  })};
}
