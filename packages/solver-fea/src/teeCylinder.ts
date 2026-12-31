import {cross3,dot3,plus,times,unit3,type Vec3 as V,type TeeSignedStation} from "@g3d/core-contracts";

export type Corner={axes:V[];area:number;membrane:V;bending:V};
export function cylinderGauge(side:TeeSignedStation["side"],p:V,corners:Corner[]){
 const axial:V=side==="branch"?[0,1,0]:[1,0,0];
 const normal=unit3(side==="branch"?[p[0],0,p[2]]:[0,p[1],p[2]]);
 const transverse=cross3(normal,axial);
 if(corners.length!==4)throw Error("Expected four shell corners at a cylinder station.");
 // Transport each tangent frame by the shortest rotation taking its facet normal to the cylinder normal.
 const rows=corners.map(({axes:[x,y,z],area,membrane,bending})=>{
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
  return {area,membrane:m,bending:h,outer:plus(m,h),inner:plus(m,times(h,-1))};
 });
 const total=rows.reduce((s,q)=>s+q.area,0);
 function field(key:"outer"|"inner"|"membrane"|"bending"){
  const mean=rows.reduce<V>((s,q)=>plus(s,times(q[key],q.area/total)),[0,0,0]);
  const equal=rows.reduce<V>((s,q)=>plus(s,times(q[key],1/rows.length)),[0,0,0]);
  const extrema=(f:typeof Math.min)=>[0,1,2].map(k=>f(...rows.map(q=>q[key][k]))) as V;
  return {mean,equal,min:extrema(Math.min),max:extrema(Math.max)};
 }
 return {axial,transverse,normal,outer:field("outer"),inner:field("inner"),membrane:field("membrane"),bending:field("bending")};
}
