import {cross3,dot3,plus,times,unit3,type Vec3 as V,type TeeSignedStation,type TeeSubmodelStaticRequest as Request} from "@g3d/core-contracts";

export type Corner={axes:V[];area:number;twist:number;approach:boolean;membrane:V;bending:V};
export function cylinderGauge(side:TeeSignedStation["side"],p:V,corners:Corner[],req:Request){
 const axial:V=side==="branch"?[0,1,0]:[1,0,0];
 const normal=unit3(side==="branch"?[p[0],0,p[2]]:[0,p[1],p[2]]);
 const transverse=cross3(normal,axial);
 if(corners.length!==4||corners.filter(c=>c.approach).length!==1)throw Error("Expected four shell corners at a cylinder station.");
 // Transport each tangent frame by the shortest rotation taking its facet normal to the cylinder normal.
 const R=Math.hypot(...(side==="branch"?[p[0],p[2]]:[p[1],p[2]]));
 const zeta=(side==="branch"?req.mesh.branchWallMm:req.mesh.headerWallMm)/(2000*R);
 const E=req.youngsModulusPa/1e6,nu=req.poissonsRatio,G=E/(2*(1+nu));
 // The transverse line at depth z has metric (R+z)/R. Only gradients
 // in T change denominator. Use the antisymmetric part of the bending
 // gradient to separate the T derivative in the shear strain.
 function face(m:V,h:V,twist:number,sign:number):V{
   const v=plus(m,times(h,sign)),loss=sign*zeta/(1+sign*zeta);
   const dt=-loss*(v[1]-nu*v[0])/(1-nu*nu);
   return [v[0]+nu*dt,v[1]+dt,v[2]-loss*(v[2]/2+sign*G*twist)];
 }
 const rows=corners.map(({axes:[x,y,z],area,membrane,bending,twist,approach})=>{
  const axis=cross3(z,normal),cos=dot3(z,normal);
  if(!(area>0&&cos>0))throw Error("Review facet area and outward orientation.");
  function rotate(a:V){
   const b=cross3(axis,a);
   return plus(plus(a,b),times(cross3(axis,b),1/(1+cos)));
  }
  const u=rotate(x),v=rotate(y);
  const a=dot3(axial,u),b=dot3(axial,v),c=dot3(transverse,u),d=dot3(transverse,v);
  function project([xx,yy,xy]:V):V{
   return [a*a*xx+b*b*yy+2*a*b*xy,c*c*xx+d*d*yy+2*c*d*xy,a*c*xx+b*d*yy+(a*d+b*c)*xy];
  }
  const m=project(membrane),h=project(bending);
  const outer=face(m,h,twist,1),inner=face(m,h,twist,-1);
  const curved={outer,inner,membrane:times(plus(outer,inner),.5),bending:times(plus(outer,times(inner,-1)),.5)};
  return {area,curved,approach,membrane:m,bending:h,outer:plus(m,h),inner:plus(m,times(h,-1))};
 });
 const total=rows.reduce((s,q)=>s+q.area,0);
 function field(key:"outer"|"inner"|"membrane"|"bending"){
  const mean=rows.reduce<V>((s,q)=>plus(s,times(q[key],q.area/total)),[0,0,0]);
  const equal=rows.reduce<V>((s,q)=>plus(s,times(q[key],1/rows.length)),[0,0,0]);
  const extrema=(f:typeof Math.min)=>[0,1,2].map(k=>f(...rows.map(q=>q[key][k]))) as V;
  const curved=rows.reduce<V>((s,q)=>plus(s,times(q.curved[key],1/rows.length)),[0,0,0]);
  return {mean,equal,curved,corner:rows.find(r=>r.approach)![key],min:extrema(Math.min),max:extrema(Math.max)};
 }
 return {axial,transverse,normal,outer:field("outer"),inner:field("inner"),membrane:field("membrane"),bending:field("bending")};
}
