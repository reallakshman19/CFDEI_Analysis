import type {Mesh} from "./teeMeshTypes";
import type {TeeSubmodelStaticRequest as Request,Vec3} from "@g3d/core-contracts";

/** Refine only the weld patch, with a conforming six-quad transition over
 * each pair of outer edges. Neither cut, end loads nor supports are remapped. */
export function localWeld(mesh:Mesh,req:Request){
 const depth=req.weldSubdivisions;
 if(depth===undefined)return;
 const n=mesh.weld_toe_ring.length,R=mesh.header_mean_radius_m,r=mesh.branch_mean_radius_m;
 const limit=Math.min(req.mesh.nRings!,req.mesh.nBranch!)-2;
 if(req.stationLayout!=="graded"||![1,2,3].includes(depth)||limit<4||n%8)
   throw Error("Use graded spacing, at least six bands and a weld subdivision of 1, 2 or 3.");
 const transition=Math.min(6,limit),x=mesh.node_coords,q=mesh.quad_conn;
 const first=mesh.elem_region.indexOf(2),conn:number[]=[],regions:number[]=[],walls:number[]=[];
 function point(p:Vec3){const id=x.length/3;x.push(...p);return id;}
 const toe=mesh.weld_toe_ring.flatMap((id,i)=>{
   const a=(2*i+1)*Math.PI/n,z=r*Math.sin(a);
   return [id,point([r*Math.cos(a),Math.sqrt(R*R-z*z),z])];
 });
 for(const branch of [false,true]){
   const start=branch?first:0,end=branch?mesh.elem_region.length:first;
   const thickness=mesh.elem_thickness_m[start],region=branch?2:0;
   function quad(a:number,b:number,c:number,d:number){
     if(branch)conn.push(a,d,c,b);else conn.push(a,b,c,d);
     regions.push(region);walls.push(thickness);
   }
   function mix(a:number,b:number|Vec3,f:number):Vec3{
     const at=(j:number)=>x[3*a+j]+f*((typeof b==="number"?x[3*b+j]:b[j])-x[3*a+j]);
     const i=branch?0:1,u=at(i),v=at(2),k=(branch?r:R)/Math.hypot(u,v);
     return branch?[u*k,at(1),v*k]:[at(0),u*k,v*k];
   }
   let prev=toe;
   for(let ring=1;ring<=transition+1;ring++){
     const row=Array.from({length:n},(_,i)=>{
       const k=start+(ring-1)*n+i;
       if(k>=end||mesh.elem_region[k]!==region||mesh.elem_thickness_m[k]!==thickness||
          q[4*k+2]!==q[4*(start+(ring-1)*n+(i+1)%n)+(branch?1:3)])
         throw Error("Check weld band continuity.");
       return q[4*k+(branch?1:3)];
     });
     if(ring>transition){
       for(let i=0;i<n;i+=2){
         const [a,b,c,d,e]=Array.from({length:5},(_,j)=>prev[(2*i+j)%(2*n)]);
         const l=row[i],m=row[i+1],h=row[(i+2)%n];
         function shoulder(id:number,a:number,b:number){
           return point(mix(id,mix(a,b,.5),.43));
         }
         const u=shoulder(b,l,m),v=point(mix(c,m,.55)),w=shoulder(d,m,h);
         quad(a,b,u,l);quad(b,c,v,u);quad(c,d,w,v);quad(d,e,h,w);
         quad(l,u,v,m);quad(v,w,h,m);
       }
       break;
     }
     // The odd nodes at each measurement are on the analytic intersection
     // normal, not the midpoint of a chord between neighbouring gauges.
     const next=row.flatMap((id,i)=>{
       const j=2*i+1,k=3*toe[j],phi=Math.atan2(x[k+2],x[k+1]);
       const a=j*Math.PI/n,u=Math.cos(a),v=Math.sin(a)*Math.cos(phi);
       const s=(ring===1?.4:1)*thickness;
       const b=phi+s*v/(R*Math.hypot(u,v));
       const p:Vec3=branch?[x[k],x[k+1]+s,x[k+2]]:[x[k]+s*u/Math.hypot(u,v),R*Math.cos(b),R*Math.sin(b)];
       if(ring>2){
         const mid=mix(id,row[(i+1)%n],.5);
         if(branch)mid[1]=x[k+1]+((x[3*id+1]-x[3*toe[2*i]+1])+
            (x[3*row[(i+1)%n]+1]-x[3*toe[(2*i+2)%(2*n)]+1]))/2;
         return [id,point(mid)];
       }
       return [id,point(p)];
     });
     const count=ring<=3?depth:1;
     let low=prev;
     for(let k=1;k<=count;k++){
       const high=k===count?next:next.map((id,i)=>point(mix(prev[i],id,k/count)));
       low.forEach((a,i)=>{const j=(i+1)%low.length;quad(a,low[j],high[j],high[i]);});
       low=high;
     }
     if(ring===1)mesh[branch?"branch_04t_ring":"header_04t_ring"]=next;
     if(ring===2)mesh[branch?"branch_10t_ring":"header_10t_ring"]=next;
     prev=next;
   }
   for(let i=start+(transition+1)*n;i<end;i++){
     conn.push(...q.slice(4*i,4*i+4));regions.push(mesh.elem_region[i]);walls.push(mesh.elem_thickness_m[i]);
   }
 }
 mesh.weld_toe_ring=toe;mesh.quad_conn=conn;mesh.elem_region=regions;mesh.elem_thickness_m=walls;
 return {divisions:toe.length,depth,capDivisions:n,transition};
}
