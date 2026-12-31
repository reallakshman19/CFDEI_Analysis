import {installPiping,type InstalledLayout,type PipingNodeSpec as Node,type PipingNetworkSpec as Net} from "@g3d/core-contracts";
/** Inclusive mass and global CG travel with a rigid translation, not a resized fitting. */
function shape(n:Node,l:InstalledLayout){
 const body=l.bodies.get(n.id);
 if(!body)return;
 return JSON.stringify([n.installed,body.ports.map(p=>[p.odMm,p.wallMm,p.outward.map(x=>+x.toFixed(10))])]);
}
export function reviewMass(before:Net|undefined,net:Net){
 if(!before?.assemblyInputs||before.id!==net.id||!net.assemblyInputs||
    before.nodes===net.nodes&&before.segments===net.segments||net.structuralSource||net.uxmlMeta)return net;
 const stored=before.assemblyInputs;
 const parts=before.nodes.filter(n=>n.installed&&n.installed.kind!=="elbow"&&stored[n.id+":0"]?.trim());
 if(!parts.length)return net;
 const old=installPiping(before),now=installPiping(net),fields={...net.assemblyInputs};
 const nodes=new Map(net.nodes.map(n=>[n.id,n]));
 const history=[...net.massChanges??[]];
 for(const n of parts){
   const next=nodes.get(n.id),key=n.id+":0";
   if(next?.installed&&shape(n,old)&&shape(n,old)===shape(next,now))continue;
   history.push({id:n.id,label:n.label,kg:stored[key],cgMm:[1,2,3].map(i=>stored[n.id+":"+i]??""),
     source:stored["source:"+n.id]||stored.basis,reason:"Fitting dimensions, section or local axes changed"});
   for(let i=0;i<4;i++)fields[n.id+":"+i]="";
   fields["source:"+n.id]="";
 }
 return history.length===(net.massChanges?.length??0)?net:{...net,assemblyInputs:fields,massChanges:history};
}
