import {expect,it} from "vitest";
import {buildConformalTeePreviewMeshTs} from "@g3d/solver-fea";
import type {TeeSubmodelMeshSpec} from "@g3d/core-contracts";
const spec=(ratio:number,nCirc:number):TeeSubmodelMeshSpec=>({headerOdMm:508,headerWallMm:9.53,headerLengthM:1.8,branchOdMm:(508-9.53)*ratio+8.18,branchWallMm:8.18,branchLengthM:.6,nCirc,nRings:6,nBack:8,nEnd:4,nBranch:6});
const cross=(a:number[],b:number[])=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a:number[],b:number[])=>a.reduce((s,v,i)=>s+v*b[i],0);
it("extended tee geometry only: shared exact seam, 3 boundary loops, oriented quads and positive Gauss areas",()=>{
 for(const ratio of [.5,.88,.99,1])for(const nc of [24,48,64]){
  const m=buildConformalTeePreviewMeshTs(spec(ratio,nc),true);
  const edges=new Map<string,{count:number,sign:number,a:number,b:number}>();
  let min=Infinity;
  for(let k=0;k<m.quadConnU32.length;k+=4){
   const q=Array.from(m.quadConnU32.slice(k,k+4));expect(new Set(q).size).toBe(4);
   for(let i=0;i<4;i++){const a=q[i],b=q[(i+1)%4],key=[Math.min(a,b),Math.max(a,b)].join(":");const e=edges.get(key)??{a,b,count:0,sign:0};e.count++;e.sign+=a<b?1:-1;edges.set(key,e);}
   const normals:number[][]=[];
   for(const x of [-1/Math.sqrt(3),1/Math.sqrt(3)])for(const y of [-1/Math.sqrt(3),1/Math.sqrt(3)]){
    const du=[-(1-y),1-y,1+y,-(1+y)],dv=[-(1-x),-(1+x),1+x,1-x];
    const u=[0,0,0],v=[0,0,0];for(let i=0;i<4;i++)for(let j=0;j<3;j++){const p=m.nodeCoordsF32[q[i]*3+j];u[j]+=p*du[i]/4;v[j]+=p*dv[i]/4;}
    const n=cross(u,v),area=Math.hypot(...n);expect(area).toBeGreaterThan(1e-12);min=Math.min(min,area);normals.push(n);
   }
   for(const a of normals)for(const b of normals)expect(dot(a,b)).toBeGreaterThan(0);
  }
  const boundary=new Map<number,number[]>();
  for(const e of edges.values()){expect(e.count===1||e.count===2&&e.sign===0).toBe(true);if(e.count===1){boundary.set(e.a,[...(boundary.get(e.a)??[]),e.b]);boundary.set(e.b,[...(boundary.get(e.b)??[]),e.a]);}}
  expect([...boundary.values()].every(v=>v.length===2)).toBe(true);const seen=new Set<number>();let loops=0;
  for(const first of boundary.keys())if(!seen.has(first)){loops++;const st=[first];seen.add(first);while(st.length){for(const v of boundary.get(st.pop()!)??[])if(!seen.has(v)){seen.add(v);st.push(v);}}}
  expect(loops).toBe(3);expect(m.weldToeRing.length).toBe(nc);
  const rH=(508-9.53)/2000,rB=rH*ratio;
  for(const i of m.weldToeRing){const [x,y,z]=Array.from(m.nodeCoordsF32.slice(i*3,i*3+3));expect(Math.hypot(x,z)).toBeCloseTo(rB,6);expect(Math.hypot(y,z)).toBeCloseTo(rH,6);}
  console.info("CA-B07 preview geometry",JSON.stringify({ratio,nc,nodes:m.nodeCount,quads:m.quadCount,boundaryLoops:loops,minGaussArea:min}));
  if(ratio===.5){const legacy=buildConformalTeePreviewMeshTs(spec(ratio,nc));expect(m.nodeCoordsF32).toEqual(legacy.nodeCoordsF32);expect(m.quadConnU32).toEqual(legacy.quadConnU32);}
 }
 expect(()=>buildConformalTeePreviewMeshTs(spec(1,24))).toThrow(/0.88/);
 expect(()=>buildConformalTeePreviewMeshTs(spec(1.01,24),true)).toThrow(/exceeds/);
});
