import {cross3,minus,plus,type Vec3} from "@g3d/core-contracts";
import type {Static} from "./teeMeshTypes";
import type {Load} from "./teeBore";

type Module={memory:WebAssembly.Memory;prepare:(n:number,q:number)=>number;
 relative:(n:number,q:number,e:number,nu:number,rho:number)=>number};
type Data={node_coords:number[];quad_conn:number[];elem_thickness_m:number[];youngs_modulus_pa:number;
 poissons_ratio:number;density_kg_m3:number;supports:{node_index:number;fixed_dofs:boolean[]}[];
 uniform_pressure_pa:number;nodal_loads:Load[]};
const zero=():Vec3=>[0,0,0];
let runtime:Module|undefined;
export async function relativeStatic(){
 if(!runtime){
   const res=await fetch(new URL("./tee_relative.wasm",import.meta.url));
   if(!res.ok)throw Error("Relative rotation module unavailable.");
   const {instance}=await WebAssembly.instantiate(await res.arrayBuffer(),{});
   runtime=instance.exports as unknown as Module;
 }
 return relativeAdapter(runtime);
}

export function relativeAdapter(mod:Module){
 return (input:object):Static=>{
  const d=input as Data,x=d.node_coords,conn=d.quad_conn,n=x.length/3,q=conn.length/4;
  if(!Number.isInteger(n)||!Number.isInteger(q)||d.uniform_pressure_pa!==0||d.elem_thickness_m.length!==q)
    throw Error("Relative rotation requires mapped bore loads and a complete mesh.");
  const ptr=mod.prepare(n,q);
  const v=new Float64Array(mod.memory.buffer,ptr,15*n+5*q);
  v.fill(0);v.set(x);
  for(const s of d.supports)v.set(s.fixed_dofs.map(Number),3*n+6*s.node_index);
  for(const f of d.nodal_loads)f.load_6dof.forEach((a,j)=>v[9*n+6*f.node_index+j]+=a);
  for(let i=0;i<q;i++){
    v.set(conn.slice(4*i,4*i+4),15*n+5*i);
    v[15*n+5*i+4]=d.elem_thickness_m[i];
  }
  const p=mod.relative(n,q,d.youngs_modulus_pa,d.poissons_ratio,d.density_kg_m3);
  if(!p)throw Error("Relative rotation solve failed. Review the mesh and restraints.");
  const r=new Float64Array(mod.memory.buffer,p,13*n+24*q);
  const tr=(i:number):Vec3=>[r[i],r[i+1],r[i+2]];
  const disp:number[]=[],rot=new Float64Array(3*n);
  const fixed=new Map(d.supports.map(s=>[s.node_index,s.fixed_dofs]));
  const origin:Vec3=[0,x.reduce((h,z,i)=>i%3===1?Math.max(h,z):h,-Infinity),0];
  const ends=[-1,1].map(side=>({side,nodes:0,forceN:zero(),momentNm:zero()}));
  let max=0,vm=0,res=0,load=0;
  for(const f of d.nodal_loads)for(const a of f.load_6dof)load+=a*a;
  for(let i=0;i<n;i++){
    const u=tr(6*i),a=6*n+6*i,mask=fixed.get(i);
    disp.push(...u);rot.set(tr(6*i+3),3*i);
    max=Math.max(max,Math.hypot(...u));vm=Math.max(vm,r[12*n+i]);
    for(let j=0;j<6;j++)if(!mask?.[j])res+=r[a+j]**2;
    if(!mask)continue;
    const support=ends[x[3*i]<0?0:1],arm=minus(x.slice(i*3,i*3+3) as Vec3,origin);
    const part=(j:number)=>tr(a+j).map((z,k)=>mask[j+k]?z:0) as Vec3;
    support.nodes++;
    support.forceN=plus(support.forceN,part(0));
    support.momentNm=plus(support.momentNm,plus(part(3),cross3(arm,part(0))));
  }
  return {nodal_disp_f32:disp,nodal_von_mises_f32:Array.from(r.subarray(12*n,13*n)),max_disp_m:max,
   max_von_mises_pa:vm,dof_count:6*n,rot,work:r.slice(13*n),relative:Math.sqrt(res/(load||1)),ends};
 };
}
