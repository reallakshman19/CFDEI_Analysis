import {boreTransfer} from "./teeBore";
import {localWeld} from "./localWeld";
import {splitBranch} from "./branchBands";
import {signedStations} from "./teeSigned";
import {cross3,minus,plus,type Vec3} from "@g3d/core-contracts";
import type {TeeSubmodelStaticRequest as Request,TeeSubmodelStaticResult as Result} from "@g3d/core-contracts";
import type {Mesh,Static} from "./teeMeshTypes";

function coordinates(length:number,t:number,n:number,graded:boolean){
 if(!(length>t&&t>0&&n>=3))throw Error("Insufficient length beyond the second weld station.");
 const points=[.4*t,t];
 if(!graded)return points;
 // Match the available space with a positive geometric progression starting after 1t.
 const end=(ratio:number)=>{
   let x=t,step=.6*t;
   for(let i=2;i<n;i++)x+=step*=ratio;
   return x;
 };
 let low=0,high=1;
 while(end(high)<length)high*=2;
 for(let i=0;i<64;i++){
   const mid=(low+high)/2;
   if(end(mid)<length)low=mid;else high=mid;
 }
 let x=t,step=.6*t;
 for(let i=2;i<n-1;i++)points.push(x+=step*=(low+high)/2);
 return points;
}

/** Redistribute the native mesh before assembly. Keep the seam, patch boundary, supports,
 * cap and connectivity. Measure on the developed cylinder independently along each ray. */
export function positionStations(mesh:Mesh,req:Request){
 const m=req.mesh,n=mesh.weld_toe_ring.length,xyz=mesh.node_coords,q=mesh.quad_conn;
 if((m.padThicknessMm??0)!==0||mesh.elem_region.includes(1))throw Error("Use an unpadded tee for weld positioning.");
 const R=mesh.header_mean_radius_m,first=mesh.elem_region.indexOf(2);
 const graded=req.stationLayout==="graded",nr=m.nRings!,nb=m.nBranch!;
 if(![nr,nb].every(x=>Number.isInteger(x)&&x>=4&&x<=16)||n!==m.nCirc||first<0)
   throw Error("Review requested and generated ring counts.");
 const phi=(k:number)=>Math.atan2(xyz[k+2],xyz[k+1]);
 for(let i=0;i<n;i++){
   const a=3*mesh.weld_toe_ring[i],end=3*q[4*((nr-1)*n+i)+3];
   const dx=xyz[end]-xyz[a],angle=phi(a),da=phi(end)-angle;
   const L=Math.hypot(dx,R*da);
   // On the unrolled header the toe is (r cos θ, R asin(r sin θ/R)).
   // Its unit normal is proportional to (cos θ / cos φ, sin θ).
   const nx=xyz[a]/Math.cos(angle),ny=xyz[a+2],norm=Math.hypot(nx,ny);
   const heights=coordinates(L,m.headerWallMm/1000,nr,graded);
   const top=3*mesh.branch_top_ring[i],length=xyz[top+1]-xyz[a+1];
   const offsets=coordinates(length,m.branchWallMm/1000,nb,graded);
   for(const [branch,steps] of [[false,heights],[true,offsets]] as const){
     let prev=a;
     for(const [j,s] of steps.entries()){
       const k=(branch?first:0)+j*n+i,b=3*q[4*k+(branch?1:3)],next=3*q[4*(k+n)+(branch?1:3)];
       if(3*q[4*k]!==prev||mesh.elem_region[k]!== (branch?2:0))
         throw Error("Seam connectivity mismatch.");
       if(branch){
         if(!graded&&xyz[a+1]+s>=xyz[next+1])throw Error("Overlapping branch rings. Choose graded spacing.");
         xyz[b+1]=xyz[a+1]+s;
       }else{
         if(!graded&&s>=Math.hypot(xyz[next]-xyz[a],R*(phi(next)-angle)))throw Error("Overlapping header rings. Choose graded spacing.");
         const f=s/L,t=m.headerWallMm/1000;
         // Blend after 1t, reaching the unchanged rectangular boundary at f = 1.
         const blend=graded?Math.max(0,(s-t)/(L-t))**2:1;
         const phiB=angle+blend*f*da+(1-blend)*s*ny/(norm*R);
         xyz[b]=xyz[a]+blend*f*dx+(1-blend)*s*nx/norm;
         xyz[b+1]=R*Math.cos(phiB);xyz[b+2]=R*Math.sin(phiB);
       }
       prev=b;
     }
   }
 }
 if(!xyz.every(Number.isFinite))throw Error("Nonfinite shell coordinates.");
}

// Same cap and nozzle conventions as the native submodel. The general shell entry
// point takes the assembled mesh, without regenerating uniform parametric rings.
export function stationSolve(mesh:Mesh,req:Request,solve:(input:object)=>Static):Result{
 positionStations(mesh,req);
 const branchBands=req.branchAspectLimit===undefined?undefined:splitBranch(mesh,req.branchAspectLimit);
 const weldPatch=localWeld(mesh,req);
 const n=mesh.branch_top_ring.length,p=req.internalPressurePa,r=mesh.branch_mean_radius_m;
 const rb=req.borePressure?r-req.mesh.branchWallMm/2000:r;
 const [mx,my,mz]=req.branchMomentNm.map(v=>req.rightHand?-v:v),arm=n*r/2;
 const nodal_loads=mesh.branch_top_ring.map((node_index,i)=>{
   const a=2*Math.PI*i/n,s=Math.sin(a),c=Math.cos(a);
   return {node_index,load_6dof:[-my*s/(n*r),p*Math.PI*rb*rb/n+(mx*s-mz*c)/arm,my*c/(n*r),0,0,0]};
 });
 const originM:Vec3=[0,mesh.node_coords[3*mesh.branch_top_ring[0]+1],0];
 const forcesN=nodal_loads.map(v=>v.load_6dof.slice(0,3) as Vec3);
 const forceN=forcesN.reduce(plus,[0,0,0] as Vec3);
 const momentNm=nodal_loads.reduce((a,v,i)=>{
   const j=3*v.node_index,x=mesh.node_coords;
   return plus(a,cross3(minus([x[j],x[j+1],x[j+2]],originM),forcesN[i]));
 },[0,0,0] as Vec3);
 const appliedCap={forceN,momentNm,originM,forcesN,nodes:Array.from(mesh.branch_top_ring)};
 const transfer=req.borePressure?boreTransfer(mesh,mesh.header_mean_radius_m-req.mesh.headerWallMm/2000,rb,p,nodal_loads,originM):undefined;
 const s=solve({node_coords:mesh.node_coords,quad_conn:mesh.quad_conn,elem_thickness_m:mesh.elem_thickness_m,
   thickness_m:req.mesh.headerWallMm/1000,youngs_modulus_pa:req.youngsModulusPa,poissons_ratio:req.poissonsRatio,
   density_kg_m3:req.densityKgM3,supports:mesh.supports,uniform_pressure_pa:transfer?0:p,nodal_loads:transfer?.loads??nodal_loads});
 const value=(index:number)=>s.nodal_von_mises_f32[index]/1e6;
 const hot=(a:number,b:number)=>Math.max(a,1.67*a-.67*b);
 const polarHotspots=Array.from(mesh.weld_toe_ring,(_,i)=>{
   const a=value(mesh.header_04t_ring[i]),b=value(mesh.header_10t_ring[i]),c=value(mesh.branch_04t_ring[i]),d=value(mesh.branch_10t_ring[i]);
   if(![a,b,c,d].every(Number.isFinite))throw Error("Invalid weld stress.");
   return {angleDeg:360*i/mesh.weld_toe_ring.length,header04tMpa:a,header10tMpa:b,headerHotspotMpa:hot(a,b),
     branch04tMpa:c,branch10tMpa:d,branchHotspotMpa:hot(c,d)};
 });
 const h=Math.max(...polarHotspots.map(t=>t.headerHotspotMpa)),b=Math.max(...polarHotspots.map(t=>t.branchHotspotMpa));
 const peak=(i:number)=>Math.max(polarHotspots[i].headerHotspotMpa,polarHotspots[i].branchHotspotMpa);
 const hoop=p*mesh.header_mean_radius_m/(req.mesh.headerWallMm*1000);
 let signed:Result["signed"],recoveryIssue:string|undefined;
 if(req.rightHand){
   try{signed=signedStations(mesh,req,s);}catch(err){recoveryIssue=String(err);}
 }
 const shellMotion=s.rot&&signed&&req.borePressure&&req.stationLayout==="graded"?
   {p:Float64Array.from(mesh.node_coords),u:Float64Array.from(s.nodal_disp_f32),rotation:s.rot}:undefined;
 return {shellMotion,boreTransfer:transfer?.audit,weldPatch,branchBands,appliedCap,signed,recoveryIssue,nodeCount:mesh.node_coords.length/3,quadCount:mesh.quad_conn.length/4,dofCount:s.dof_count,
   barlowHoopMpa:hoop,maxDispMm:s.max_disp_m*1000,maxVonMisesMpa:s.max_von_mises_pa/1e6,
   maxHeaderHotspotMpa:h,maxBranchHotspotMpa:b,governingScf:hoop>1e-4?Math.max(h,b)/hoop:1,
   saddleHotspotMpa:Math.max(peak(0),peak(polarHotspots.length/2)),crotchHotspotMpa:Math.max(peak(polarHotspots.length/4),peak(3*polarHotspots.length/4)),
   polarHotspots,nodeCoordsF32:Float32Array.from(mesh.node_coords),quadConnU32:Uint32Array.from(mesh.quad_conn),
   nodalDispF32:Float32Array.from(s.nodal_disp_f32),nodalVonMisesF32:Float32Array.from(s.nodal_von_mises_f32),
   elemRegion:Uint8Array.from(mesh.elem_region),weldToeRing:Uint32Array.from(mesh.weld_toe_ring)};
}
