import {it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {advanceContacts,contact,evaluate} from "../src/ui/piping/contactPath";
import type {Vec3} from "@g3d/core-contracts";
import {relativeAdapter} from "../../../packages/solver-fea/src/teeRelative";
import {stationSolve} from "../../../packages/solver-fea/src/teeStations";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";

const rest=contact({kind:"rest_y",nodeIndex:1,gapM:.001,stiffnessNm:1e6,frictionMu:.25},1,.25,1e5);
it("uses vector friction, reverses elastically and commits only the returned slip",()=>{
 const start:Vec3=[0,0,0];
 const a=evaluate(rest,[.006,-.005,.008],start);
 expect(a.status).toEqual("STICK");
 const b=evaluate(rest,[.012,-.005,.016],start);
 expect(b.status).toEqual("SLIDING");
 expect(b.forceN[0]).toBeCloseTo(-600,8);
 expect(b.forceN[2]).toBeCloseTo(-800,8);
 expect(start).toEqual([0,0,0]);
 expect(evaluate(rest,[.005,-.005,.007],b.slip).forceN[0]).toBeCloseTo(100,8);
 expect(evaluate(rest,[.03,.001,0],b.slip).normalN).toBe(0);
});
it("excludes in-air tangential motion at recontact",()=>{
 const C=[[1e-6,0,0],[0,1e-6,0],[0,0,1e-6]];
 const a=advanceContacts([rest],[1],C,[.008,-.003,0],{motion:[0,.001,0],free:[0,.001,0],slip:[[0,0,0]]});
 expect(a.events[0].fraction).toBeCloseTo(.5,9);
 expect(a.events[0].reference[0]).toBeCloseTo(.004,9);
 expect(a.contacts[0].normalN).toBeCloseTo(1000,7);
 expect(a.contacts[0].friction[0]).toBeCloseTo(-250,7);
});
it("keeps two active ports coupled and resolves both guide walls",()=>{
 const guide=(i:number)=>contact({kind:"guide_gap",nodeIndex:i,gapM:.001,direction:[1,0,0],stiffnessNm:1e6},i,0,1);
 const C=Array.from({length:6},(_,i)=>Array.from({length:6},(_,j)=>i===j?2e-6:i%3===j%3?1e-6:0));
 const a=advanceContacts([guide(0),guide(1)],[0,1],C,[.005,0,0,-.005,0,0]);
 expect(a.contacts[0].forceN[0]).toBeCloseTo(-2000,7);
 expect(a.contacts[1].forceN[0]).toBeCloseTo(2000,7);
});
it("matches analytical end actions under signed cap moments with the packaged relative element",async()=>{
 const path="../../../packages/solver-fea/src/";
 const bytes=(s:string)=>readFileSync(new URL(path+s,import.meta.url));
 await wasm.default({module_or_path:bytes("wasm-pkg-seq/fea_kernel_rs_bg.wasm")});
 const module=new WebAssembly.Module(new Uint8Array(bytes("tee_relative.wasm")));
 const instance=new WebAssembly.Instance(module,{});
 const solve=relativeAdapter(instance.exports as unknown as Parameters<typeof relativeAdapter>[0]);
 for(const m of [-500,500]){
  const mesh=wasm.generate_tee_shell_mesh_wasm({header_od_mm:273.1,header_wall_mm:9.27,header_length_m:1,
    branch_od_mm:114.3,branch_wall_mm:6.02,branch_length_m:.5,n_circ:24,n_rings:6,n_back:8,n_end:4,n_branch:6,pad_thickness_mm:0});
  const r=stationSolve(mesh,{mesh:{headerOdMm:273.1,headerWallMm:9.27,headerLengthM:1,branchOdMm:114.3,
    branchWallMm:6.02,branchLengthM:.5,nCirc:24,nRings:6,nBack:8,nEnd:4,nBranch:6},rightHand:true,borePressure:true,
    relativeRotation:true,stationLayout:"graded",youngsModulusPa:192.4e9,poissonsRatio:.3,densityKgM3:7850,
    internalPressurePa:1e6,branchMomentNm:[m,0,0]},solve);
  expect(r.appliedCap!.forceN[1]).toBeCloseTo(8212.993103,5);
  const ends=r.signed!.ends!;
  expect(Math.abs(ends.reduce((v,t)=>v+t.momentNm[0],m))).toBeLessThan(5);
  expect(Math.hypot(...ends[0].forceN.map((v,i)=>v+ends[1].forceN[i]))).toBeLessThan(.001);
  expect(r.signed!.residual).toBeLessThan(1e-8);
 }
});
