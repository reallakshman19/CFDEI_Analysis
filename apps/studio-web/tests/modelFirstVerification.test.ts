import {expect,it} from "vitest";
import {Color,Raycaster,Vector3} from "three";
import {pickInstance,spanBatch} from "../../../packages/viewport-gpu/src/installedGraphic";
import {serviceSteps} from "../src/ui/piping/supportSweep";
import {verifyCoordinates} from "../src/ui/piping/independentStations";
import type {Tee} from "../src/ui/piping/toeDistance";
import {cylinderGauge} from "../../../packages/solver-fea/src/teeCylinder";
import type {Corner} from "../../../packages/solver-fea/src/teeCylinder";

it("groups exact straight display runs without joining changes in size, direction or band",()=>{
 const a=spanBatch(6,true),b=spanBatch(6),red=new Color("red"),green=new Color("green");
 for(const group of [a,b]){
   group.add([0,0,0],[1,0,0],.1,"a",green);
   group.add([1,0,0],[2,0,0],.1,"b",green);
   group.add([2,0,0],[3,0,0],.1,"c",red);
   group.add([3,0,0],[4,0,0],.2,"d",red);
   group.add([4,0,0],[4,1,0],.2,"e",red);
   group.add([4,1,0],[4,0,0],.2,"f",red);
   group.finish();
 }
 expect(a.mesh.count).toBe(5);expect(a.lines.geometry.attributes.position.count).toBe(10);
 expect(b.mesh.count).toBe(6);
 b.mesh.visible=false;
 for(const [i,id] of ["a","b","c","d"].entries()){
   const ray=new Raycaster(new Vector3(i+.5,0,2),new Vector3(0,0,-1));
   expect(pickInstance(ray.intersectObject(b.mesh)[0])?.id).toBe(id);
 }
});
it("retains repeated load positions and reversals in user order",()=>{
 const settings={servicePath:"sweep",thrust:"closed",temperatures:"0",pressures:"0,1,2",
   sequencePort:"port",sequence:"0,0,0\n0,-1,2\n0,1,-2\n0,0,0",sequenceFactors:"1,2"};
 const steps=serviceSteps(settings);
 expect(steps).toHaveLength(24);expect(steps[5].point?.forceN).toEqual([0,-2,4]);
 expect(steps[6].point?.forceN).toEqual([0,2,-4]);
 for(const sequence of ["0,0,0","0,0,0\n1,2","0,0,0\n1,,3","0,0,0\nNaN,0,0"])
   expect(()=>serviceSteps({...settings,sequence})).toThrow();
});
it("binds station locations by physical position instead of a node number",()=>{
 const deck:Tee["deck"]={mesh:{headerOdMm:210,headerWallMm:10,branchOdMm:86,branchWallMm:6,
   headerLengthM:1,branchLengthM:.5},internalPressurePa:1e6,branchMomentNm:[0,0,0],youngsModulusPa:2e11,poissonsRatio:.3,densityKgM3:7850};
 const s={angle:0,side:"header" as const,positionsM:[[.044,.1,0],[.05,.1,0]],rawMPa:[1,2]};
 expect(()=>verifyCoordinates(deck,s)).not.toThrow();
 expect(()=>verifyCoordinates(deck,{...s,angle:45})).toThrow();
 expect(()=>verifyCoordinates(deck,{...s,side:"branch"})).toThrow();
 expect(()=>verifyCoordinates(deck,{...s,positionsM:s.positionsM.slice().reverse()})).toThrow();
});

it("rotates tensor shear, averages by area and preserves the signed range",()=>{
 const req:Tee["deck"]={mesh:{headerOdMm:2020,headerWallMm:20,branchOdMm:86,branchWallMm:6,
   headerLengthM:10,branchLengthM:.5},internalPressurePa:1e6,branchMomentNm:[0,0,0],youngsModulusPa:2e11,poissonsRatio:.3,densityKgM3:7850};
 const a:Corner={area:3,twist:0,approach:false,axes:[[1,0,0],[0,0,-1],[0,1,0]],membrane:[6,2,-4],bending:[1,2,3]};
 const b:Corner={...a,area:1,axes:[[0,0,-1],[-1,0,0],[0,1,0]]};
 const g=cylinderGauge("header",[2,1,0],[{...a,approach:true},b,a,b],req);
 expect(g.outer.corner).toEqual([7,4,-1]);
 const hoop:Corner={...a,membrane:[0,10,0],bending:[0,0,0]};
 const h=cylinderGauge("header",[2,1,0],[{...hoop,approach:true},hoop,hoop,hoop],req);
 expect(h.outer.curved[1]).toBeCloseTo(10-10*.01/(1.01*.91),10);
 expect(h.inner.curved[1]).toBeCloseTo(10+10*.01/(.99*.91),10);
 expect(h.outer.curved[0]).toBeCloseTo(-3*.01/(1.01*.91),10);
 expect(g.membrane.mean).toEqual([5,3,-2]);
 expect(g.outer.equal).toEqual([5.5,5.5,0]);
 expect(g.outer.mean).toEqual([6.25,4.75,-.5]);
 expect(g.inner.mean).toEqual([3.75,1.25,-3.5]);
 expect(g.outer.min[2]).toBe(-1);expect(g.outer.max[2]).toBe(1);
 expect(()=>cylinderGauge("header",[2,1,0],[a,b],req)).toThrow();
 expect(()=>cylinderGauge("header",[2,-1,0],[{...a,approach:true},b,a,b],req)).toThrow();
});
