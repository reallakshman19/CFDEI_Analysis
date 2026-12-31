import {cross3,dot3,minus,plus,times,type Vec3} from "@g3d/core-contracts";
import type {Mesh} from "./teeMeshTypes";

export type Load={node_index:number;load_6dof:number[]};
const zero=():Vec3=>[0,0,0];
const circle=(r:number)=>Math.PI*r*r;

// One shared line on the inner cylinders. Extending the two cylinders
// separately to the old midsurface seam leaves an unpressurised slit.
export function borePoint(p:Vec3,R:number,r:number,branch:boolean,seam:boolean):Vec3{
 const [x,y,z]=p;
 if(branch||seam){
   const scale=r/Math.hypot(x,z),w=z*scale;
   return [x*scale,seam?Math.sqrt(R*R-w*w):y,w];
 }
 const scale=R/Math.hypot(y,z);
 return [x,y*scale,z*scale];
}

// Bilinear consistent nodal forces, tensor Gauss rule exact for N_i times
// the oriented area vector. Project translations back to the same shell IDs.
export function pressurePatch(x:Vec3[],p:number){
 const f=x.map(zero),g=1/Math.sqrt(3);
 const u=[-1,1,1,-1],v=[-1,-1,1,1];
 for(const a of [-g,g])for(const b of [-g,g]){
   let du=zero(),dv=zero();
   x.forEach((q,i)=>{
     du=plus(du,times(q,u[i]*(1+v[i]*b)/4));
     dv=plus(dv,times(q,v[i]*(1+u[i]*a)/4));
   });
   const load=times(cross3(du,dv),p);
   x.forEach((_,i)=>{f[i]=plus(f[i],times(load,(1+u[i]*a)*(1+v[i]*b)/4));});
 }
 return f;
}

export function boreTransfer(mesh:Mesh,R:number,r:number,p:number,cap:Load[],origin:Vec3){
 if(!(R>=r&&r>0&&Number.isFinite(p)))throw Error("Check intersection of the two bore surfaces.");
 const seam=new Set(mesh.weld_toe_ring),xyz=mesh.node_coords;
 const point=(id:number)=>xyz.slice(3*id,3*id+3) as Vec3;
 const forces=Array.from({length:xyz.length/3},zero);
 const resultants=[zero(),zero()];
 let reversed=0;
 mesh.elem_region.forEach((region,i)=>{
   const ids=Array.from(mesh.quad_conn.slice(4*i,4*i+4)),branch=region===2;
   const x=ids.map(id=>borePoint(point(id),R,r,branch,seam.has(id)));
   const f=pressurePatch(x,p);
   const normal=x.reduce(plus,zero());
   normal[branch?1:0]=0;
   if(p>0&&dot3(f.reduce(plus,zero()),normal)<=0)reversed++;
   f.forEach((value,j)=>{
     const k=ids[j];
     forces[k]=plus(forces[k],value);
     resultants[+branch]=plus(resultants[+branch],value);
   });
 });
 // A faceted open ring encloses less area than a circle. Supply the missing
 // projected strip at that same cut, distinct from the circular end force.
 const n=mesh.branch_top_ring.length,area=circle(r),polygon=n*r*r*Math.sin(2*Math.PI/n)/2;
 const stripN=p*(area-polygon);
 for(const id of mesh.branch_top_ring)forces[id][1]-=stripN/n;
 const wallN=forces.reduce(plus,zero());
 const wallNm=forces.reduce((m,f,i)=>plus(m,cross3(minus(point(i),origin),f)),zero());
 for(const a of cap)forces[a.node_index]=plus(forces[a.node_index],a.load_6dof.slice(0,3) as Vec3);
 const loads=forces.map((f,node_index)=>({node_index,load_6dof:[...f,0,0,0]}));
 const balanceN=forces.reduce(plus,zero());
 const audit={headerRadiusM:R,branchRadiusM:r,capN:p*area,meanCapN:p*circle(mesh.branch_mean_radius_m),
   headerN:resultants[0],branchN:resultants[1],wallN,wallNm,stripN,balanceN,reversed};
 if(![...balanceN,...wallNm].every(Number.isFinite))throw Error("Invalid pressure projection.");
 return {loads,audit};
}
