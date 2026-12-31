import {describe,it,expect} from "vitest";
import {FluidDynamicsEngine} from "@g3d/solver-fea";
const engine=new FluidDynamicsEngine();
const spec={sourceId:"synthetic phasors",frameId:"global XYZ",pointOrPatchId:"reviewed patch",antiAliasAndFullRecordReviewed:true,segmentSamples:128,overlapSamples:64,
 samples:Array.from({length:256},(_,i)=>({timeS:i/128,forceN:[5+2*Math.cos(2*Math.PI*8*i/128),3*Math.sin(2*Math.PI*8*i/128),4*(-1)**i] as [number,number,number]}))};
describe("CA-EI02 one-sided coherent PSD with true window normalization",()=>{
 it("sine pair energies, cross phase, Nyquist energy and complete Welch segments",()=>{
  const r=engine.solveReviewedForceSpectrum(spec);
  expect(r.segmentCount).toBe(3);expect(r.frequencyResolutionHz).toBe(1);
  expect(r.integratedAutoPsdN2[0]).toBeCloseTo(2,10);expect(r.integratedAutoPsdN2[1]).toBeCloseTo(4.5,10);expect(r.integratedAutoPsdN2[2]).toBeCloseTo(16,10);
  expect(r.bins[8].crossRealN2Hz[0]).toBeCloseTo(0,10);
  expect(r.bins[8].crossImagN2Hz[0]).toBeCloseTo(2,10);expect(r.bins[8].coherence[0]).toBeCloseTo(1,10);
  expect(r.bins[64].autoN2Hz[2]).toBeCloseTo(16*2/3,10);
  expect(r.relativeParsevalError).toBeLessThan(1e-12);
 });
 it("independently compares broadband DFT per bin with exact energy normalization",()=>{
  const samples=Array.from({length:64},(_,i)=>({timeS:i/100,forceN:[Math.sin(i*i),Math.cos(i*1.7),Math.sin(i*2.2)] as [number,number,number]}));
  const a=engine.solveReviewedForceSpectrum({...spec,segmentSamples:64,overlapSamples:0,samples});
  const mean=samples.reduce((s,p)=>s+p.forceN[0],0)/64;
  const w=Array.from({length:64},(_,i)=>(1-Math.cos(2*Math.PI*i/64))/2),norm=100*w.reduce((s,v)=>s+v*v,0);
  for(const b of a.bins){const f=b.frequencyHz;let re=0,im=0;samples.forEach((p,i)=>{const y=(p.forceN[0]-mean)*w[i],angle=2*Math.PI*f*p.timeS;re+=y*Math.cos(angle);im-=y*Math.sin(angle);});
   expect(b.autoN2Hz[0]).toBeCloseTo((f===0||f===50?1:2)*(re*re+im*im)/norm,10);}
 });
 it("rejects missing source review, incomplete partition, nonuniform and duplicate time",()=>{
  expect(()=>engine.solveReviewedForceSpectrum({...spec,antiAliasAndFullRecordReviewed:false})).toThrow();
  expect(()=>engine.solveReviewedForceSpectrum({...spec,samples:spec.samples.slice(0,-1)})).toThrow();
  const samples=spec.samples.map(p=>({...p}));samples[3].timeS+=.001;
  expect(()=>engine.solveReviewedForceSpectrum({...spec,samples})).toThrow();
 });
});
