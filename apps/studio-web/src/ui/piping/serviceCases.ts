import {plus,minus,times,dot3,cross3,type Vec3 as V,type PipeStressCaseResult as Case,
 type NonlinearPipeStressResult as Result,type PipeStressRigidPortWrench as Port} from "@g3d/core-contracts";
import {balance,addPoint} from "./thrust";
import type {assembly} from "./assembly";

type Assembly=ReturnType<typeof assembly>;
type Support=Assembly["deck"]["supports"][number];
const vector=(a:V,b:V,c:V)=>plus(a,minus(b,c));
const combine=(a:number[],b:number[],c:number[])=>a.map((x,i)=>x+(b[i]-c[i]));
const port=(a:Port,b:Port,c:Port)=>({forceN:vector(a.forceN,b.forceN,c.forceN),momentNm:vector(a.momentNm,b.momentNm,c.momentNm)});
const norm=(v:V)=>Math.hypot(...v);

export class ContactChange extends Error{
 constructor(readonly port:number,readonly mismatchN:number){
   super("Contact changed at port "+(port+1)+". A simultaneous nonlinear solution is required.");
 }
}

// Check constitutive compatibility at the *combined* position. Equal status labels alone
// cannot establish a valid solution, e.g. a guide touching the opposite side of a gap.
export function restraintLaw(s:Support,dofs:number[],force:V,moment:V){
 if(s.kind==="anchor"){
   if(!dofs.every(x=>Math.abs(x)<1e-9))throw Error("Nonzero anchor motion.");
   return {status:"ANCHORED",errorN:0};
 }
 if(s.kind!=="rest_y"&&s.kind!=="guide_gap"&&s.kind!=="limit_stop")throw Error("Unsupported service restraint.");
 if(s.kind==="rest_y"&&s.frictionMu!==0)throw Error("Friction requires a coupled load path.");
 if(!s.stiffnessNm)throw Error("Specify normal stiffness.");
 const direction:V=s.kind==="rest_y"?[0,-1,0]:s.direction;
 const travel=dot3(direction,dofs.slice(0,3) as V);
 const pos=s.kind==="limit_stop"?s.posGapM:s.gapM;
 const neg=s.kind==="guide_gap"?s.gapM:s.kind==="limit_stop"?s.negGapM:undefined;
 const extension=Math.max(0,travel-pos)-(neg==null?0:Math.max(0,-travel-neg));
 const expected=times(direction,-extension*s.stiffnessNm);
 const errorN=norm(minus(force,expected));
 if(!(errorN<=1e-4+1e-6*norm(expected)&&norm(moment)<1e-5))
   throw new ContactChange(s.nodeIndex,errorN);
 return {status:extension>0?"POSITIVE CONTACT":extension<0?"NEGATIVE CONTACT":"OPEN",travelM:travel,extensionM:extension,expected,errorN};
}

export function serviceCase(data:Assembly,r:Result){
 const {deck,thrust}=data;
 if(!thrust||deck.elements.some(e=>e.pressurePa!==0))throw Error("Review the explicit pressure basis.");
 const only={...deck,occasionalForces:[] as NonNullable<typeof deck.occasionalForces>};
 for(const f of thrust.faces)if(!f.external)addPoint(only,f.nodeIndex,f.forceN);
 for(const f of data.actions?.loads??[])addPoint(only,f.nodeIndex,f.forceN);
 const actual=new Map(deck.occasionalForces?.map(t=>[t.nodeIndex,t.forceN]));
 if(actual.size!==deck.occasionalForces?.length)throw Error("Duplicate forces.");
 for(const f of only.occasionalForces){
   if(norm(minus(actual.get(f.nodeIndex)??[0,0,0],f.forceN))>1e-7)throw Error("Service pressure was altered.");
   actual.delete(f.nodeIndex);
 }
 if([...actual.values()].some(v=>norm(v)>1e-7))throw Error("Additional OCC loads are outside service.");
 if(!r.susConverged||!r.opeConverged||!r.occConverged)throw Error("Incomplete native convergence.");
 const [a,b,c]=["OPE","OCC","SUS"].map(key=>r.caseResults?.find(q=>q.caseId===key));
 if(!a||!b||!c)throw Error("Missing native cases.");
 if([a,b,c].some(x=>x.nodeDofs.length!==deck.nodesM.length||x.supportReactions.length!==deck.supports.length||
   x.memberEndForces.length!==deck.elements.length||(x.rigidBodyPortLoads?.length??0)!==(deck.rigidBodies?.length??0)))
   throw Error("Incomplete native response.");
 const nodeDofs=a.nodeDofs.map((v,i)=>combine(v,b.nodeDofs[i],c.nodeDofs[i]));
 if(nodeDofs.some(x=>x.length!==6||!x.every(Number.isFinite)))throw Error("Invalid nodal motion.");
 const supportReactions=a.supportReactions.map((x,i)=>{
   const y=b.supportReactions[i],z=c.supportReactions[i],s=deck.supports[i];
   if(![x,y,z].every(v=>v.supportIndex===i&&v.nodeIndex===s.nodeIndex))throw Error("Support identity changed.");
   const w=port(x,y,z),law=restraintLaw(s,nodeDofs[s.nodeIndex],w.forceN,w.momentNm);
   return {...x,...w,status:law.status,law,sourceId:deck.reviewedSource!.supportRecordIds[i]};
 });
 const memberEndForces=a.memberEndForces.map((x,i)=>{
   const y=b.memberEndForces[i],z=c.memberEndForces[i],e=deck.elements[i];
   if(![x,y,z].every(v=>v.elementId===e.id&&v.localEndForces.length===12))throw Error("Member identity changed.");
   const localEndForces=combine(x.localEndForces,y.localEndForces,z.localEndForces);
   if(!localEndForces.every(Number.isFinite))throw Error("Nonfinite end action.");
   return {elementId:e.id,localEndForces};
 });
 const rigidBodyPortLoads=a.rigidBodyPortLoads?.map((x,i)=>{
   const y=b.rigidBodyPortLoads![i],z=c.rigidBodyPortLoads![i],link=deck.rigidBodies![i];
   if(![x,y,z].every(v=>v.bodyId===link.id&&v.startNode===link.startNode&&v.endNode===link.endNode))
     throw Error("Rigid port identity changed.");
   const start=port(x.start,y.start,z.start),end=port(x.end,y.end,z.end),g=x.gravity;
   const arm=minus(deck.nodesM[x.endNode],deck.nodesM[x.startNode]),lever=cross3(arm,end.forceN);
   const forceRelative=norm(plus(plus(start.forceN,end.forceN),g.forceN))/Math.max(1,norm(start.forceN)+norm(end.forceN)+norm(g.forceN));
   const momentRelative=norm(plus(plus(start.momentNm,end.momentNm),plus(lever,g.momentNm)))/
     Math.max(1,norm(start.momentNm)+norm(end.momentNm)+norm(lever)+norm(g.momentNm));
   if(!(forceRelative<=1e-5&&momentRelative<=1e-5))throw Error("Rigid equilibrium failed at "+x.bodyId);
   return {...x,start,end,forceRelative,momentRelative};
 });
 const fields={caseId:"SERVICE",nodeDofs,supportReactions,memberEndForces,rigidBodyPortLoads};
 return finishService(data,fields,false);
}
export function finishService(data:Assembly,fields:Omit<Case,"equilibrium">,direct:boolean){
 const {deck,thrust}=data,{memberEndForces}=fields;
 if(!thrust)throw Error("Missing pressure basis.");
 const check=balance(deck,data.members,fields);
 if(!(check.forcePct<=1&&check.momentPct<=1))throw Error("Combined equilibrium outside 1%.");
 const response:Case={...fields,equilibrium:{forceN:check.residualN,momentNm:check.residualNm,
   forceRelative:check.forcePct/100,momentRelative:check.momentPct/100}};
 const sections=deck.elements.flatMap((e,i)=>{
   if(e.physicalArc)return [];
   const A=data.members[i].areaM2, bore=(e.outerDiameterMm-2*e.wallThicknessMm)/1000;
   const f=memberEndForces[i].localEndForces;
   return [{id:e.id,axialStartMPa:-f[0]/A/1e6,axialEndMPa:f[6]/A/1e6,
     idealClosedMPa:thrust.pressurePa*Math.PI*bore*bore/4/A/1e6}];
 });
 return {response,check,sections,formula:direct?"W → W + T + P · simultaneous native contact path":"W + T + P = OPE + explicit OCC − SUS",
   scope:direct?"Equivalent axial forces with initial-strain recovery. Free bend expansion shifts only unrestrained subtrees. No pressure stiffening, Poisson strain or code utilization.":"Derived frictionless static response. Linear member strains and explicit face thrust. No Poisson correction, pressure stiffening, blind mass or code utilization."};
}

export function combinations(v:Record<string,string>){
 const list=(key:string)=>{
   const items=(v[key]??"").split(",").map(t=>t.trim()?Number(t):NaN);
   if(!items.every(Number.isFinite)||new Set(items).size!==items.length)throw Error("Enter unique numbers for "+key);
   return items;
 };
 const p=list("pressures"),dt=list("temperatures");
 if(p.some(x=>x<0))throw Error("Use nonnegative gauge pressures.");
 const modes=v.serviceEnds==="both"?["closed","cut"]:[v.thrust];
 if(!modes.every(m=>["closed","cut"].includes(m)))throw Error("Choose pressure transfer first.");
 return modes.flatMap(thrust=>p.flatMap(gauge=>dt.map(temperature=>({thrust,gauge,temperature}))));
}
