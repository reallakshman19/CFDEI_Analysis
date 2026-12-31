import {installPiping,minus,pipeFrame,type PipingNetworkSpec as Net,type Vec3 as V,type InstalledPart} from "@g3d/core-contracts";
const axes:Record<string,V>={"+X":[1,0,0],"-X":[-1,0,0],"+Y":[0,1,0],"-Y":[0,-1,0],"+Z":[0,0,1],"-Z":[0,0,-1]};
const positive=(x:number)=>Number.isFinite(x)&&x>0;
export function dimensionSchedule(net:Net,text:string,ref:string){
 if(!ref.trim())throw Error("Enter the source of the dimensions.");
 const changes=new Map<string,InstalledPart>();
 for(const row of text.trim().split(/\r?\n/)){
   const [label,type,size,extra,...rest]=row.split(/[,\t]/).map(x=>x.trim());
   const matches=net.nodes.filter(n=>n.label===label);
   const node=matches[0];
   if(matches.length!==1||node.kind!==type||changes.has(node.id)||rest.length||!positive(+size))
     throw Error("Check unique port label, kind and dimensions · "+row);
   const part:InstalledPart={kind:type as InstalledPart["kind"],sizeMm:+size,reference:ref.trim()};
   if(type==="tee"&&positive(+extra))part.branchMm=+extra;
   else if((type==="valve"||type==="flange")&&positive(+extra))part.bodyOdMm=+extra;
   else if(type==="reducer"&&extra==="center")part.flatSide=undefined;
   else if(type==="reducer"&&Object.hasOwn(axes,extra))part.flatSide=axes[extra];
   else if(type!=="elbow"||extra)throw Error("Check secondary dimension or flat side · "+row);
   changes.set(node.id,part);
 }
 const next={...net,nodes:net.nodes.map(n=>changes.has(n.id)?{...n,installed:changes.get(n.id)}:n)};
 return {next,count:changes.size,issues:installPiping(next).issues};
}

const keys=["friction","rest","tangentK"];
export function supportFile(net:Net,revision:number){
 const layout=installPiping(net);
 return {format:"installed-supports/1",network:net.id,revision,units:"m,mm,N/mm,mu",
  laws:Object.fromEntries(keys.filter(k=>net.assemblyInputs?.[k]).map(k=>[k,net.assemblyInputs![k]])),
  ports:net.nodes.filter(n=>n.supports?.length).map(n=>({id:n.id,pointM:layout.centers.get(n.id)!,records:n.supports!}))};
}
const same=(a:V,b:V)=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)&&Math.hypot(...minus(a,b))<1e-8;
export function restoreSupports(net:Net,raw:string){
 const s:ReturnType<typeof supportFile>=JSON.parse(raw),layout=installPiping(net);
 if(s.format!=="installed-supports/1"||s.network!==net.id||s.units!=="m,mm,N/mm,mu"||!Array.isArray(s.ports)||!s.ports.length)
   throw Error("Check support file version, network ID and units.");
 const warnings:string[]=[],records=new Set<string>(),ports=new Map<string,typeof s.ports[number]["records"]>();
 const fields={...net.assemblyInputs};
 for(const k of Object.keys(s))if(!["format","network","units","revision","ports","laws"].includes(k))
   warnings.push("Ignored schedule field · "+k);
 for(const [k,v] of Object.entries(s.laws)){
   if(!keys.includes(k)){warnings.push("Ignored law · "+k);continue;}
   if(typeof v!=="string"||!v.trim()||!(positive(+v)||k==="friction"&&+v===0))throw Error("Review "+k);
   fields[k]=v;
 }
 for(const {id,pointM,records:rows} of s.ports){
   const node=net.nodes.find(n=>n.id===id);
   if(!node||node.installed||ports.has(id)||!same(pointM,layout.centers.get(id)!)||!rows.length)
     throw Error("Unknown, repeated or moved support port · "+id);
   for(const r of rows){
     if(!r.id||records.has(r.id))throw Error("Missing or duplicate restraint ID · "+r.id);
     records.add(r.id);
     for(const key of Object.keys(r))if(!["id","hostSegmentId","family","gapMm","tag","localGuide","sourceAttrs"].includes(key))
       warnings.push(r.id+" · retained metadata only · "+key);
     if(r.family==="ANCHOR"&&rows.length===1&&node.kind==="anchor")continue;
     if(!["REST","GUIDE"].includes(r.family)||rows.length!==2||node.kind==="anchor"||
       !Number.isFinite(r.gapMm)||r.gapMm!<0)throw Error("Review support law · "+r.id+" · "+r.family);
     const guide=rows.find(g=>g.family==="GUIDE"),g=guide?.localGuide;
     const host=layout.edges.get(id)?.find(a=>a.id===r.hostSegmentId);
     if(!host||!g||!positive(g.stiffnessNmm)||guide!.hostSegmentId!==host.id||
       !rows.some(a=>a.family==="REST"&&a.id===g.restId))throw Error("Invalid guide or host · "+r.id);
     const span=layout.spans.get(host.id)!;
     const frame=pipeFrame(minus(span.b,span.a),g.up);
     if(!same(r.sourceAttrs?.direction as V,r.family==="GUIDE"?frame.lateral:frame.vertical))
       throw Error("Stale local direction · "+r.id);
   }
   ports.set(id,rows);
 }
 const nodes=net.nodes.map(n=>{
   if(ports.has(n.id))return {...n,supports:ports.get(n.id)};
   if(n.supports?.some(r=>records.has(r.id)))throw Error("ID already used at "+n.label);
   return n;
 });
 // A schedule can override a reviewed catalog law. Keep the material inputs
 // but discard the earlier support review stamp if the laws changed.
 if(keys.some(k=>fields[k]!==net.assemblyInputs?.[k])){fields.reviewRevision="";fields.reviewFrame="";}
 return {next:{...net,nodes,assemblyInputs:fields},revision:s.revision,count:records.size,warnings};
}
