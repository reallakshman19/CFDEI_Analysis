import {readFileSync} from "node:fs";import {beforeAll,describe,it,expect} from "vitest";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
import {solveExactLinearConstraints,eliminateExactConstraints,expandExactProjection,projectExactForce,type ExactConstraintRow} from "../../../packages/solver-fea/src/pipeStressExactConstraint";
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
const wasmSolve=(n:number,K:Float64Array,f:Float64Array,rows:ExactConstraintRow[])=>{const lower=[];for(let i=0;i<n;i++)for(let j=0;j<=i;j++)if(K[i*n+j])lower.push([i,j,K[i*n+j]]);return wasm.run_pipe_exact_constraint_candidate_wasm({dimension:n,lower,force:Array.from(f),rows});};
describe("exact affine constraint matrix primitive, no penalty stiffness",()=>{
 it("solves a singular ungrounded spring chain using exact ground and offset rows, signed TS/WASM reactions",()=>{
  const K=Float64Array.from([100,-100,0,-100,200,-100,0,-100,100]),f=Float64Array.from([0,0,7]),rows:ExactConstraintRow[]=[{id:"ground",terms:[[0,1]],value:0},{id:"offset",terms:[[1,-1],[2,1]],value:.02}];
  const t=solveExactLinearConstraints(3,K,f,rows),w=wasmSolve(3,K,f,rows);
  for(const [i,v] of [0,.07,.09].entries()){expect(t.displacements[i]).toBeCloseTo(v,12);expect(w.displacements[i]).toBeCloseTo(v,12);}
  for(const [i,v] of [-7,-5].entries()){expect(t.constraintReactions[i]).toBeCloseTo(v,12);expect(w.constraint_reactions[i]).toBeCloseTo(v,12);}
  expect(t.relativeResidual).toBeLessThan(1e-12);expect(w.relative_residual).toBeLessThan(1e-12);
  expect(()=>solveExactLinearConstraints(3,K,f,[])).toThrow(/singular|residual/);expect(()=>wasmSolve(3,K,f,[])).toThrow(/singular|residual/);
 });
 it("maintains nonorthogonal affine kinematics, virtual work and exact signed source multipliers",()=>{
  const n=4,K=Float64Array.from([200,20,0,0,20,120,10,0,0,10,90,5,0,0,5,60]),u=[.01,.04,.01,.04],lambda=[10,-11,2],rows:ExactConstraintRow[]=[{id:"support",terms:[[0,1]],value:.01},{id:"coupling",terms:[[1,1],[2,-2]],value:.02},{id:"offset",terms:[[2,1],[3,1]],value:.05}];
  const f=Float64Array.from({length:n},(_,i)=>u.reduce((s,x,j)=>s+K[i*n+j]*x,0)-rows.reduce((s,c,k)=>s+c.terms.reduce((a,[d,v])=>d===i?a+v*lambda[k]:a,0),0));
  const t=solveExactLinearConstraints(n,K,f,rows),w=wasmSolve(n,K,f,rows);
  u.forEach((v,i)=>{expect(t.displacements[i]).toBeCloseTo(v,12);expect(w.displacements[i]).toBeCloseTo(v,12);});
  lambda.forEach((v,i)=>{expect(t.constraintReactions[i]).toBeCloseTo(v,12);expect(w.constraint_reactions[i]).toBeCloseTo(v,12);});
  const p=eliminateExactConstraints(n,rows),q=Float64Array.from([.3]),delta=expandExactProjection(p,q).map((v,i)=>v-p.offset[i]),force=[12,-6,3,4];
  expect(delta.reduce((s,v,i)=>s+v*force[i],0)).toBeCloseTo(q[0]*projectExactForce(p,force)[0],12);
 });
 it("reports redundancy instead of claiming unique overlapping reactions and fails inconsistent rows",()=>{
  const K=Float64Array.from([2,0,0,2]),f=Float64Array.from([4,6]),a:ExactConstraintRow={id:"one",terms:[[0,1]],value:0},b:ExactConstraintRow={id:"overlap",terms:[[0,2]],value:0};
  expect(solveExactLinearConstraints(2,K,f,[a,b]).redundant).toEqual(["overlap"]);expect(wasmSolve(2,K,f,[a,b]).redundant).toEqual(["overlap"]);
  expect(()=>solveExactLinearConstraints(2,K,f,[a,{...b,value:1}])).toThrow(/inconsistent/);expect(()=>wasmSolve(2,K,f,[a,{...b,value:1}])).toThrow(/inconsistent/);
 });
});
