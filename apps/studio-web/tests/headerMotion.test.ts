import {expect,it} from "vitest";
import {fitDirector} from "../../../packages/solver-fea/src/headerMotion";
import {dragHistory} from "../src/ui/piping/dragHistory";
import type {Vec3} from "@g3d/core-contracts";

const line=(sign=1):Vec3[]=>[-2,-1,0,1,2].map(i=>[3-i*.01*sign,4,5+i*.02*sign]);
it("recovers both signed rotation components while dropping drilling",()=>{
 const fit=fitDirector(line(),[0,1,0],.04);
 expect(fit.u).toEqual([3,4,5]);expect(fit.rotation[0]).toBeCloseTo(2,11);
 expect(fit.rotation[2]).toBeCloseTo(1,11);expect(Math.abs(fit.rotation[1])).toBe(0);
 expect(fit.residualM).toBeLessThan(1e-12);
 expect(fitDirector(line(-1),[0,1,0],.04).rotation[2]).toBeCloseTo(-1,11);
});
it("keeps normal strain separate from tilt",()=>{
 const u=line(0);u.forEach((v,i)=>v[1]+=i*.001);
 const f=fitDirector(u,[0,1,0],.04);
 expect(f.normalStrain).toBeCloseTo(.1,11);expect(f.residualM).toBeCloseTo(.002,11);
 expect(Math.hypot(...f.rotation)).toBe(0);
});
it("reports non-linear wall warping",()=>{
 const u=line(0);u[2][0]+=.01;
 const f=fitDirector(u,[0,1,0],.04);
 expect(f.residualM).toBeCloseTo(.008,11);expect(f.rotation[2]).toBeCloseTo(0,11);
});
it("refuses partial or nonfinite samples",()=>{
 expect(()=>fitDirector(line().slice(1),[0,1,0],.01)).toThrow();
 expect(()=>fitDirector(line(NaN),[0,1,0],.01)).toThrow();
});
it("rejects a non-unit normal and zero wall",()=>{
 expect(()=>fitDirector(line(),[0,2,0],.01)).toThrow();
 expect(()=>fitDirector(line(),[0,1,0],0)).toThrow();
});
it("retains the two distinct DFG statistics and archived windows",()=>{
 const all=dragHistory();expect(all).toHaveLength(18);
 const steady=all.filter(x=>x.series==="DFG-20");expect(steady).toHaveLength(9);
 for(const x of steady){
   expect(x.startS).toBe(20);expect(x.stopS).toBe(25);
   expect(x.impliedForcePerLengthNpm).toBeCloseTo(.002*x.cd,12);
 }
 for(const x of all.filter(x=>x.series==="DFG-100")){
   expect(x.lastMax).toBe(x.cd);expect(x.startS).toBeGreaterThanOrEqual(25);
   expect(x.stopS).toBeLessThanOrEqual(30);expect(x.impliedForcePerLengthNpm).toBeCloseTo(.05*x.cd,12);
 }
});
