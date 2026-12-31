import {compareSigned,type FaceReference} from "./signedComparison";
import type {Tee} from "./toeDistance";

export type SolidMesh=FaceReference&{
  resolution?:{throughWall:number;shoulder:number;sectors:number};
};
type Dimension=keyof NonNullable<SolidMesh["resolution"]>;

// Match by physical identity, never by row order or sorted stress.
export function solidConvergence(level:Tee,files:SolidMesh[],limit:number,recovery:"patch"|"ring"|"curved"="patch"){
 if(!(Number.isFinite(limit)&&limit>0))throw Error("Enter a positive percentage.");
 if(files.length!==3||new Set(files.map(f=>f.meshHash)).size!==3)
   throw Error("Choose three distinct solid meshes.");
 const axes:Dimension[]=["throughWall","shoulder","sectors"];
 for(const f of files){
   if(f.kind!=="solid"||!f.resolution||axes.some(k=>!Number.isSafeInteger(f.resolution![k])||f.resolution![k]<1)
     ||f.resolution.sectors!==f.deck.mesh.nCirc)
     throw Error("Supply throughWall, shoulder and sectors for each solid.");
 }
 const varied=axes.filter(k=>new Set(files.map(f=>f.resolution![k])).size>1);
 const axis=varied[0];
 if(varied.length!==1||new Set(files.map(f=>f.resolution![axis])).size!==3)
   throw Error("Vary exactly one mesh count at three levels.");
 const ordered=[...files].sort((x,y)=>x.resolution![axis]-y.resolution![axis]);
 const series=ordered.map(file=>{
   const {samples}=compareSigned(level,file,recovery);
   return new Map(samples.filter(x=>x.field==="inner"||x.field==="outer")
    .map(x=>[[x.side,x.angle,x.offset,x.field,x.component].join("/"),x]));
 });
 const change=(a:number,b:number)=>b===0?a===0?0:null:100*(a-b)/Math.abs(b);
 const rows=Array.from(series[2],([key,c])=>{
   const a=series[0].get(key),b=series[1].get(key);
   if(!a||!b||a.location!==c.location||b.location!==c.location)throw Error("Gauge exposure changed.");
   const first=change(a.ref,b.ref),last=change(b.ref,c.ref);
   const stable=first!==null&&last!==null&&Math.max(Math.abs(first),Math.abs(last))<=limit;
   const point=level.result.signed!.stations.find(v=>v.side===c.side&&v.angle===c.angle&&v.offset===c.offset)!;
   const face=c.field==="outer"?"outer":"inner",k=["AA","TT","AT"].indexOf(c.component);
   const range=point.cylinder![face],curved=range.curved[k];
   const gradient=(c.side==="branch"&&recovery==="ring"?point.ring:point.gradients?.patch)?.[face+"Gradient" as "outerGradient"|"innerGradient"];
   const shear=recovery!=="curved"&&c.component==="AT"&&gradient?{
     transverseAxial:gradient[1],axialTransverse:gradient[2],
     gamma:gradient[1]+gradient[2],
     cancellation:gradient[1]===0&&gradient[2]===0?0:1-Math.abs(gradient[1]+gradient[2])/(Math.abs(gradient[1])+Math.abs(gradient[2]))
   }:undefined;
   const within=c.pct!==null&&Math.abs(c.pct)<=5;
   const classification=c.location==="buried"?"buried":c.ref===0?"zero reference":
     c.opposite?"opposite sign":within?"within 5%":"magnitude outside 5%";
   return {key,location:c.location,values:[a.ref,b.ref,c.ref],first,last,stable,ui:c.ui,uiPct:c.pct,
     side:c.side,angle:c.angle,offset:c.offset,face,component:c.component,opposite:c.opposite,within,classification,
     min:range.min[k],max:range.max[k],curved,gradientShear:shear,
     signConflict:c.ui*range.min[k]<0&&c.ui*range.max[k]<0};
 });
 const exposed=rows.filter(x=>x.location==="surface"),stable=exposed.filter(x=>x.stable);
 const norm=(j:number)=>Math.hypot(...exposed.map(x=>x.values[j]));
 const l2=norm(2)?100*Math.hypot(...exposed.map(x=>x.values[1]-x.values[2]))/norm(2):null;
 return {axis,limit,recovery,opposite:exposed.filter(x=>x.opposite).length,
   within:exposed.filter(x=>x.within).length,levels:ordered.map(f=>({hash:f.meshHash,resolution:f.resolution})),rows,l2,
   exposed:exposed.length,buried:rows.length-exposed.length,stable:stable.length,
   matched:stable.filter(x=>x.uiPct!==null&&Math.abs(x.uiPct)<=5).length};
}
