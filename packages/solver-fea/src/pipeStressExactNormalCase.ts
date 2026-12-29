import type {NonlinearPipeStressSpec,Vec3,ExactContactHistoryReceipt,PipeStressKinematicLinkLoad} from "@g3d/core-contracts";
import {solveExactNormalContacts,type IdealNormalContact} from "./pipeStressIdealNormal";
import type {ExactConstraintRow} from "./pipeStressExactConstraint";
import {assertSupportRigidModeRank,supportRigidGroups,type ActiveSupportDirection} from "./pipeStressRigidModeRank";
import type {Slip2} from "./pipeStressContactHistory";
const dot=(a:Vec3,b:Vec3)=>a.reduce((v,x,i)=>v+x*b[i],0);
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const tangentBasis=(n:Vec3):[Vec3,Vec3]=>{const axis=n.findIndex(v=>Math.abs(v)===1);if(axis>=0)return [0,1,2].filter(i=>i!==axis).map(i=>[0,1,2].map(j=>Number(i===j))) as [Vec3,Vec3];const t=cross(Math.abs(n[2])<.9?[0,0,1]:[0,1,0],n),l=Math.hypot(...t),a=t.map(x=>x/l) as Vec3;return[a,cross(n,a)];};
type SupportEval={status:string;rx:Vec3;mom:Vec3;fric:number;lifted:boolean};
/** Exact cold reference pipe support path: source ideal/finite normal and individual zero constraints. */
export function solvePipeExactNormalCase(spec:NonlinearPipeStressSpec,KBase:Float64Array,fExt:Float64Array,seed?:{u:Float64Array;slip?:Slip2[];sups?:SupportEval[]},fraction=1){
 const n=fExt.length,K=new Float64Array(KBase),f=new Float64Array(fExt),base:ExactConstraintRow[]=[],contacts:IdealNormalContact[]=[],rowBySupport=new Map<number,number[]>(),contactBySupport=new Map<number,number>();
 for(const [i,s] of spec.supports.entries()){
  const d=6*s.nodeIndex;
  if(s.kind==="anchor"||s.kind==="fixed_dof"){const ds=s.kind==="anchor"?[0,1,2,3,4,5]:[s.dof];rowBySupport.set(i,ds.map(j=>{const index=base.length;base.push({id:"support:"+i+":"+j,terms:[[d+j,1]],value:0});return index;}));}
  else if(s.kind==="normal_constraint"){contactBySupport.set(i,contacts.length);const basis=tangentBasis(s.direction),terms=(dir:Vec3)=>dir.flatMap((v,j)=>v?[[d+j,v] as const]:[]);const friction=s.frictionMu>0?{mu:s.frictionMu,tangents:[terms(basis[0]),terms(basis[1])] as [ReturnType<typeof terms>,ReturnType<typeof terms>],referenceM:seed?.slip?.[i]??[0,0] as Slip2,initialForceN:basis.map(t=>dot(t,seed?.sups?.[i]?.rx??[0,0,0])) as Slip2}:undefined;contacts.push({id:"support:"+i,terms:terms(s.direction),gapM:s.gapM,bilateral:s.bilateral,stiffnessNm:s.stiffnessNm,friction});}
  else if(s.kind==="spring_hanger"){K[(d+1)*n+d+1]+=s.springRateNm;f[d+1]+=s.coldLoadN*fraction;}
  else throw Error("Exact normal HOLD: legacy penalty support in exact reference");
 }
 for(const b of spec.rigidBodies??[]){
  const a=b.startNode*6,z=b.endNode*6,r=spec.nodesM[b.endNode].map((v,i)=>v-spec.nodesM[b.startNode][i]),B=[[0,r[2],-r[1]],[-r[2],0,r[0]],[r[1],-r[0],0]];
  for(let j=0;j<3;j++){base.push({id:b.id+":u"+j,terms:[[z+j,1],[a+j,-1],...B[j].flatMap((v,i)=>v?[[a+i+3,-v] as const]:[])],value:0},{id:b.id+":r"+j,terms:[[z+j+3,1],[a+j+3,-1]],value:0});}
 }
 const linkRows=(spec.kinematicLinks??[]).map(l=>({l,indices:Array.from({length:6},(_,j)=>{const i=base.length;base.push({id:l.id+":"+j,terms:[[6*l.endNode+j,1],[6*l.startNode+j,-1]],value:0});return i;})}));
 const prior=seed?contacts.map(c=>c.bilateral||c.gapM+c.terms.reduce((s,[d,v])=>s+v*seed.u[d],0)<=1e-10):undefined;
 const result=solveExactNormalContacts(n,K,f,base,contacts,prior),u=Float64Array.from(result.linear.displacements);
 const rank:ActiveSupportDirection[]=[];for(const [i,s] of spec.supports.entries()){
  if(s.kind==="normal_constraint"){const c=result.contacts[contactBySupport.get(i)!];if(c.active&&(s.bilateral||c.normalForceN>0)){rank.push({nodeIndex:s.nodeIndex,direction:s.direction});if(c.mode==="STICK")for(const t of tangentBasis(s.direction))rank.push({nodeIndex:s.nodeIndex,direction:t});else if(c.mode==="SLIP"){const b=tangentBasis(s.direction),t=c.relativeTangentM,l=Math.hypot(...t);if(l>0)rank.push({nodeIndex:s.nodeIndex,direction:b[0].map((x,j)=>(-t[1]*x+t[0]*b[1][j])/l) as Vec3});}}}
  else if(s.kind==="fixed_dof")rank.push({nodeIndex:s.nodeIndex,direction:[0,1,2].map(j=>Number(j===s.dof%3)) as Vec3,rotationOnly:s.dof>=3});
  else if(s.kind==="spring_hanger"&&s.springRateNm>0)rank.push({nodeIndex:s.nodeIndex,direction:[0,1,0]});
 }
 assertSupportRigidModeRank(spec.nodesM,supportRigidGroups(spec),rank,"accepted exact normal");
 for(const [i,s] of spec.supports.entries())if(s.kind==="normal_constraint"&&s.bilinear){const c=result.contacts[contactBySupport.get(i)!];if(c.active&&Math.abs(c.normalForceN)>s.bilinear.yieldForceN+1e-6)throw Error("Exact normal HOLD: original bilinear yield exceeded for support "+i+"; post-yield path not qualified");}
 const sups:SupportEval[]=spec.supports.map((s,i)=>{
  const rx:Vec3=[0,0,0],mom:Vec3=[0,0,0],r=rowBySupport.get(i);
  if(r){const ds=s.kind==="anchor"?[0,1,2,3,4,5]:s.kind==="fixed_dof"?[s.dof]:[];ds.forEach((d,j)=>{if(d<3)rx[d]=result.linear.constraintReactions[r[j]];else mom[d-3]=result.linear.constraintReactions[r[j]];});return{status:s.kind==="anchor"?"ANCHORED":"FIXED_DOF",rx,mom,fric:0,lifted:false};}
  if(s.kind==="normal_constraint"){const c=result.contacts[contactBySupport.get(i)!];for(const [d,v] of c.reaction)rx[d%6]+=v;return{status:c.active?s.frictionMu>0?c.mode==="SLIP"?"SLIDING":"STICK":s.bilateral?"BILATERAL_CLOSED":"CONTACT_CLOSED":"CONTACT_OPEN",rx,mom,fric:Math.hypot(...c.frictionN),lifted:!c.active};}
  if(s.kind==="spring_hanger"){rx[1]=s.coldLoadN*fraction-s.springRateNm*u[6*s.nodeIndex+1];return{status:"SPRING",rx,mom,fric:0,lifted:false};}
  throw Error("Exact normal HOLD: unknown support result");
 });
 const kinematicLinkLoads:PipeStressKinematicLinkLoad[]=linkRows.map(({l,indices})=>{const end=indices.map(i=>result.linear.constraintReactions[i]),start=end.map(x=>-x);return{id:l.id,startNode:l.startNode,endNode:l.endNode,start:{forceN:start.slice(0,3) as Vec3,momentNm:start.slice(3) as Vec3},end:{forceN:end.slice(0,3) as Vec3,momentNm:end.slice(3) as Vec3}};});
 const exactContacts:ExactContactHistoryReceipt[]=spec.supports.flatMap((s,i)=>{
  if(s.kind!=="normal_constraint")return[];const c=result.contacts[contactBySupport.get(i)!],limit=s.frictionMu*(s.bilateral?Math.abs(c.normalForceN):Math.max(0,c.normalForceN)),slip=Math.hypot(...c.relativeTangentM);
  return[{supportIndex:i,nodeIndex:s.nodeIndex,status:c.mode,normalForceN:c.normalForceN,frictionN:c.frictionN,clearanceM:c.clearanceM,relativeTangentM:c.relativeTangentM,committedReferenceM:c.referenceM,frictionLimitN:limit,normalClosureResidualM:c.active?Math.abs(c.clearanceM+(s.stiffnessNm?c.normalForceN/s.stiffnessNm:0)):Math.max(0,-c.clearanceM),coulombResidualN:Math.max(0,Math.hypot(...c.frictionN)-limit),slipOppositionResidualN:c.mode==="SLIP"&&slip>0?Math.hypot(...c.frictionN.map((v,j)=>v+limit*c.relativeTangentM[j]/slip)):0,...(s.bilinear?{bilinearYieldForceN:s.bilinear.yieldForceN,bilinearYieldMarginN:s.bilinear.yieldForceN-Math.abs(c.normalForceN),bilinearLawStatus:c.active?"ELASTIC" as const:"OPEN" as const}:{})}];
 });
 return{u,converged:true,sups,Kt:KBase,exactContacts,kinematicLinkLoads,slip:spec.supports.map((s,i)=>s.kind==="normal_constraint"?result.contacts[contactBySupport.get(i)!].referenceM:[0,0] as Slip2),residual:result.freeResidual,iterations:result.iterations};
}
