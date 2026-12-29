import {describe,it,expect} from "vitest";
import type {Vec3} from "@g3d/core-contracts";
import {createRigidProjection,rigidExpand,rigidProjectForce,rigidProjectDense,rigidBodyLoad} from "../../../packages/solver-fea/src/pipeStressRigidProjection";
const nodes:Vec3[]=[[0,0,0],[2,1,0],[2,1,3]];
const links=[{id:"V1",startNode:0,endNode:1,massKg:30,cogM:[1,.2,.4] as Vec3},{id:"F1",startNode:1,endNode:2,massKg:10,cogM:[2,1,1.5] as Vec3}];
describe("exact small-displacement rigid links",()=>{
 it("preserves 6 DOF motion, signed wrench and virtual work for a skew chain",()=>{
  const p=createRigidProjection(nodes,links,[]),q=new Float64Array(18);q.set([.001,.002,.003,.004,.005,.006]);
  const u=rigidExpand(p,q);[-.005,.014,-.003,.004,.005,.006].forEach((x,i)=>expect(u[6+i]).toBeCloseTo(x,14));
  const expected=[.01,.002,-.003,.004,.005,.006];
  expected.forEach((x,i)=>expect(u[12+i]).toBeCloseTo(x,14));
  const f=new Float64Array(18);f.set([10,-20,30,40,50,-60],12);
  const g=rigidProjectForce(p,f);expect(Array.from(g.slice(0,6))).toEqual([10,-20,30,130,20,-110]);
  const work=(a:ArrayLike<number>,b:ArrayLike<number>)=>Array.from(a).reduce((s,v,i)=>s+v*b[i],0);
  expect(work(u,f)).toBeCloseTo(work(q,g),14);
  const K=new Float64Array(18*18);for(let i=0;i<18;i++)K[i*18+i]=i+1;
  const k=rigidProjectDense(p,K),energy=(v:Float64Array,m:Float64Array)=>v.reduce((s,x,i)=>s+x*v.reduce((a,y,j)=>a+m[i*18+j]*y,0),0);
  expect(energy(q,k)).toBeCloseTo(energy(u,K),14);
 });
 it("selects the actual anchored port, refuses redundant constraints and multiple anchors",()=>{
  const p=createRigidProjection(nodes,links,[2]);expect(p.rootByNode).toEqual([2,2,2]);expect(p.fixed.every(Boolean)).toBe(true);
  expect(()=>createRigidProjection(nodes,links,[0,2])).toThrow(/multiple anchors/);
  expect(()=>createRigidProjection(nodes,[...links,{...links[0],id:"V2",startNode:2,endNode:0}],[])).toThrow(/cyclic/);
 });
 it("transfers eccentric body mass with exact signed moment",()=>{
  const w=rigidBodyLoad(links[0],nodes,[0,-9.80665,0]);expect(w.forceN[1]).toBeCloseTo(-294.1995,10);expect(w.momentNm[0]).toBeCloseTo(117.6798,10);expect(w.momentNm[2]).toBeCloseTo(-294.1995,10);
 });
});
