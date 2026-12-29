import type {NonlinearPipeStressSpec,Vec3} from "@g3d/core-contracts";
import {solveExactNormalContacts,type IdealNormalContact} from "./pipeStressIdealNormal";
import type {ExactConstraintRow} from "./pipeStressExactConstraint";
import {assertSupportRigidModeRank,supportRigidGroups,type ActiveSupportDirection} from "./pipeStressRigidModeRank";
import type {Slip2} from "./pipeStressContactHistory";
type SupportEval={status:string;rx:Vec3;mom:Vec3;fric:number;lifted:boolean};
/** Exact cold reference pipe support path: source ideal/finite normal and individual zero constraints. */
export function solvePipeExactNormalCase(spec:NonlinearPipeStressSpec,KBase:Float64Array,fExt:Float64Array,seed?:{u:Float64Array}){
 const n=fExt.length,K=new Float64Array(KBase),f=new Float64Array(fExt),base:ExactConstraintRow[]=[],contacts:IdealNormalContact[]=[],rowBySupport=new Map<number,number[]>(),contactBySupport=new Map<number,number>();
 for(const [i,s] of spec.supports.entries()){
  const d=6*s.nodeIndex;
  if(s.kind==="anchor"||s.kind==="fixed_dof"){const ds=s.kind==="anchor"?[0,1,2,3,4,5]:[s.dof];rowBySupport.set(i,ds.map(j=>{const index=base.length;base.push({id:"support:"+i+":"+j,terms:[[d+j,1]],value:0});return index;}));}
  else if(s.kind==="normal_constraint"){contactBySupport.set(i,contacts.length);contacts.push({id:"support:"+i,terms:s.direction.flatMap((v,j)=>v?[[d+j,v] as const]:[]),gapM:s.gapM,bilateral:s.bilateral,stiffnessNm:s.stiffnessNm});}
  else if(s.kind==="spring_hanger"){K[(d+1)*n+d+1]+=s.springRateNm;f[d+1]+=s.coldLoadN;}
  else throw Error("Exact normal HOLD: legacy penalty support in exact reference");
 }
 for(const b of spec.rigidBodies??[]){
  const a=b.startNode*6,z=b.endNode*6,r=spec.nodesM[b.endNode].map((v,i)=>v-spec.nodesM[b.startNode][i]),B=[[0,r[2],-r[1]],[-r[2],0,r[0]],[r[1],-r[0],0]];
  for(let j=0;j<3;j++){base.push({id:b.id+":u"+j,terms:[[z+j,1],[a+j,-1],...B[j].flatMap((v,i)=>v?[[a+i+3,-v] as const]:[])],value:0},{id:b.id+":r"+j,terms:[[z+j+3,1],[a+j+3,-1]],value:0});}
 }
 const prior=seed?contacts.map(c=>c.bilateral||c.gapM+c.terms.reduce((s,[d,v])=>s+v*seed.u[d],0)<=1e-10):undefined;
 const result=solveExactNormalContacts(n,K,f,base,contacts,prior),u=Float64Array.from(result.linear.displacements);
 const rank:ActiveSupportDirection[]=[];for(const [i,s] of spec.supports.entries()){
  if(s.kind==="normal_constraint"){const c=result.contacts[contactBySupport.get(i)!];if(c.active&&(s.bilateral||c.normalForceN>0))rank.push({nodeIndex:s.nodeIndex,direction:s.direction});}
  else if(s.kind==="fixed_dof")rank.push({nodeIndex:s.nodeIndex,direction:[0,1,2].map(j=>Number(j===s.dof%3)) as Vec3,rotationOnly:s.dof>=3});
  else if(s.kind==="spring_hanger"&&s.springRateNm>0)rank.push({nodeIndex:s.nodeIndex,direction:[0,1,0]});
 }
 assertSupportRigidModeRank(spec.nodesM,supportRigidGroups(spec),rank,"accepted exact normal");
 const sups:SupportEval[]=spec.supports.map((s,i)=>{
  const rx:Vec3=[0,0,0],mom:Vec3=[0,0,0],r=rowBySupport.get(i);
  if(r){const ds=s.kind==="anchor"?[0,1,2,3,4,5]:s.kind==="fixed_dof"?[s.dof]:[];ds.forEach((d,j)=>{if(d<3)rx[d]=result.linear.constraintReactions[r[j]];else mom[d-3]=result.linear.constraintReactions[r[j]];});return{status:s.kind==="anchor"?"ANCHORED":"FIXED_DOF",rx,mom,fric:0,lifted:false};}
  if(s.kind==="normal_constraint"){const c=result.contacts[contactBySupport.get(i)!];for(let j=0;j<3;j++)rx[j]=c.normalForceN*s.direction[j];return{status:c.active?s.bilateral?"BILATERAL_CLOSED":"CONTACT_CLOSED":"CONTACT_OPEN",rx,mom,fric:0,lifted:!c.active};}
  if(s.kind==="spring_hanger"){rx[1]=s.coldLoadN-s.springRateNm*u[6*s.nodeIndex+1];return{status:"SPRING",rx,mom,fric:0,lifted:false};}
  throw Error("Exact normal HOLD: unknown support result");
 });
 return{u,converged:true,sups,Kt:KBase,slip:spec.supports.map(()=>[0,0] as Slip2),residual:result.freeResidual,iterations:result.iterations};
}
