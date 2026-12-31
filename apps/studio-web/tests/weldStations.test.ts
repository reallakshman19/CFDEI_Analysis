import {readFileSync} from "node:fs";
import {beforeAll,expect,it} from "vitest";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
import {stationSolve} from "../../../packages/solver-fea/src/teeStations";
import type {TeeSubmodelStaticRequest} from "@g3d/core-contracts";

beforeAll(async()=>{
 const url=new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url);
 await wasm.default({module_or_path:readFileSync(url)});
});
function run(change:Partial<TeeSubmodelStaticRequest>={}){
 const mesh=wasm.generate_tee_shell_mesh_wasm({
   header_od_mm:273.1,header_wall_mm:9.27,header_length_m:1,
   branch_od_mm:114.3,branch_wall_mm:6.02,branch_length_m:.5,
   n_circ:24,n_rings:6,n_back:8,n_end:4,n_branch:6,pad_thickness_mm:0
 });
 const deck:TeeSubmodelStaticRequest={mesh:{headerOdMm:273.1,headerWallMm:9.27,headerLengthM:1,
   branchOdMm:114.3,branchWallMm:6.02,branchLengthM:.5,nCirc:24,nRings:6,nBack:8,nEnd:4,nBranch:6},
   stationLayout:"graded",youngsModulusPa:192.4e9,poissonsRatio:.3,densityKgM3:7850,
   internalPressurePa:1e6,branchMomentNm:[0,0,0],...change};
 const initial=mesh.node_coords.slice();
 const result=stationSolve(mesh,deck,wasm.run_shell_static_wasm);
 return {mesh,result,initial};
}
for(const stationLayout of ["relocated","graded"] as const)it(stationLayout+" keeps seam, cap and physical stations",()=>{
 const {mesh:m,result,initial}=run({stationLayout});
 const pos=(i:number)=>m.node_coords.slice(i*3,i*3+3);
 for(const i of [...m.weld_toe_ring,...m.branch_top_ring])expect(pos(i)).toEqual(initial.slice(i*3,i*3+3));
 for(let j=0;j<24;j++){
   const [x,y,z]=pos(m.weld_toe_ring[j]);
   for(const [ring,offset] of [["04t",.4],["10t",1]] as const){
     const [a,b,c]=pos(m["header_"+ring+"_ring"][j]);
     const arc=.131915*Math.atan2(y*c-z*b,y*b+z*c);
     expect(Math.hypot(a-x,arc)).toBeCloseTo(.00927*offset,9);
     const [u,v,w]=pos(m["branch_"+ring+"_ring"][j]);
     expect(Math.hypot(u-x,w-z)).toBeCloseTo(0,9);
     expect(v-y).toBeCloseTo(.00602*offset,9);
   }
 }
 expect(result.barlowHoopMpa).toBeCloseTo(131.915/9.27,8);
});
it("preserves linear pressure scaling and reverses motion under moment reversal",()=>{
 const a=run().result,b=run({internalPressurePa:2e6}).result;
 expect(b.maxBranchHotspotMpa).toBeCloseTo(2*a.maxBranchHotspotMpa,4);
 const moment=(m:number)=>run({internalPressurePa:0,branchMomentNm:[m,0,0]}).result;
 const c=moment(100),d=moment(-100);
 expect(c.maxDispMm).toBeGreaterThan(0);
 expect(c.nodalDispF32.every((u,i)=>Math.abs(u+d.nodalDispF32[i])<1e-10)).toBe(true);
 expect(moment(0).maxDispMm).toBe(0);
});

it("applies a physical right-hand couple and recovers native surface envelopes",()=>{
 const {result}=run({branchMomentNm:[350,-220,110],rightHand:true});
 expect(result.recoveryIssue).toBeUndefined();
 const {forceN,momentNm}=result.appliedCap!;
 [350,-220,110].forEach((m,i)=>expect(momentNm[i]).toBeCloseTo(m,7));
 expect(forceN[1]).toBeCloseTo(Math.PI*54.14**2,6);
 expect(result.signed?.stations).toHaveLength(96);
 expect(result.signed!.maxDifferenceMPa).toBeLessThan(.01);
});

it("bounds the actual branch bands while retaining the seam, both gauge rings and cap",()=>{
 const {result:r}=run({branchAspectLimit:4,rightHand:true,branchMomentNm:[500,0,0]});
 expect(r.branchBands!.maxRatio).toBeLessThanOrEqual(4);
 expect(r.branchBands!.bands).toBeGreaterThan(6);
 expect(r.appliedCap!.momentNm[0]).toBeCloseTo(500,6);
 expect(r.signed!.stations).toHaveLength(96);
 const start=r.elemRegion.indexOf(2),q=r.quadConnU32,x=r.nodeCoordsF32;
 for(let i=start;i<r.quadCount;i++){
   const a=q[4*i],b=q[4*i+1];
   expect(x[3*b+1]-x[3*a+1]).toBeGreaterThan(0);
   if(i>=start+24)expect(a).toBe(q[4*(i-24)+1]);
   else expect(a).toBe(r.weldToeRing[i-start]);
 }
 for(const limit of [0,NaN,-1,.0001])expect(()=>run({branchAspectLimit:limit})).toThrow();
});

for(const depth of [1,2,3] as const)it("refines the seam only, preserving polar angles and the original cap at depth "+depth,()=>{
 const {mesh:m,result:r}=run({rightHand:true,weldSubdivisions:depth,branchAspectLimit:4,branchMomentNm:[0,0,-500]});
 expect(r.weldPatch?.divisions).toBe(48);
 expect(r.appliedCap?.nodes).toHaveLength(24);
 expect(r.appliedCap?.momentNm[2]).toBeCloseTo(-500,6);
 expect(r.polarHotspots.map(h=>h.angleDeg)).toEqual(Array.from({length:48},(_,i)=>7.5*i));
 expect(r.signed?.stations.length,r.recoveryIssue).toBe(192);
 expect(new Set(m.quad_conn).size).toBe(r.nodeCount);
 for(const s of r.signed!.stations){
  expect(s.node).toBe(m[s.side==="header"?(s.offset===1?"header_10t_ring":"header_04t_ring"):
    (s.offset===1?"branch_10t_ring":"branch_04t_ring")][s.angle/7.5]);
  for(const [i,x] of s.cylinder!.outer.curved.entries()){
   expect(x).toBeCloseTo(s.cylinder!.membrane.curved[i]+s.cylinder!.bending.curved[i],7);
   expect(Number.isFinite(s.cylinder!.inner.corner[i])).toBe(true);
  }
 }
});
