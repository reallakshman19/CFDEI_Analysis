import {readFileSync} from "node:fs";
import {describe,it,expect,beforeAll} from "vitest";
import type {PhysicalPipeMemberSpec,PhysicalPipeMemberResult} from "@g3d/core-contracts";
import {solvePhysicalMemberCandidateTs,solvePhysicalMemberCandidateWasm} from "@g3d/solver-fea";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
const ref=JSON.parse(readFileSync(new URL("./fixtures/physical-member-reference.json",import.meta.url),"utf8")) as {cases:Array<{name:string;config:PhysicalPipeMemberSpec;expected:Pick<PhysicalPipeMemberResult,"global_stiffness"|"physical_length_m"|"equivalent_load">}>};
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
const compare=(got:number[],want:number[],tol=1e-8)=>{expect(got.length).toBe(want.length);for(let i=0;i<want.length;i++)expect(Math.abs(got[i]-want[i])/Math.max(1,Math.abs(want[i]))).toBeLessThan(tol);};
describe("physical curved and taper member candidate",()=>{
  for(const row of ref.cases)it("matches frozen PipingTools native arc "+row.name,async()=>{
    const ts=solvePhysicalMemberCandidateTs(row.config),rust=await solvePhysicalMemberCandidateWasm(row.config);
    for(const out of [ts,rust]){
      compare(out.global_stiffness.flat(),row.expected.global_stiffness.flat(),1e-9);
      compare(out.equivalent_load,row.expected.equivalent_load,1e-9);
      expect(out.physical_length_m).toBeCloseTo(row.expected.physical_length_m,11);
    }
    compare(rust.flexibility.flat(),ts.flexibility.flat(),1e-10);
    const err=(a:number[],b:number[])=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])/Math.max(1,Math.abs(b[i]))));
    console.log("PHYSICAL_MEMBER_REFERENCE",row.name,JSON.stringify({tsK:err(ts.global_stiffness.flat(),row.expected.global_stiffness.flat()),wasmK:err(rust.global_stiffness.flat(),row.expected.global_stiffness.flat()),tsLoad:err(ts.equivalent_load,row.expected.equivalent_load),wasmLoad:err(rust.equivalent_load,row.expected.equivalent_load)}));
  });
  it("taper axial flexibility matches independently integrated log expression; thermal expansion and load resultant balance",async()=>{
    const c:PhysicalPipeMemberSpec={...ref.cases[0].config,path:{kind:"straight",start_m:[0,0,0],end_m:[2,0,0]},end_od_m:.1683,uniform_axial_strain:.002,uniform_load_n_per_m:[0,0,0]};
    const a=(od:number)=>Math.PI*c.wall_m*(od-c.wall_m),a0=a(c.od_m),a1=a(c.end_od_m!);
    const exact=2*Math.log(a1/a0)/(c.youngs_modulus_pa*(a1-a0));
    for(const out of [solvePhysicalMemberCandidateTs(c),await solvePhysicalMemberCandidateWasm(c)]){
      expect(Math.abs(out.flexibility[0][0]-exact)/exact).toBeLessThan(1e-12);expect(out.free_tip_motion[0]).toBeCloseTo(.004,12);
      expect(out.equivalent_load[0]+out.equivalent_load[6]).toBeCloseTo(0,8);
    }
  });
});
