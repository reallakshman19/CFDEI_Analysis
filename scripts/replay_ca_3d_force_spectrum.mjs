import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {solveReviewedForceSpectrum} from "../packages/solver-fea/src/reviewedForceSpectrum.ts";
const root=resolve(process.argv[2]);
const results=JSON.parse(readFileSync(resolve(root,"3d-boundary-force-comparison.json"),"utf8"));
const name="transient_bodyfit_rans",folder=resolve(root,name);
assert.equal(results.find(r=>r.case===name)?.status,"WITHIN_CONTROL_VOLUME");
const samples=readFileSync(resolve(folder,"wall_force_history_N.csv"),"utf8").trim().split(/\r?\n/).map(line=>{
 const [timeS,...forceN]=line.split(",").map(Number);return {timeS,forceN};
});
const n=samples.length;assert.equal(n,128);
const spec={sourceId:"Actual OpenFOAM v2512 3D URANS startup; nonstationary, no turbulence qualification",frameId:"Global model XYZ; signed fluid force on pipe wall",pointOrPatchId:"pipeInterior_pipeWall",
 antiAliasAndFullRecordReviewed:true,segmentSamples:n,overlapSamples:0,samples};
const actual=solveReviewedForceSpectrum(spec),mean=[0,1,2].map(j=>samples.reduce((s,p)=>s+p.forceN[j]/n,0));
const window=samples.map((_,i)=>0.5*(1-Math.cos(2*Math.PI*i/n))),w2=window.reduce((s,w)=>s+w*w,0);
const direct=actual.bins.map((b,k)=>{
 const v=[0,1,2].map(j=>{let re=0,im=0;for(let i=0;i<n;i++){const y=window[i]*(samples[i].forceN[j]-mean[j]),a=2*Math.PI*k*i/n;re+=y*Math.cos(a);im-=y*Math.sin(a);}return [re,im];});
 const scale=(k===0||k===n/2?1:2)/(actual.sampleRateHz*w2);
 const pairs=[[0,1],[0,2],[1,2]];
 return {autoN2Hz:v.map(([r,i])=>scale*(r*r+i*i)),crossRealN2Hz:pairs.map(([a,b])=>scale*(v[a][0]*v[b][0]+v[a][1]*v[b][1])),crossImagN2Hz:pairs.map(([a,b])=>scale*(v[a][1]*v[b][0]-v[a][0]*v[b][1]))};
});
let maxError=0;
for(const field of ["autoN2Hz","crossRealN2Hz","crossImagN2Hz"])for(let j=0;j<3;j++){
 const peak=Math.max(1e-40,...direct.map(b=>Math.abs(b[field][j])));
 for(let k=0;k<direct.length;k++){const error=Math.abs(direct[k][field][j]-actual.bins[k][field][j])/peak;maxError=Math.max(maxError,error);assert(error<1e-10);}
}
writeFileSync(resolve(folder,"force_spectrum_receipt.json"),JSON.stringify(actual,null,2));
writeFileSync(resolve(folder,"independent-force-spectrum-reference.json"),JSON.stringify({maxError,sampleCount:n,frequencyBins:direct.length,frequencyResolutionHz:actual.frequencyResolutionHz,integratedAutoPsdN2:actual.integratedAutoPsdN2,scope:"Signed nonstationary startup spectrum processing only; first-step transient retained; no stationary PSD claim"},null,2));
console.log("Actual 3D URANS force spectrum direct DFT max scaled error",maxError);
