import {readFileSync} from "node:fs";
import {beforeAll,expect,it} from "vitest";
import type {StripJob,TeeSubmodelStaticRequest} from "@g3d/core-contracts";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
import {relativeAdapter} from "../../../packages/solver-fea/src/teeRelative";
import {stationSolve} from "../../../packages/solver-fea/src/teeStations";
import {recoverStrip,gaugeGradient} from "../../../packages/solver-fea/src/teeStrip";
import {basis,lobatto,periodic,section} from "../../../packages/solver-fea/src/stripSection";

let job:StripJob;
beforeAll(async()=>{
 const load=(f:string)=>readFileSync(new URL("../../../packages/solver-fea/src/"+f,import.meta.url));
 await wasm.default({module_or_path:load("wasm-pkg-seq/fea_kernel_rs_bg.wasm")});
 const {instance}=await WebAssembly.instantiate(load("tee_relative.wasm"),{});
 const solve=relativeAdapter(instance.exports as unknown as Parameters<typeof relativeAdapter>[0]);
 const mesh=wasm.generate_tee_shell_mesh_wasm({header_od_mm:273.1,header_wall_mm:9.27,header_length_m:1,
   branch_od_mm:114.3,branch_wall_mm:6.02,branch_length_m:.5,
   n_circ:24,n_rings:6,n_back:8,n_end:4,n_branch:6,pad_thickness_mm:0});
 const deck:TeeSubmodelStaticRequest={mesh:{headerOdMm:273.1,headerWallMm:9.27,headerLengthM:1,
   branchOdMm:114.3,branchWallMm:6.02,branchLengthM:.5,nCirc:24,nRings:6,nBack:8,nEnd:4,nBranch:6},
   stationLayout:"graded",youngsModulusPa:192.4e9,poissonsRatio:.3,densityKgM3:7850,
   internalPressurePa:1e6,branchMomentNm:[500,0,0],borePressure:true,rightHand:true,relativeRotation:true};
 const result=stationSolve(mesh,deck,solve);
 expect(result.signed?.iterations).toBeNull();
 expect(result.signed?.rotationSolve).toBe("direct");
 job={deck,motion:result.shellMotion!,quads:result.quadConnU32,regions:result.elemRegion,
   stations:result.signed!.stations.filter(v=>v.angle%45===0),
   options:{order:3,harmonics:5,reach:1,neighbours:24,tolerance:1e-9,maxSteps:500}};
});
it("integrates polynomials and differentiates at a shared end",()=>{
 for(let p=2;p<=8;p++){
   const q=lobatto(p);
   expect(q.reduce((s,v)=>s+v.w*v.x**(2*p-1),0)).toBeCloseTo(1/(2*p),12);
   const {d}=basis(q.map(v=>v.x),1);
   expect(q.reduce((s,v,i)=>s+d[i]*v.x**p,0)).toBeCloseTo(p,10);
 }
});
it("retains the sign of a periodic derivative across the seam",()=>{
 const a=-.07,k=4,n=13;
 let derivative=0;
 for(let i=0;i<n;i++){
   const theta=2*Math.PI*i/n;
   derivative+=periodic(a-theta,n).d*Math.sin(k*theta);
 }
 expect(derivative).toBeCloseTo(k*Math.cos(k*a),12);
});
it("recovers exact shear and cancels a rigid rotation in an affine XZ field",()=>{
 const s=section(job),x=new Float64Array(3*s.n*s.nodes.length);
 for(const spin of [0,.002]){
   for(const [i,a] of s.angles.entries())for(const [j,v] of s.nodes.entries()){
     x.set([(spin+.0001)*v.b*Math.sin(a),0,-spin*v.b*Math.cos(a)],3*(i*s.nodes.length+j));
   }
   // At +X and +Y the header tangent is -Z. G = 74000 MPa.
   const g=gaugeGradient(s,x,[s.r+s.t,s.R+s.t/2,0],[1,0,0],[0,0,-1]);
   expect(74000*(g.dAuT+g.dTuA)).toBeCloseTo(-7.4,8);
 }
});
it("solves from real shell motion, counts steps and preserves the original signed fields",()=>{
 const initial=job.motion.u.slice(),out=recoverStrip(job);
 expect(out.rows).toHaveLength(56);expect(out.buried).toHaveLength(8);
 expect(out.converged).toBe(true);expect(out.iterations).toBeGreaterThan(1);
 expect(out.residual).toBeLessThanOrEqual(job.options.tolerance);
 expect(job.motion.u).toEqual(initial);
 const limited=recoverStrip({...job,options:{...job.options,maxSteps:1}});
 expect(limited.iterations).toBe(1);expect(limited.converged).toBe(false);
});
it("reverses signed shear with reversed loads and carries no strain from translation",()=>{
 const m=job.motion,negative={...m,u:m.u.map(v=>.001-v),rotation:m.rotation.map(v=>-v)};
 const a=recoverStrip(job),b=recoverStrip({...job,motion:negative,
   deck:{...job.deck,internalPressurePa:-1e6,branchMomentNm:[-500,0,0]}});
 for(const [i,row] of a.rows.entries())expect(row.shearMPa+b.rows[i].shearMPa).toBeCloseTo(0,6);
});
it("does not extrapolate an out-of-domain gauge or accept a missing director",()=>{
 expect(()=>recoverStrip({...job,motion:{...job.motion,rotation:new Float64Array(0)}})).toThrow(/motion/);
 expect(()=>recoverStrip({...job,options:{...job.options,reach:12}})).toThrow(/reach/);
});
