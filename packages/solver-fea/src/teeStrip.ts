import {unit3,cross3,dot3,type StripJob,type StripResult,type Vec3} from "@g3d/core-contracts";
import {section,basis,periodic,type Section} from "./stripSection";
import {read3} from "./stripBoundary";
import {equilibrate} from "./stripEquilibrium";

export function gaugeGradient(s:Section,x:Float64Array,point:Vec3,axis:Vec3,tangent:Vec3){
 const [X,Y,Z]=point,b=Math.hypot(X,Z),h=Math.hypot(Y,Z),a=Math.atan2(Z,X);
 const angular=s.angles.map(v=>periodic(a-v,s.n));
 const direction=(v:Vec3)=>[(v[0]*X+v[2]*Z)/b,(v[1]*Y+v[2]*Z)/h,(v[2]*X-v[0]*Z)/(b*b)];
 const A=direction(axis),T=direction(tangent);
 let dTuA=0,dAuT=0,count=0;
 for(const {bi,hj,at} of s.cells){
   const eps=64*Number.EPSILON*Math.max(b,h);
   if(b<bi.a-eps||b>bi.b+eps||h<hj.a-eps||h>hj.b+eps)continue;
   const B=basis(bi.knots,b),H=basis(hj.knots,h);
   for(const [k,q] of angular.entries())for(const [i,row] of at.entries())for(const [j,id] of row.entries()){
     const u=read3(x,k*s.nodes.length+id);
     const db=q.f*B.d[i]*H.f[j],dh=q.f*B.f[i]*H.d[j],dt=q.d*B.f[i]*H.f[j];
     dTuA+=dot3(u,axis)*(db*T[0]+dh*T[1]+dt*T[2]);
     dAuT+=dot3(u,tangent)*(db*A[0]+dh*A[1]+dt*A[2]);
   }
   count++;
 }
 if(!count||!Number.isFinite(dTuA+dAuT))throw Error("Gauge outside the strip. Review reach.");
 return {dTuA:dTuA/count,dAuT:dAuT/count};
}

export function recoverStrip(job:StripJob):StripResult{
 const {deck,options:{order,reach,harmonics,neighbours,tolerance,maxSteps},motion,quads,regions}=job;
 if(![order,harmonics,neighbours,maxSteps].every(Number.isSafeInteger)||order<2||order>8||
    harmonics<2||harmonics>48||neighbours<6||neighbours>128||maxSteps<1||
    !(reach>0&&tolerance>0&&tolerance<1))throw Error("Review strip order, harmonics, reach, neighbours and PCG settings.");
 if(!deck.borePressure||!deck.rightHand||deck.stationLayout!=="graded"||deck.mesh.padThicknessMm||
    !(deck.youngsModulusPa>0&&deck.poissonsRatio> -1&&deck.poissonsRatio<.5))
   throw Error("Use an unpadded graded tee with physical moments and bore pressure.");
 if(!motion.p.length||motion.p.length!==motion.u.length||motion.p.length!==motion.rotation.length||
    quads.length!==4*regions.length||!quads.every(i=>3*i+2<motion.p.length)||!job.stations.length)
   throw Error("Incomplete shell motion or topology.");
 const s=section(job),{headerReachM,branchReachM}=s;
 const G=deck.youngsModulusPa*1e-6/(2+2*deck.poissonsRatio);
 const {x,...solve}=equilibrate(job,s,G);
 const rows:StripResult["rows"]=[],buried:string[]=[];
 for(const {node,element,side,angle,offset} of job.stations){
   const branch=side==="branch",axis:Vec3=branch?[0,1,0]:[1,0,0];
   const p=read3(motion.p,node),normal=unit3(branch?[p[0],0,p[2]]:[0,p[1],p[2]]);
   const tangent=cross3(normal,axis);
   for(const face of ["inner","outer"] as const){
     const d=(face==="outer"?.5:-.5)*(branch?s.w:s.t);
     const pointM=p.map((v,i)=>v+d*normal[i]) as Vec3;
     const [X,Y,Z]=pointM,gauge=[side,angle,offset,face].join("/");
     // A nominal outer face inside the other wall is not a free surface.
     if(face==="outer"&&(branch?Math.hypot(Y,Z)<s.R+s.t/2:Math.hypot(X,Z)<s.r+s.w/2)){
       buried.push(gauge);continue;
     }
     const {dTuA,dAuT}=gaugeGradient(s,x,pointM,axis,tangent);
     rows.push({gauge,node,element,pointM,face,dTuA,dAuT,shearMPa:G*(dTuA+dAuT)});
   }
 }
 return {rows,buried,...solve,shearModulusMPa:G,headerReachM,branchReachM,
   freeDofs:3*s.n*s.nodes.filter(k=>!k.fixed).length};
}
