import type { PipeStressPhysicalArc, Vec3 } from "@g3d/core-contracts";
import { solvePhysicalMemberCandidateTs } from "./pipePhysicalMemberCandidate";
import { rotate12x12Ts,toLocal12Ts,toGlobal12Ts } from "./pipeStressMath";
const sub=(a:Vec3,b:Vec3)=>a.map((x,i)=>x-b[i]) as Vec3;
const add=(a:Vec3,b:Vec3)=>a.map((x,i)=>x+b[i]) as Vec3;
const scale=(a:Vec3,k:number)=>a.map(x=>x*k) as Vec3;
const dot=(a:Vec3,b:Vec3)=>a.reduce((p,x,i)=>p+x*b[i],0);
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=(a:Vec3)=>scale(a,1/Math.hypot(...a));
export function preparePhysicalArc(start:Vec3,end:Vec3,arc:PipeStressPhysicalArc,od:number,wall:number,E:number,G:number,gravity:Vec3,thermalStrain:number,pressureStrain:number,r3:[Vec3,Vec3,Vec3]){
 const path={kind:"arc" as const,start_m:start,end_m:end,center_m:arc.centerM,normal:arc.normal,sweep_rad:arc.sweepRad};
 const base={path,od_m:od,wall_m:wall,youngs_modulus_pa:E,shear_modulus_pa:G,in_plane_flexibility:arc.inPlaneFlexibility,out_of_plane_flexibility:arc.outOfPlaneFlexibility,torsion_flexibility:arc.torsionFlexibility};
 const g=solvePhysicalMemberCandidateTs({...base,uniform_load_n_per_m:gravity,uniform_axial_strain:0});
 const t=solvePhysicalMemberCandidateTs({...base,uniform_load_n_per_m:[0,0,0],uniform_axial_strain:thermalStrain});
 const p=solvePhysicalMemberCandidateTs({...base,uniform_load_n_per_m:[0,0,0],uniform_axial_strain:pressureStrain});
 const kg=Float64Array.from(g.global_stiffness.flat()),rt:[Vec3,Vec3,Vec3]=[0,1,2].map(i=>r3.map(r=>r[i]) as Vec3) as [Vec3,Vec3,Vec3];
 const loc=(a:number[])=>toLocal12Ts(Float64Array.from(a),r3);
 return {kg,kl:rotate12x12Ts(kg,rt),gravity:loc(g.equivalent_load),thermal:loc(t.equivalent_load),pressure:loc(p.equivalent_load),lengthM:g.physical_length_m};
}
/** Numerical station recovery of physical arc section wrenches; no certified peak bound. */
export function physicalArcSectionWrenches(start:Vec3,arc:PipeStressPhysicalArc,rootChord:Float64Array,r3:[Vec3,Vec3,Vec3],q:Vec3):Float64Array[]{
 const global=toGlobal12Ts(rootChord,r3),F0=scale(Array.from(global.slice(0,3)) as Vec3,-1),M0=scale(Array.from(global.slice(3,6)) as Vec3,-1);
 const n=unit(arc.normal),r=sub(start,arc.centerM),rv=cross(n,r),L=Math.hypot(...r)*Math.abs(arc.sweepRad);
 return Array.from({length:129},(_,i)=>{
   const s=L*i/128,theta=arc.sweepRad*s/L,pos=add(arc.centerM,add(scale(r,Math.cos(theta)),scale(rv,Math.sin(theta))));
   const t=scale(add(scale(r,-Math.sin(theta)),scale(rv,Math.cos(theta))),arc.sweepRad/L),y=cross(n,t);
   const integralMinusPoint=add(scale(sub(arc.centerM,pos),s),scale(add(scale(r,Math.sin(theta)),scale(rv,1-Math.cos(theta))),L/arc.sweepRad));
   const F=sub(F0,scale(q,s)),M=sub(sub(M0,cross(sub(pos,start),F0)),cross(integralMinusPoint,q));
   return Float64Array.from([dot(F,t),dot(F,y),dot(F,n),dot(M,t),dot(M,y),dot(M,n)]);
 });
}
