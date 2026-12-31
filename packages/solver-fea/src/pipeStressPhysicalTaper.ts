import type { PipeStressPhysicalTaper,Vec3 } from "@g3d/core-contracts";
import { solvePhysicalMemberCandidateTs } from "./pipePhysicalMemberCandidate";
import { rotate12x12Ts,toLocal12Ts } from "./pipeStressMath";
export function preparePhysicalTaper(start:Vec3,end:Vec3,taper:PipeStressPhysicalTaper,od:number,wall:number,E:number,G:number,density:number,fluidDensity:number,insulationMass:number,strain:number,r3:[Vec3,Vec3,Vec3]){
 const endOd=taper.endOuterDiameterMm/1000,endWall=taper.endWallThicknessMm/1000;
 const weight=(t:number)=>{const d=od+(endOd-od)*t,w=wall+(endWall-wall)*t,ri=d/2-w;return -9.80665*(density*Math.PI*((d/2)**2-ri**2)+fluidDensity*Math.PI*ri**2+(insulationMass+((taper.endInsulationMassKgM??insulationMass)-insulationMass)*t));};
 const q0=weight(0),qMid=weight(.5),qEnd=weight(1),q2=2*(qEnd+q0-2*qMid),q1=qEnd-q0-q2;
 const base={path:{kind:"straight" as const,start_m:start,end_m:end},od_m:od,wall_m:wall,end_od_m:endOd,end_wall_m:endWall,youngs_modulus_pa:E,shear_modulus_pa:G,in_plane_flexibility:1,out_of_plane_flexibility:1,torsion_flexibility:1};
 const g=solvePhysicalMemberCandidateTs({...base,uniform_load_n_per_m:[0,q0,0],load_linear_n_per_m:[0,q1,0],load_quadratic_n_per_m:[0,q2,0],uniform_axial_strain:0});
 const th=solvePhysicalMemberCandidateTs({...base,uniform_load_n_per_m:[0,0,0],uniform_axial_strain:strain});
 const kg=Float64Array.from(g.global_stiffness.flat()),rt:[Vec3,Vec3,Vec3]=[0,1,2].map(i=>r3.map(r=>r[i]) as Vec3) as [Vec3,Vec3,Vec3];
 const loc=(a:number[])=>toLocal12Ts(Float64Array.from(a),r3);
 return {kg,kl:rotate12x12Ts(kg,rt),gravity:loc(g.equivalent_load),thermal:loc(th.equivalent_load),pressure:new Float64Array(12),lengthM:g.physical_length_m,weights:[q0,q1,q2] as Vec3};
}
export function physicalTaperSections(root:Float64Array,taper:PipeStressPhysicalTaper,od:number,wall:number,corr:number,L:number,weights:Vec3,r3:[Vec3,Vec3,Vec3],isRange:boolean){
 return Array.from({length:129},(_,i)=>{
   const f=i/128,s=f*L;
   const forceY=isRange?0:L*(weights[0]*f+weights[1]*f*f/2+weights[2]*f**3/3),firstY=isRange?0:L*L*(weights[0]*f*f/2+weights[1]*f**3/3+weights[2]*f**4/4);
   const F=[-root[0]-r3[0][1]*forceY,-root[1]-r3[1][1]*forceY,-root[2]-r3[2][1]*forceY];
   const M=[-root[3],-root[4]-s*root[2]+r3[2][1]*(firstY-s*forceY),-root[5]+s*root[1]-r3[1][1]*(firstY-s*forceY)];
   const d=od+(taper.endOuterDiameterMm/1000-od)*f,t=wall+(taper.endWallThicknessMm/1000-wall)*f,r=d/2,ri=r-t,rie=r-(t-corr);
   return {w:Float64Array.from([...F,...M]),area:Math.PI*(r*r-ri*ri),z:Math.PI/4*(r**4-rie**4)/r};
 });
}
