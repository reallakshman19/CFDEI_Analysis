import {LbmD3Q19CpuEngine} from "@g3d/solver-cfd-lbm";
import type {LbmPreviewSpec,LbmSliceFrame} from "@g3d/core-contracts";

/** Separate CPU instance. Never mutate the active CFD preview in the main workspace. */
self.onmessage=(e:MessageEvent<{deck:LbmPreviewSpec;steps:number;stride:number}>)=>{
  const {deck,steps,stride}=e.data;
  const engine=new LbmD3Q19CpuEngine();
  engine.reset(deck);
  const frames:LbmSliceFrame[]=[];
  for(let i=0;i<steps;){
    const n=Math.min(steps-i,stride,200);
    const f=engine.step(n);
    i+=n;
    if(!f.stable)throw Error("Unstable channel solution at step "+i);
    frames.push(f);
  }
  self.postMessage(frames);
};
