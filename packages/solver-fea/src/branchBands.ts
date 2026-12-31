import type {Mesh} from "./teeMeshTypes";

/** Retain existing graded coordinates. Subdivide complete bands, so no hanging
 * nodes appear at an azimuth where an axial edge is longer than its neighbour. */
export function splitBranch(mesh:Mesh,limit:number){
 const n=mesh.weld_toe_ring.length,start=mesh.elem_region.indexOf(2);
 const pitch=2*mesh.branch_mean_radius_m*Math.sin(Math.PI/n);
 if(!(Number.isFinite(limit)&&limit>0&&pitch>0&&start>=0))throw Error("Specify a positive branch axial / chord limit.");
 const x=Array.from(mesh.node_coords),q=mesh.quad_conn;
 const conn=Array.from(q.slice(0,4*start)),region=Array.from(mesh.elem_region.slice(0,start));
 const thickness=Array.from(mesh.elem_thickness_m.slice(0,start));
 let longest=0,original=0;
 for(let k=start;k<mesh.elem_region.length;k+=n){
   const low:number[]=[],high:number[]=[];
   let length=0;
   for(let j=0;j<n;j++){
     const i=k+j,next=k+(j+1)%n;
     const a=q[4*i],b=q[4*i+1],dy=x[3*b+1]-x[3*a+1];
     if(mesh.elem_region[i]!==2||q[4*i+2]!==q[4*next+1]||q[4*i+3]!==q[4*next]||!(dy>0))
       throw Error("Check branch connectivity and orientation.");
     low.push(a);high.push(b);length=Math.max(length,dy);
   }
   const count=Math.ceil(length/(pitch*limit));
   if(k<start+2*n&&count>1)throw Error("Limit is shorter than a weld gauge band. Increase axial / chord limit.");
   if(!Number.isSafeInteger(count)||count<1||x.length/3+n*(count-1)>0xffffffff/6)
     throw Error("Review branch mesh size.");
   original=Math.max(original,length);longest=Math.max(longest,length/count);
   let prev=low;
   for(let m=1;m<=count;m++){
     const row=m===count?high:low.map((a,j)=>{
       const p=x.length/3,b=high[j];
       x.push(x[3*a],x[3*a+1]+(x[3*b+1]-x[3*a+1])*m/count,x[3*a+2]);
       return p;
     });
     for(let j=0;j<n;j++){
       const b=(j+1)%n;
       conn.push(prev[j],row[j],row[b],prev[b]);region.push(2);thickness.push(mesh.elem_thickness_m[k+j]);
     }
     prev=row;
   }
 }
 mesh.node_coords=x;mesh.quad_conn=conn;mesh.elem_region=region;mesh.elem_thickness_m=thickness;
 return {bands:(region.length-start)/n,originalMaxMm:original*1000,maxMm:longest*1000,pitchMm:pitch*1000,maxRatio:longest/pitch};
}
