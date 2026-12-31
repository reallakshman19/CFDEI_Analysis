import {plus,minus,cross3,times,type Vec3 as V,type TeeSubmodelStaticRequest as Request} from "@g3d/core-contracts";
import type {Mesh} from "./teeMeshTypes";


// The cut only consumes the kinematics and condensed rotational system.
type Face={
 ids:number[];axes:V[];u:number[][];t:number;
 edge(i:number,j:number):{row:Float64Array<ArrayBuffer>;w:number};
 jac(r:number,s:number):{dx:number[];dy:number[];inv:number[][];det:number};
};
type Build=(g:Face,nu:number)=>{k:Float64Array;f:Float64Array};
const zero=():V=>[0,0,0];
const at=(x:ArrayLike<number>,i:number):V=>[x[3*i],x[3*i+1],x[3*i+2]];

// Internal nodal work on a cut. Recover membrane and tied transverse shear
// from the displacement field. Rotational work includes the native drilling
// term. Keep this distinct from summing the prescribed nodal loads.
function work(g:Face,rot:Float64Array,req:Request,build:Build){
 const {k,f}=build(g,req.poissonsRatio);
 const theta=g.ids.flatMap(id=>at(rot,id));
 const couples=g.ids.map((_,i)=>[0,1,2].map(j=>{
   const a=3*i+j;
   return req.youngsModulusPa*(theta.reduce((v,t,b)=>v+k[12*a+b]*t,0)-f[a]);
 }) as V);
 const [x,y,z]=g.axes,nu=req.poissonsRatio;
 const C=req.youngsModulusPa*g.t/(1-nu*nu);
 const edges=[g.edge(0,1),g.edge(3,2),g.edge(0,3),g.edge(1,2)];
 const shear=edges.map(e=>e.w+theta.reduce((v,t,b)=>v+e.row[b]*t,0));
 const forces=g.ids.map(zero);
 for(const r of [-1/Math.sqrt(3),1/Math.sqrt(3)])for(const s of [-1/Math.sqrt(3),1/Math.sqrt(3)]){
   const {dx,dy,inv,det}=g.jac(r,s);
   const deriv=(v:number[],a:number)=>v.reduce((b,d,i)=>b+d*g.u[i][a],0);
   const xx=deriv(dx,0),yy=deriv(dy,1);
   const Nxx=C*(xx+nu*yy),Nyy=C*(yy+nu*xx),Nxy=C*(1-nu)/2*(deriv(dx,1)+deriv(dy,0));
   const fz=[0,0,0,0];
   for(const [a,b] of inv){
     const w=[a*(1-s)/2,a*(1+s)/2,b*(1-r)/2,b*(1+r)/2];
     const Q=5*C*(1-nu)/12*w.reduce((v,h,i)=>v+h*shear[i],0);
     for(const [j,[lo,hi]] of [[0,1],[3,2],[0,3],[1,2]].entries()){
       fz[lo]-=Q*w[j]/2;fz[hi]+=Q*w[j]/2;
     }
   }
   for(let i=0;i<4;i++){
     const membrane=plus(times(x,Nxx*dx[i]+Nxy*dy[i]),times(y,Nxy*dx[i]+Nyy*dy[i]));
     forces[i]=plus(forces[i],times(plus(membrane,times(z,fz[i])),det));
   }
 }
 return {forces,couples};
}

export function cutResultants(mesh:Mesh,elements:{g:Face}[],rot:Float64Array,req:Request,build:Build,internal?:Float64Array){
 const top=new Set(mesh.branch_top_ring),x=mesh.node_coords;
 const origin:V=[0,x[3*mesh.branch_top_ring[0]+1],0];
 const outer=req.mesh.headerLengthM/2;
 const thrust=req.internalPressurePa*Math.PI*(mesh.branch_mean_radius_m-req.mesh.branchWallMm/2000)**2;
 return (["branch","header"] as const).map(cut=>{
   // The outer branch band, or the entire junction less the last row on
   // each header end. Radial pressure at each complete cut is self-balanced.
   const inside=({g}:typeof elements[number])=>cut==="branch"?g.ids.some(i=>top.has(i)):
     g.ids.every(i=>Math.abs(x[3*i])<outer-1e-9);
   const outside=new Set<number>(),nodes=new Set<number>();
   for(const el of elements)if(!inside(el))for(const id of el.g.ids)outside.add(id);
   let forceN=zero(),momentNm=zero();
   for(const [j,el] of elements.entries()){
     const {g}=el;
     if(!inside(el)||!g.ids.some(id=>outside.has(id)))continue;
     const {forces,couples}=internal?{
       forces:g.ids.map((_,i)=>at(internal,8*j+2*i)),
       couples:g.ids.map((_,i)=>at(internal,8*j+2*i+1))
     }:work(g,rot,req,build);
     g.ids.forEach((id,i)=>{
       if(!outside.has(id))return;
       nodes.add(id);
       forceN=minus(forceN,forces[i]);
       momentNm=minus(momentNm,plus(couples[i],cross3(minus(at(x,id),origin),forces[i])));
     });
   }
   if(!nodes.size)throw Error("No independent cut through this mesh.");
   const deltaN=minus(forceN,[0,cut==="branch"?thrust:0,0]),deltaNm=minus(momentNm,req.branchMomentNm);
   const error=(v:V,scale:number)=>scale?100*Math.max(...v.map(Math.abs))/scale:null;
   return {cut,nodes:nodes.size,forceN,momentNm,deltaN,deltaNm,
     forcePct:error(deltaN,Math.abs(thrust)),momentPct:error(deltaNm,Math.hypot(...req.branchMomentNm))};
 });
}
