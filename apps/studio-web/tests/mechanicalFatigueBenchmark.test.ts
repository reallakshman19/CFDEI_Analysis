import {describe,it,expect} from "vitest";
import {CoherentPipeStressClient,DynamicsCheckEngine} from "@g3d/solver-fea";
import {MECHANICAL_MESHES,PHASES,runMechanical,compareHarmonic,mechanicalScreen,handFatigue} from "../src/ui/piping/mechanicalFatigueBenchmark";
const beam=new CoherentPipeStressClient(),dyn=new DynamicsCheckEngine();
describe("Independent phase-sensitive mechanical and fatigue source",()=>{
 it("separates analytical static screen and hand history",()=>{expect(mechanicalScreen().passed).toBe(true);expect(handFatigue(dyn).passed).toBe(true);});
 it("replays nine fresh harmonic solves and 18 fixed-fiber fatigue histories",()=>{
  const ranges=[[0,73.8116979343],[52.1927521402,52.1927521402],[73.8116979343,0]];
  for(const [i,phase] of PHASES.entries())for(const mesh of MECHANICAL_MESHES){
   const r=runMechanical(beam,dyn,phase,mesh);
   console.log(phase,mesh,r.fibers.map(f=>[f.range,f.errorPct,f.fatigue.totalDamage,f.cycles,f.passed]));
   expect(r.passed).toBe(true);
   r.fibers.forEach((f,j)=>{expect(Math.abs(f.range-ranges[i][j])).toBeLessThan(.3691);expect(Math.abs(f.fatigue.totalDamage-(ranges[i][j]/100)**3/1e6)).toBeLessThan(6.1e-9);expect(f.spec.blocks[0].samples[64].stressMpa).toBe(f.spec.blocks[0].samples[0].stressMpa);});
   expect(()=>compareHarmonic((phase+90)%180===phase?180:((phase+90)%180),mesh,r.receipt)).toThrow();
   expect(()=>compareHarmonic(phase,mesh,{...r.receipt,result:{...r.receipt.result,sourceMemberId:"wrong"}})).toThrow();
   const flipped={...r.receipt,result:{...r.receipt.result,rootBendingSurfaceStressRealPa:r.receipt.result.rootBendingSurfaceStressRealPa.map(v=>-v) as [number,number,number]}};
   if(phase!==90)expect(compareHarmonic(phase,mesh,flipped).every(f=>f.passed)).toBe(false);
  }
 });
});
