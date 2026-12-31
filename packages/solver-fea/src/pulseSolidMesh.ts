import type {SolidTransientInput,Vec3} from "@g3d/core-contracts";
/** Conforming structured solid coupon, split each brick along identical Freudenthal diagonal.
 * Coordinates share a midside-node map. Tri6 order follows physical exterior faces. */
export function pulseSolidMesh(forces:Vec3[],dtS:number):SolidTransientInput{
 const nx=6,ny=1,nz=2,p:Vec3[]=[],tet:number[][]=[];
 for(let i=0;i<=nx;i++)for(let j=0;j<=ny;j++)for(let k=0;k<=nz;k++)p.push([i*.05,-.01+j*.01,-.05+k*.05]);
 const v=(i:number,j:number,k:number)=>(i*(ny+1)+j)*(nz+1)+k;
 const permutations=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
 for(let i=0;i<nx;i++)for(let j=0;j<ny;j++)for(let k=0;k<nz;k++)for(const order of permutations){
  const q=[i,j,k],t=[v(i,j,k)];
  for(const axis of order){q[axis]++;t.push(v(q[0],q[1],q[2]));}
  const inversions=order.reduce((s,x,a)=>s+order.slice(a+1).filter(y=>y<x).length,0);
  if(inversions%2)[t[1],t[2]]=[t[2],t[1]];
  tet.push(t);
 }
 const midCache=new Map<string,number>();
 function mid(a:number,b:number){const key=[a,b].sort((x,y)=>x-y).join(":");const old=midCache.get(key);if(old!==undefined)return old;
  const index=p.length;p.push(p[a].map((x,j)=>(x+p[b][j])/2) as Vec3);midCache.set(key,index);return index;}
 const conn=tet.map(([a,b,c,d])=>[a,b,c,d,mid(a,b),mid(b,c),mid(c,a),mid(a,d),mid(c,d),mid(b,d)]);
 const faces=new Map<string,{count:number;order:number[]}>();
 for(const t of conn)for(const lf of [[0,2,1,6,5,4],[0,1,3,4,9,7],[1,2,3,5,8,9],[2,0,3,6,7,8]]){
  const order=lf.map(i=>t[i]),key=order.slice(0,3).sort((a,b)=>a-b).join(":");const old=faces.get(key);
  if(old)old.count++;else faces.set(key,{count:1,order});
 }
 const loaded=[...faces.values()].filter(f=>f.count===1&&f.order.every(i=>Math.abs(p[i][1])<1e-12&&p[i][0]>=.2-1e-12));
 const fixed=p.flatMap((q,i)=>q[0]<=.05+1e-12?[i]:[]);
 const gauge=p.findIndex(q=>Math.abs(q[0]-.25)<1e-12&&Math.abs(q[1])<1e-12&&Math.abs(q[2])<1e-12);
 return {sourceId:"synthetic-pressure-pulse-solid",evidenceRef:"Analytic uniform square pressure patch; structured positive Tet10/unique exterior Tri6; clamp x≤.05 m; physical gauge at x=.25 m",reviewConfirmed:true,
 config:{node_coords:p.flat(),tet10_conn:conn.flat(),surface_tri6:loaded.flatMap(f=>f.order),fixed_nodes:fixed,gauge_nodes:[gauge],material:{youngs_modulus_pa:200e9,poissons_ratio:.3,density_kg_m3:7850,yield_strength_pa:250e6},dt_s:dtS,total_force_history_n:forces,rayleigh_alpha_per_s:0,rayleigh_beta_s:0}};
}
