import {type NonlinearPipeStressResult as Result,type NonlinearPipeStressSpec as Deck,type Vec3 as V} from "@g3d/core-contracts";
import {contact,advanceContacts} from "./contactPath";
import {addPoint} from "./thrust";
import {recoverSimultaneous,simultaneous} from "./simultaneous";
import type {assembly} from "./assembly";
import type {Step} from "./supportSweep";

type State={free:number[];ports:number[];columns:number[][];motion:number[];slip:V[];step:number};
type Solver=(deck:Deck)=>Promise<Result>;
const zero=():V=>[0,0,0];
function response(r:Result){
 const c=r.caseResults?.find(x=>x.caseId==="OCC");
 if(!c||!r.occConverged||!r.susConverged)throw Error("Contact influence solve unavailable. Review anchor stability.");
 return c;
}

export async function historyStep(input:ReturnType<typeof assembly>,point:Step,solve:Solver,prior?:State){
 if(point.step!==(prior?.step??0)+1)throw Error("Earlier step unresolved. No state was advanced.");
 const {deck,inputs}=input,mu=Number(inputs.friction),kt=Number(inputs.tangentK)*1000;
 if(!(kt>0&&Number.isFinite(kt)))throw Error("Specify positive tangential stiffness in N/mm.");
 const loads=simultaneous(input,point,true);
 const anchor=deck.supports.flatMap((s,i)=>s.kind==="anchor"?[i]:[]);
 const laws=deck.supports.flatMap((s,i)=>s.kind==="anchor"?[]:[contact(s,i,mu,kt)]);
 const ports=[...new Set(laws.map(l=>l.node))];
 if(!ports.length)throw Error("Bind at least one rest and guide.");
 const source=deck.reviewedSource!;
 const bare:Deck={...loads.combined,supports:anchor.map(i=>deck.supports[i]),
  reviewedSource:{...source,supportRecordIds:anchor.map(i=>source.supportRecordIds[i])}};
 function motion(r:Result){
   const c=response(r);
   return ports.flatMap(i=>c.nodeDofs[i].slice(0,3).map((x,j)=>x+loads.shifts[i][j]));
 }
 const free=motion(await solve(bare));
 const columns=prior?.columns??[];
 if(!prior){
   for(const i of ports)for(let j=0;j<3;j++){
     const d=structuredClone(bare),unit=zero();
     unit[j]=1000;addPoint(d,i,unit);
     const y=motion(await solve(d));
     columns.push(y.map((x,k)=>(x-free[k])/1000));
   }
 }
 const trial=advanceContacts(laws,ports,columns,free,prior);
 const loaded=structuredClone(bare);
 trial.contacts.forEach((a,j)=>addPoint(loaded,laws[j].node,a.forceN));
 const raw=await solve(loaded),c=response(raw);
 const mismatchM=Math.hypot(...motion(raw).map((u,j)=>u-trial.motion[j]));
 if(!(mismatchM<=1e-8))throw Error("Contact motion disagrees with the assembly. No state was advanced.");
 const supportReactions=deck.supports.map((s,i)=>{
   const ai=anchor.indexOf(i);
   if(ai>=0)return {...c.supportReactions[ai],supportIndex:i};
   const r=trial.contacts[laws.findIndex(x=>x.index===i)];
   return {nodeIndex:s.nodeIndex,supportIndex:i,status:r.status,forceN:r.forceN,momentNm:zero()};
 });
 const coupled={...raw,caseResults:[{...c,supportReactions}]};
 const service=recoverSimultaneous(input,coupled,loads,true);
 service.formula="W + T + P + point force · sequential support equilibrium";
 service.scope="Elastic anchor response with coupled guide and friction forces. Tangential memory advances only after equilibrium. Lift-off releases traction.";
 const state={free,step:point.step,ports,columns,motion:trial.motion,slip:trial.contacts.map(r=>r.slip)};
 const history={...trial,free,ports,mismatchM,columns:prior?undefined:columns,
   laws:laws.map(l=>({...l,id:source.supportRecordIds[l.index]})),applied:loaded.occasionalForces};
 return {native:raw,service,loads,state,history};
}
