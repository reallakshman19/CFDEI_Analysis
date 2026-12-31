import type {Tee} from "./toeDistance";
import type {Vec3} from "@g3d/core-contracts";
export type FaceLocation="surface"|"buried";
type Side="branch"|"header";
type Location={outerPoint?:Vec3;innerPoint?:Vec3;outerState?:FaceLocation;innerState?:FaceLocation;
 outerGapM?:number;innerGapM?:number};

// Check actual material coordinates on the two joined cylinders. The
// branch bore reaches the header ID. Inside the overlap the outer wall
// can be embedded in material even when the midsurface gauge is correct.
export function solidLocation(mesh:Tee["deck"]["mesh"],a:Location&{point:Vec3;side:Side},face:"inner"|"outer"){
 const branch=a.side==="branch",p=a.point;
 const t=(branch?mesh.branchWallMm:mesh.headerWallMm)/1000;
 const normal=branch?[p[0],0,p[2]]:[0,p[1],p[2]];
 const radius=Math.hypot(...normal);
 const x=a[face==="outer"?"outerPoint":"innerPoint"],gap=a[face==="outer"?"outerGapM":"innerGapM"];
 const expected=p.map((v,j)=>v+(face==="outer"?1:-1)*normal[j]*t/(2*radius));
 if(!Array.isArray(x)||x.length!==3||!x.every(Number.isFinite)||!(typeof gap==="number"&&gap>=0&&gap<=.01*t)||
    Math.hypot(...expected.map((v,j)=>v-x[j]))>1e-7)throw Error("Check solid face coordinates and mapping distance.");
 const r=branch?Math.hypot(x[1],x[2]):Math.hypot(x[0],x[2]);
 const outer=(branch?mesh.headerOdMm:mesh.branchOdMm)/2000;
 const inner=outer-(branch?mesh.headerWallMm:mesh.branchWallMm)/1000;
 if(r<inner-1e-8)throw Error("Gauge falls outside solid material.");
 const state=face==="outer"&&r<outer-1e-8?"buried":"surface";
 if(a[face==="outer"?"outerState":"innerState"]!==state)throw Error("Check buried and exposed gauge labels.");
 return state;
}
export type {Location as SolidLocation};
