import {auditPhase,type Record3D} from "./phaseBalance";
import type {bindFlow} from "./installedDomain";
type Binding=ReturnType<typeof bindFlow>;

export function compareSteps(bound:Binding,a:Record3D,b:Record3D,start:number,relative=false,stop?:number){
 const {spec}=bound,g=spec.stratifiedSlugControl,config=(g??spec.cavitationVenturi)!;
 const planes=spec.pressurePlanesM;
 if(!planes||planes.length!==3)throw Error("Export three pressure planes first.");
 if(!Number.isFinite(start)||start<Math.max(a.rows[0].timeS,b.rows[0].timeS)||start>=config.durationS)
   throw Error("Choose a common window after the first step.");
 if(spec.inletRampS&&start<spec.inletRampS)throw Error("Start the stability window after the ramp.");
 const fine=(b.spec.stratifiedSlugControl??b.spec.cavitationVenturi)!;
 if(!(fine.maxDtS>0&&fine.maxDtS<config.maxDtS)||a.digest===b.digest||a.meshDigest!==b.meshDigest)
   throw Error("Choose a distinct smaller step on the same mesh.");
 const smaller=structuredClone(bound);
 (smaller.spec.stratifiedSlugControl??smaller.spec.cavitationVenturi)!.maxDtS=fine.maxDtS;
 const coarse=auditPhase(bound,a),refined=auditPhase(smaller,b);
 const end=stop??config.durationS;
 if(!(start<end&&end<=config.durationS))throw Error("Check the end of the common pressure interval.");
 const mid=(start+end)/2;
 function mean(data:Record3D,k:number,left:number,right:number){
   let sum=0,weight=0;
   for(let i=1;i<data.rows.length;i++){
     const x=data.rows[i],dt=Math.min(right,x.timeS)-Math.max(left,data.rows[i-1].timeS);
     if(dt>0){sum+=(x.planePa![k]-(relative?x.outPa:0))*dt;weight+=dt;}
   }
   if(Math.abs(weight-(right-left))>1e-8*(right-left))throw Error("Incomplete comparison window.");
   return sum/weight;
 }
 const change=(x:number,y:number)=>y===0?x===0?0:null:100*(x-y)/Math.abs(y);
 const rows=planes.map((x,k)=>{
   const firstPa=mean(a,k,start,end),secondPa=mean(b,k,start,end);
   const deltaPct=change(firstPa,secondPa),drift=(d:Record3D)=>change(mean(d,k,mid,end),mean(d,k,start,mid));
   const coarseDriftPct=drift(a),fineDriftPct=drift(b);
   return {fromInletM:x-bound.mapping.inletLocalX,firstPa,secondPa,deltaPct,coarseDriftPct,fineDriftPct,
     review:[deltaPct,coarseDriftPct,fineDriftPct].some(v=>v==null||Math.abs(v)>5)};
 });
 const spike=(d:Record3D)=>d.rows.reduce((x,y)=>Math.max(x,Math.abs(y.inPa)),0);
 return {rows,start,end,relative,coarse,refined,peakAbsPa:[spike(a),spike(b)],review:!coarse.transport||!refined.transport||coarse.review||refined.review||rows.some(r=>r.review),
   basis:(relative?"Section minus outlet p_rgh, Pa.":"Section p_rgh, Pa.")+" Right endpoints weighted by overlap. Half-window drift and step change use 5%. No structural load transfer."};
}
