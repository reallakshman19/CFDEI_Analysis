import {expect,it} from "vitest";
import {borePoint,pressurePatch} from "../../../packages/solver-fea/src/teeBore";
import {branchRing,faceGradients} from "../../../packages/solver-fea/src/teeGradients";
import {cross3,plus,type Vec3} from "@g3d/core-contracts";
import {solidConvergence} from "../src/ui/piping/solidConvergence";
import type {Tee} from "../src/ui/piping/toeDistance";

it("shares the inner intersection and keeps each cylinder on its own bore",()=>{
 const R=.12728,r=.05113;
 for(let i=0;i<64;i++){
   const x=.05414*Math.cos(Math.PI*i/32),z=.05414*Math.sin(Math.PI*i/32);
   const p:Vec3=[x,Math.sqrt(.131915**2-z*z),z];
   const a=borePoint(p,R,r,true,true);
   expect(a).toEqual(borePoint(p,R,r,false,true));
   expect(Math.hypot(a[0],a[2])).toBeCloseTo(r,12);
   expect(Math.hypot(a[1],a[2])).toBeCloseTo(R,12);
   expect(borePoint(p,R,r,true,false)[1]).toBe(p[1]);
   expect(borePoint(p,R,r,false,false)[0]).toBe(p[0]);
 }
});
it("uses oriented projected area including the skew quadrilateral pressure centroid",()=>{
 const pts:Vec3[]=[[0,0,1],[2,0,1],[1,1,1],[0,1,1]];
 const f=pressurePatch(pts,10);
 expect(f.reduce(plus,[0,0,0])[2]).toBeCloseTo(15,10);
 const m=f.map((v,i)=>cross3(pts[i],v)).reduce(plus,[0,0,0]);
 expect(m[0]).toBeCloseTo(20/3,10);
 expect(m[1]).toBeCloseTo(-35/3,10);
 expect(pressurePatch(pts.reverse(),10).reduce(plus,[0,0,0])[2]).toBeCloseTo(-15,10);
});
it("integrates a warped face without generating a load at zero pressure",()=>{
 const pts:Vec3[]=[[0,0,0],[1,0,0],[1,1,2],[0,1,0]];
 expect(pressurePatch(pts,0).flat().every(v=>v===0)).toBe(true);
 pressurePatch(pts,1).reduce(plus,[0,0,0]).forEach((f,i)=>expect(f).toBeCloseTo([-1,-1,1][i],11));
});
it("removes the axial rise and rigid rotation of a branch ring",()=>{
 const frame:{normal:Vec3;axial:Vec3;transverse:Vec3}={normal:[1,0,0],axial:[0,1,0],transverse:[0,0,1]};
 const r=.05414,t=.00602,rotation:Vec3=[.002,-.003,.004];
 const state=(j:number,y:number)=>{
   const a=j*.05,p:Vec3=[r*Math.cos(a),y,r*Math.sin(a)];
   return {p,u:plus(cross3(rotation,p),[.02,.0001*y,-.001]),rotation};
 };
 const q=[[4,5,8,7],[4,7,6,3],[4,3,0,1],[4,1,2,5]];
 const patch=faceGradients(frame,4,q,i=>state(Math.floor(i/3)-1,(i%3-1)*.002),t,192400,.3).patch;
 const ring=branchRing(frame,[-2,-1,0,1,2].map(j=>state(j,.0005*j)),t,192400,.3,patch);
 expect(ring.outer[1]).toBeCloseTo(19.24*.3/.91,7);
 expect(ring.outer[2]).toBeCloseTo(0,7);
 expect(Math.max(...ring.bending.map(Math.abs))).toBeLessThan(1e-8);
});
it("does not classify a missing triplet or zero tolerance as stable",()=>{
 const test=(n:number)=>solidConvergence({} as Tee,[],n);
 expect(()=>test(0)).toThrow(/positive/);
 expect(()=>test(2)).toThrow(/distinct/);
});
