import type {InstalledLayout,PipingNetworkSpec as Net} from "@g3d/core-contracts";
import {projectRows,resolveRows} from "./assemblySources";

type Fields=Record<string,string>;
const choices=["rest","friction","flexIn","flexOut","torsion","sifIn","sifOut"];
// The same bound model may be saved and reopened with a different property order.
function canonical(v:unknown):string{
 return JSON.stringify(v,(_,x)=>x&&typeof x==="object"&&!Array.isArray(x)?
   Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
}
function frame(net:Net,l:InstalledLayout){
 const parts=net.nodes.flatMap(n=>n.installed?[{id:n.id,part:n.installed,body:l.bodies.get(n.id)}]:[]);
 const supports=net.nodes.flatMap(n=>(n.supports??[]).map(s=>{
   const h=l.spans.get(s.hostSegmentId??"");
   return {node:n.id,position:l.centers.get(n.id),law:s,host:h?[h.a,h.b]:undefined};
 }));
 return {network:net.id,parts,supports};
}
export function catalog(net:Net,l:InstalledLayout,v:Fields){
 const revision=v.catalogRevision?.trim();
 if(!revision||l.issues.length)throw Error("Enter the reviewed revision and resolve dimension issues.");
 const geometry=frame(net,l),rows=projectRows(net,l,v);
 const records=[...geometry.parts.map(p=>p.id),...geometry.supports.map(s=>s.law.id)];
 const references=Object.fromEntries(records.map(id=>[id,v["source:"+id]?.trim()||v.basis?.trim()]));
 const settings=Object.fromEntries(choices.map(key=>[key,v[key]]));
 if(new Set(records).size!==records.length||Object.values(references).some(r=>!r)||
    resolveRows(net,l,rows as Parameters<typeof resolveRows>[2]).issues.length)
   throw Error("Review all masses, offsets and references before exporting.");
 return {schema:"installed-review/1",revision,geometry,references,settings,rows};
}
export function loadCatalog(net:Net,l:InstalledLayout,v:Fields,file:ReturnType<typeof catalog>){
 if(file.schema!=="installed-review/1"||!v.catalogRevision?.trim()||file.revision!==v.catalogRevision.trim())
   throw Error("Revision mismatch. No records applied.");
 const geometry=frame(net,l);
 if(l.issues.length||canonical(file.geometry)!==canonical(geometry))
   throw Error("Geometry or support laws changed. No records applied.");
 const {fields,issues}=resolveRows(net,l,file.rows as Parameters<typeof resolveRows>[2]);
 if(issues.length||Object.keys(file.rows).length!==Object.keys(fields).length/5)
   throw Error("Invalid rigid mass or orientation. No records applied.");
 for(const key of choices){
   const s=file.settings[key];
   if(typeof s!=="string"||!s.trim()||!Number.isFinite(+s)||(+s<=0&&!(key==="friction"&&+s===0)))
     throw Error("Check catalog "+key);
   fields[key]=s;
 }
 for(const id of [...geometry.parts.map(p=>p.id),...geometry.supports.map(s=>s.law.id)]){
   const src=file.references[id];
   if(typeof src!=="string"||!src.trim()||(file.rows[id]&&file.rows[id].source.trim()!==src))
     throw Error("Missing or inconsistent source "+id);
   fields["source:"+id]=src;
 }
 if(Object.keys(file.references).length!==geometry.parts.length+geometry.supports.length)throw Error("Unexpected reference.");
 return {...fields,reviewFrame:canonical(catalog(net,l,{...v,...fields})),reviewRevision:file.revision};
}
export function catalogState(net:Net,l:InstalledLayout,v:Fields){
 if(!v.reviewFrame)return "manual";
 try{return v.catalogRevision?.trim()===v.reviewRevision&&canonical(catalog(net,l,v))===v.reviewFrame?"linked":"stale";}
 catch{return "stale";}
}
