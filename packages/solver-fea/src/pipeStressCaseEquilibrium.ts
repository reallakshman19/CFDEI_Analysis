import type {PipeStressCaseResult,Vec3} from "@g3d/core-contracts";
/** Independent dimensioned six-axis external equilibrium about the first physical node. */
export function recoverCaseEquilibrium(caseId:string,nodes:Vec3[],f:Float64Array,supports:PipeStressCaseResult["supportReactions"]):PipeStressCaseResult["equilibrium"]{
 const forceN:Vec3=[0,0,0],momentNm:Vec3=[0,0,0];let forceScale=0,momentScale=0;
 const add=(i:number,v:Vec3,m:Vec3)=>{
  const r=nodes[i].map((x,j)=>x-nodes[0][j]);
  const mr:Vec3=[m[0]+r[1]*v[2]-r[2]*v[1],m[1]+r[2]*v[0]-r[0]*v[2],m[2]+r[0]*v[1]-r[1]*v[0]];
  for(let j=0;j<3;j++){forceN[j]+=v[j];momentNm[j]+=mr[j];}
  forceScale+=Math.hypot(...v);momentScale+=Math.hypot(...m)+Math.hypot(...r)*Math.hypot(...v);
 };
 for(let i=0;i<nodes.length;i++)add(i,[f[6*i],f[6*i+1],f[6*i+2]],[f[6*i+3],f[6*i+4],f[6*i+5]]);
 supports.forEach(q=>add(q.nodeIndex,q.forceN,q.momentNm));
 const forceRelative=Math.hypot(...forceN)/Math.max(1,forceScale),momentRelative=Math.hypot(...momentNm)/Math.max(1,momentScale);
 if(forceRelative>1e-6||momentRelative>1e-6)throw new Error("Pipe stress HOLD: "+caseId+" global equilibrium failed.");
 return {forceN,momentNm,forceRelative,momentRelative};
}

import type {NonlinearPipeSupportSpec} from "@g3d/core-contracts";
import {rigidProjectForce,type RigidProjection} from "./pipeStressRigidProjection";
/** Project full physical raw reactions to the actual anchored port, accounting for co-located supports. */
export function recoverAnchorReactions(supports:NonlinearPipeSupportSpec[],evals:Array<{rx:Vec3;mom:Vec3}>,K:Float64Array,u:Float64Array,f:Float64Array,rigid:RigidProjection|null):void{
 if(!supports.some(s=>s.kind==="anchor"))return;
 const n=u.length,raw=Float64Array.from(f,(v,d)=>-v+u.reduce((a,x,j)=>a+K[d*n+j]*x,0));
 supports.forEach((s,i)=>{if(s.kind!=="anchor")for(let j=0;j<3;j++){raw[6*s.nodeIndex+j]-=evals[i].rx[j];raw[6*s.nodeIndex+j+3]-=evals[i].mom[j];}});
 const reactions=rigid?rigidProjectForce(rigid,raw):raw;
 supports.forEach((s,i)=>{if(s.kind==="anchor"){const d=s.nodeIndex*6;evals[i].rx=[reactions[d],reactions[d+1],reactions[d+2]];evals[i].mom=[reactions[d+3],reactions[d+4],reactions[d+5]];}});
}
