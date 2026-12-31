import {expect,it} from "vitest";
import {buildConformalInternalFlowSurface,buildInternalPipeGeometry,type InternalFlowSurfaceSpec} from "@g3d/exporter-cfd";
const cross=(a:number[],b:number[])=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a:number[],b:number[])=>a.reduce((s,v,i)=>s+v*b[i],0);
const sub=(a:number[],b:number[])=>a.map((v,i)=>v-b[i]);
const r=.2027/2,rb=.13/2,up=.2027*4,down=.2027*8,bend=.2027*1.5,top=r+4*.13;
const base={diameterM:r*2,secondaryDiameterM:rb*2,upstreamM:up,downstreamM:down,bendRadiusM:bend,branchTopM:top,nCirc:64};
function reference(s:InternalFlowSurfaceSpec){
 const R=s.diameterM/2,B=(s.secondaryDiameterM??0)/2,L=s.upstreamM+s.downstreamM,A=Math.PI*R*R;
 if(s.kind==="straight")return A*L;
 if(s.kind==="elbow")return A*(L+Math.PI*s.bendRadiusM!/2);
 if(s.kind==="orifice"){const t=.04*s.diameterM;return A*(L-t)+Math.PI*B*B*t;}
 if(s.kind==="restriction"){const t=.35*s.diameterM,l=.45*s.diameterM;return A*(L-2*t-2*l)+Math.PI*B*B*2*t+2*(Math.PI*l/3)*(R*R+R*B+B*B);}
 // Independent numerical integration of exact circular overlap cross-section for branch fluid volume.
 let add=0;const n=10000,dz=2*B/n;
 for(let i=0;i<n;i++){const z=-B+(i+.5)*dz;add+=2*Math.sqrt(B*B-z*z)*(s.branchTopM!-Math.sqrt(R*R-z*z))*dz;}
 return A*L+add;
}
function audit(stl:string,point:number[]){
 const verts=[...stl.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].map(m=>m.slice(1).map(Number));
 const edges=new Map<string,{count:number,sign:number}>();
 let vol=0,angle=0;
 for(let i=0;i<verts.length;i+=3){const [a,b,c]=verts.slice(i,i+3);const n=cross(sub(b,a),sub(c,a));expect(Math.hypot(...n)).toBeGreaterThan(1e-15);vol+=dot(a,cross(b,c))/6;
  const [u,v,w]=[a,b,c].map(x=>sub(x,point));angle+=2*Math.atan2(dot(u,cross(v,w)),Math.hypot(...u)*Math.hypot(...v)*Math.hypot(...w)+dot(u,v)*Math.hypot(...w)+dot(v,w)*Math.hypot(...u)+dot(w,u)*Math.hypot(...v));
  for(const [p,q] of [[a,b],[b,c],[c,a]]){const x=p.map(v=>Math.round(v*1e10)).join(","),y=q.map(v=>Math.round(v*1e10)).join(","),key=[x,y].sort().join(":");const e=edges.get(key)??{count:0,sign:0};e.count++;e.sign+=x<y?1:-1;edges.set(key,e);}
 }
 expect([...edges.values()].every(e=>e.count===2&&e.sign===0)).toBe(true);
 expect(vol).toBeGreaterThan(0);expect(Math.abs(angle)).toBeCloseTo(4*Math.PI,5);
 return{vol,triangles:verts.length/3,edges:edges.size};
}
it("CA-B11 actual emitted multi-patch surface is closed, outward, interior witness and volume matched",()=>{
 const variants:InternalFlowSurfaceSpec[]=(["straight","orifice","restriction","elbow","tee","deadleg"] as const).map(kind=>({...base,kind}));
 variants.push({...base,kind:"tee",secondaryDiameterM:base.diameterM,branchTopM:top+r});
 for(const spec of variants){
  const s=buildConformalInternalFlowSurface(spec);const result=audit(s.stlText,s.locationInMesh);
  const ref=reference(spec);const err=100*Math.abs(result.vol-ref)/ref;
  expect(err).toBeLessThan(5);
  expect(s.patchNames).toContain("inlet");expect(s.patchNames).toContain("outlet");expect(s.patchNames).toContain("pipeWall");
  expect(s.patchNames.includes("branch_outlet")).toBe(spec.kind==="tee");
  console.info("CA-B11 geometry-only",JSON.stringify({kind:spec.kind,secondary:spec.secondaryDiameterM,...result,refVolumeM3:ref,volumeErrorPct:err,patches:s.patchNames}));
 }
 expect(()=>buildConformalInternalFlowSurface({...base,kind:"tee",secondaryDiameterM:.3})).toThrow(/secondary/);
 expect(()=>buildConformalInternalFlowSurface({...base,kind:"orifice",secondaryDiameterM:base.diameterM})).toThrow(/secondary/);
 expect(()=>buildConformalInternalFlowSurface({...base,kind:"elbow",bendRadiusM:.02})).toThrow(/radius/);
});

it("existing internal elbow/deadleg exporter uses corrected closed fluid boundary",()=>{
 for(const domainMode of ["internal_pipe_bend","internal_deadleg_tee"] as const){
  const s=buildInternalPipeGeometry({caseName:"CA-B11",domainMode,pipeIdMm:202.7,branchIdMm:130,deadLegLengthM:.52,bendRadiusRatio:1.5,solver:"simpleFoam",turbulence:"laminar",inletVelocityMs:[.05,0,0],kinematicViscosityM2s:1e-5,fluidDensityKgM3:1000});
  const result=audit(s.stlText,s.locationInMesh);expect(result.triangles).toBe(s.triangleCount);
  expect(s.stlText).toContain("solid pipeWall");
 }
});
