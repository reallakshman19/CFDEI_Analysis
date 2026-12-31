import {expect,it} from "vitest";
import {faceGradients} from "../../../packages/solver-fea/src/teeGradients";
import {cross3,plus,times,type Vec3 as V} from "@g3d/core-contracts";
import {solidLocation} from "../src/ui/piping/solidGauge";
const axial:V=[0,1,0],normal:V=[1,0,0],transverse:V=[0,0,1];
const frame={axial,normal,transverse};
const q=[[4,5,8,7],[4,7,6,3],[4,3,0,1],[4,1,2,5]];
const E=192400,nu=.3,R=.05414,t=.00602;
function sample(k:number,spin:V=[0,0,0],linear=0){
 return faceGradients(frame,4,q,i=>{
   const y=(i%3-1)*.002,b=(Math.floor(i/3)-1)*.048;
   const p:V=[R*Math.cos(b),y,R*Math.sin(b)];
   const rotation=plus(spin,times(axial,k*y));
   const u=plus(plus(cross3(rotation,p),[.001,-.004,.002]),times(axial,linear*y));
   return {p,u,rotation};
 },t,E,nu);
}
for(const method of ["director","patch"] as const){
 it(method+" rejects rigid translations and rotations",()=>{
   const f=sample(0,[.002,-.003,.007])[method];
   for(const v of [...f.outer,...f.inner])expect(Math.abs(v)).toBeLessThan(1e-8);
 });
 it(method+" gives signed torsion on each physical radius under reversal",()=>{
   for(const k of [-.002,.002]){
     const v=sample(k,[.001,.002,.003])[method];
     for(const [z,s] of [[1,v.outer],[-1,v.inner]] as const){
       expect(s[2]).toBeCloseTo(-E/(2+2*nu)*k*(R+z*t/2),7);
       expect(s[0]).toBeCloseTo(0,7);expect(s[1]).toBeCloseTo(0,7);
     }
   }
 });
 it(method+" recovers constant axial strain and no bending",()=>{
   const f=sample(0,[0,0,0],.0001)[method];
   expect(f.membrane[0]).toBeCloseTo(19.24/.91,7);
   expect(f.membrane[1]).toBeCloseTo(19.24*.3/.91,7);
   for(const x of f.bending)expect(x).toBeCloseTo(0,7);
 });
}
it("marks branch material inside the overlap separately",()=>{
 const m={headerOdMm:273.1,headerWallMm:9.27,branchOdMm:114.3,branchWallMm:6.02,headerLengthM:1,branchLengthM:.5};
 const y=.131915+.4*t;
 const pt={point:[R,y,0] as V,side:"branch" as const,outerPoint:[R+t/2,y,0] as V,outerState:"buried" as const,outerGapM:0};
 expect(solidLocation(m,pt,"outer")).toBe("buried");
 expect(()=>solidLocation(m,{...pt,outerState:"surface"},"outer")).toThrow(/buried/);
 expect(()=>solidLocation(m,{...pt,outerGapM:.01},"outer")).toThrow(/coordinates/);
});
