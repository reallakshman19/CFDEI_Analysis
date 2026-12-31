import {it,expect} from "vitest";
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import type {SurfaceTractionHistory,SurfaceTractionDynamicSettings,SurfaceTractionSource,Vec3} from "@g3d/core-contracts";
import {prepareSurfaceTractionDynamic} from "../../../packages/solver-fea/src/surfaceTractionDynamic";
function coupon(){
 const v=Array.from({length:27},(_,i)=>({id:"n"+i,positionM:[Math.floor(i/3)/8,(i%3)*.05,0] as Vec3}));
 const faces=Array.from({length:16},(_,i)=>{const n=Math.floor(i/2)*3+i%2;return {id:"f"+i,vertices:[n,n+3,n+4,n+1].map(j=>"n"+j) as [string,string,string,string],centroidM:[(Math.floor(i/2)+.5)/8,(i%2+.5)*.05,0] as Vec3,forceN:[0,0,0] as Vec3}});
 const base:SurfaceTractionSource={sourceId:"synthetic axial bar",sourceMeshId:"fixed-coupon",targetMeshId:"fixed-coupon",frameId:"XYZ SI",patchId:"complete coupon",evidenceRef:"analytic axial coupon",timeS:0,loadBasis:"TOTAL_TRACTION",pressureBasis:"synthetic full vectors",fullPatchReviewed:true,expectedFaceCount:16,maxOffsetM:0,momentOriginM:[0,0,0],sourceVertices:v,sourceFaces:faces,targetNodes:v.map(p=>({...p,sourceVertexId:p.id})),targetFaces:faces.map(f=>({sourceFaceId:f.id,nodes:f.vertices})),referenceForceN:[0,0,0],referenceMomentNm:[0,0,0]};
 const dt=.0001;
 const h:SurfaceTractionHistory={base,historyEvidenceRef:"synthetic axial strip, explicit signed force samples",frames:Array.from({length:33},(_,i)=>{const F=1000*Math.sin(i*Math.PI/8);return {sourceId:"sample-"+i,timeS:i*dt,faceForcesN:faces.map((_,j)=>[j>=14?F/2:0,0,0]),referenceForceN:[F,0,0],referenceMomentNm:[0,0,-.05*F]}})};
 const s:SurfaceTractionDynamicSettings={shell:{reviewConfirmed:true,modelEvidenceRef:"synthetic axial strip L=1m W=.1m t=.01m; nu=0",thicknessM:.01,youngsModulusPa:200e9,poissonsRatio:0,densityKgM3:7850,fixedNodeIds:["n0","n1","n2","n3","n4","n5"]},reviewConfirmed:true,rayleighAlphaPerS:20,rayleighBetaS:1e-6,dampingEvidenceRef:"synthetic Rayleigh coefficients, not measured",substeps:2,gaugeNodeIds:["n13","n25"],initialState:"STATIC_EQUILIBRIUM_FIRST_SAMPLE"};
 return {h,s};
}
it("preserves simultaneous signed vectors, reference moments and every sample; rejects missing/gapped/duplicate inputs",()=>{
 const {h,s}=coupon(),p=prepareSurfaceTractionDynamic(h,s);expect(p.config.loads_6dof.length).toBe(33);expect(p.sourceConservation.every(r=>r.virtualWorkResidualRelative<1e-10)).toBe(true);
 expect(p.config.loads_6dof[4].reduce((sum,v,i)=>sum+(i%6===0?v:0),0)).toBeCloseTo(1000,8);
 const neg=p.config.loads_6dof[12].reduce((sum,v,i)=>sum+(i%6===0?v:0),0);expect(neg).toBeCloseTo(-1000,8);
 const broken=structuredClone(h);broken.frames[2].timeS+=.00001;expect(()=>prepareSurfaceTractionDynamic(broken,s)).toThrow(/nonuniform/);
 const wrong=structuredClone(h);wrong.frames[2].faceForcesN.pop();expect(()=>prepareSurfaceTractionDynamic(wrong,s)).toThrow(/Incomplete/);
 const dup=structuredClone(h);dup.frames[1].sourceId=dup.frames[0].sourceId;expect(()=>prepareSurfaceTractionDynamic(dup,s)).toThrow(/Distinct/);
 expect(()=>prepareSurfaceTractionDynamic(h,{...s,rayleighBetaS:-1})).toThrow(/Rayleigh/);
});
it("exports exact coupon and actual retained force history for native qualification",()=>{
 const root=process.env.CA_TRANSIENT_OUTPUT;if(!root)return;mkdirSync(root,{recursive:true});
 const {h,s}=coupon();function save(name:string,h:SurfaceTractionHistory,s:SurfaceTractionDynamicSettings){const dir=resolve(root!,name);mkdirSync(dir,{recursive:true});writeFileSync(resolve(dir,"history.json"),JSON.stringify(h));writeFileSync(resolve(dir,"settings.json"),JSON.stringify(s));const c=prepareSurfaceTractionDynamic(h,s).config;writeFileSync(resolve(dir,"config.json"),JSON.stringify(c));
 const csv=(name:string,rows:number[][])=>writeFileSync(resolve(dir,name),rows.map(row=>row.join(",")).join("\n")+"\n");
 csv("coords.csv",[c.node_coords]);csv("quads.csv",[c.quad_conn]);csv("supports.csv",[c.supports.map(x=>x.node_index)]);csv("loads.csv",c.loads_6dof);csv("gauges.csv",[c.gauge_nodes]);csv("settings.csv",[[c.thickness_m,c.youngs_modulus_pa,c.poissons_ratio,c.density_kg_m3,c.dt_s,c.substeps,c.rayleigh_alpha_per_s,c.rayleigh_beta_s]]);}
 save("coupon",h,s);save("coupon_fine",h,{...s,substeps:4});save("coupon_extra",h,{...s,substeps:8});
 const input=process.env.CA_TRANSIENT_SOURCE;if(!input)return;
 const actual=JSON.parse(readFileSync(input,"utf8")) as SurfaceTractionHistory;
 const R=.06,offset=.0005,pmap=new Map(actual.base.sourceVertices.map(p=>[p.id,p.positionM]));
 const minX=Math.min(...actual.base.sourceVertices.map(p=>p.positionM[0]));
 actual.base.targetNodes=actual.base.targetNodes.map(n=>{const p=pmap.get(n.sourceVertexId)!,[x,y]=p;
  let c:Vec3;if(x<=1e-10)c=[x,0,0];else if(y>=R-1e-10)c=[R,y,0];else{const a=Math.atan2(x,R-y);c=[R*Math.sin(a),R*(1-Math.cos(a)),0]}
  const r=p.map((w,i)=>w-c[i]),norm=Math.hypot(...r);expect(Math.abs(norm-.02)).toBeLessThan(.0002);
  return {...n,positionM:p.map((w,i)=>w+offset*r[i]/norm) as Vec3};});
 actual.base.targetMeshId="SYNTHETIC_MIDSURFACE_1mm:"+actual.base.sourceMeshId;actual.base.maxOffsetM=offset;actual.base.fullPatchReviewed=true;
 const fixedNodeIds=actual.base.targetNodes.filter(n=>Math.abs(pmap.get(n.sourceVertexId)![0]-minX)<1e-10).map(n=>n.id);
 expect(fixedNodeIds.length).toBe(32);expect(actual.frames.length).toBe(8);
 const gauges=actual.base.targetNodes.filter(n=>n.positionM[0]>=minX+.015&&n.positionM[0]<=minX+.035&&n.positionM[2]>.018).sort((a,b)=>a.positionM[0]-b.positionM[0]);
 expect(gauges.length).toBeGreaterThan(1);
 const a:SurfaceTractionDynamicSettings={...s,shell:{...s.shell,modelEvidenceRef:"Synthetic 1mm shell with actual source, exact inlet clamp; no caps, no added fluid mass/prestress",thicknessM:.001,poissonsRatio:.3,fixedNodeIds},dampingEvidenceRef:"Illustrative Rayleigh damping; no measured plant damping",gaugeNodeIds:[gauges[0].id,gauges[gauges.length-1].id],substeps:1};
 save("actual",actual,a);save("actual_fine",actual,{...a,substeps:2});
});
