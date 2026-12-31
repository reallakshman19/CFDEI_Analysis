import {describe,it,expect} from "vitest";
import {FluidDynamicsEngine} from "@g3d/solver-fea";
import type {BarotropicCavityMaterial,PlanarCondensationControlSpec,RadialCollapseControlSpec} from "@g3d/core-contracts";
import {writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
const material:BarotropicCavityMaterial={liquidDensityKgM3:998,vaporDensityKgM3:.025,vaporPressurePa:3670,liquidSoundMs:1480,mixtureSoundMs:3};
const e=new FluidDynamicsEngine();
describe("CA-G02 compressible FV bounded controls",()=>{
 const s:PlanarCondensationControlSpec={kind:"PLANAR_FRONT",material,lengthM:.4,initialFrontM:.1,preVoid:.68,postVoid:.05,cells:80,cfl:.3};
 it("advances conservative prescribed planar front and matches two independent RH arrivals and pressure jump",async()=>{
  const out=await Promise.all([80,160,320,640].map(cells=>e.solveCompressibleCavityControl({...s,cells})));
  const half=await e.solveCompressibleCavityControl({...s,cells:640,cfl:.15});
  for(const r of [...out,half]){
   expect(r.history).toHaveLength(161);expect(r.massClosureRelative).toBeLessThan(1e-9);expect(r.momentumClosureRelative).toBeLessThan(1e-9);expect(r.maxCFL).toBeLessThanOrEqual(s.cfl+1e-12);
   expect(r.history.every(p=>p.absolutePressurePa.every(x=>x>0))).toBe(true);
  }
  expect(Math.max(...out.at(-1)!.reference.errorPct)).toBeLessThan(5);
  expect(Math.max(...half.reference.errorPct)).toBeLessThan(5);
  expect(out.at(-1)!.status).toBe("WITHIN_CONTROL_ONLY");expect(half.status).toBe("WITHIN_CONTROL_ONLY");
  const root=process.env.CA_G02_OUTPUT;if(root){mkdirSync(root,{recursive:true});writeFileSync(join(root,"planar-front-qualification.json"),JSON.stringify([...out,half],null,2));}
  console.log("planar",out.map(x=>({cells:x.cells,err:x.reference.errorPct,closure:[x.massClosureRelative,x.momentumClosureRelative]})),half.reference.errorPct);
 },120000);
 it("executes spherical cavity implosion without hiding discrepancies with unlike Rayleigh physics",async()=>{
  const r:RadialCollapseControlSpec={kind:"RADIAL_CAVITY",material,initialRadiusM:.001,ambientPressurePa:101325,cellsPerRadius:8,cfl:.3};
  const out=await Promise.all([8,16,24,32].map(cellsPerRadius=>e.solveCompressibleCavityControl({...r,cellsPerRadius})));
  out.push(await e.solveCompressibleCavityControl({...r,cellsPerRadius:32,cfl:.15}));
  for(const x of out){
   expect(x.status).toBe("EXPLORATORY_COLLAPSE_HOLD");expect(x.massClosureRelative).toBeLessThan(1e-9);expect(x.momentumClosureRelative).toBeLessThan(1e-9);
   expect(x.history.at(-1)!.radiusM!).toBeLessThan(x.history[0].radiusM!);
   expect(x.history.every(p=>p.absolutePressurePa.every(x=>x>0))).toBe(true);
  }
  const root=process.env.CA_G02_OUTPUT;if(root){mkdirSync(root,{recursive:true});writeFileSync(join(root,"radial-collapse-qualification.json"),JSON.stringify(out,null,2));}
  console.log("radial",out.map(x=>({cells:x.cells,steps:x.steps,err:x.reference.errorPct,closure:[x.massClosureRelative,x.momentumClosureRelative],radius:x.history.at(-1)?.radiusM,peak:Math.max(...x.history.flatMap(h=>h.absolutePressurePa))})));
 },180000);
 it("rejects invalid mixture, CFL, geometry and unknown inputs",async()=>{
  await expect(e.solveCompressibleCavityControl({...s,cfl:2})).rejects.toThrow();
  await expect(e.solveCompressibleCavityControl({...s,material:{...material,mixtureSoundMs:0}})).rejects.toThrow();
  await expect(e.solveCompressibleCavityControl({...s,initialFrontM:.12})).rejects.toThrow();
  await expect(e.solveCompressibleCavityControl({...s,preVoid:.04})).rejects.toThrow();
 });
});
