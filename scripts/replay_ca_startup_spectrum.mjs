import assert from "node:assert/strict";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {solveReviewedForceSpectrum} from "../packages/solver-fea/src/reviewedForceSpectrum.ts";
const root=resolve(process.argv[2]),cases=readdirSync(root).filter(x=>x.startsWith("startup_couette_")),summary=[];
for(const name of cases){
 const folder=resolve(root,name),r=JSON.parse(readFileSync(resolve(folder,"channel_reference.json"),"utf8"));
 const csv=readFileSync(resolve(folder,"reviewed_force_history_N.csv"),"utf8");
 const samples=csv.trim().split(/\r?\n/).map(line=>{const [timeS,...forceN]=line.split(",").map(Number);return {timeS,forceN};});
 assert.equal(samples.length,r.steps);
 const spec={sourceId:"OpenFOAM v2512 "+name,frameId:"Global channel XYZ (positive X moving wall)",pointOrPatchId:"lower stationary wall",
  antiAliasAndFullRecordReviewed:true,segmentSamples:r.steps,overlapSamples:0,samples};
 const actual=solveReviewedForceSpectrum(spec);
 // Independent, dimensional analytical Fourier diffusion series followed by direct O(N²) one-sided DFT.
 const ref=samples.map(({timeS:t})=>{let v=1;for(let k=1;k<1000;k++)v+=2*(-1)**k*Math.exp(-k*k*Math.PI**2*r.nu*t/r.gapM**2);return v*r.expectedSteadyForceN;});
 const n=r.steps,mean=ref.reduce((s,x)=>s+x/n,0),w=ref.map((_,i)=>(1-Math.cos(2*Math.PI*i/n))/2),norm=w.reduce((s,v)=>s+v*v,0)/r.timeStepS,df=1/(r.timeStepS*n);
 let expectedVariance=0;for(let k=0;k<=n/2;k++){let re=0,im=0;for(let i=0;i<n;i++){const y=(ref[i]-mean)*w[i],angle=2*Math.PI*i*k/n;re+=y*Math.cos(angle);im-=y*Math.sin(angle);}
 expectedVariance+=(k===0||k===n/2?1:2)*(re*re+im*im)/norm*df;}
 const err=100*Math.abs(actual.integratedAutoPsdN2[0]-expectedVariance)/expectedVariance;
 const row={case:name,actualVarianceN2:actual.integratedAutoPsdN2[0],analyticVarianceN2:expectedVariance,varianceErrorPct:err,parseval:actual.relativeParsevalError,
  status:err<=5?"WITHIN":"HOLD_DIFFERENCE",scope:"Transient laminar viscous wall force energy only, not statistically stationary turbulence"};
 summary.push(row);console.log(JSON.stringify(row));writeFileSync(resolve(folder,"force_spectrum_receipt.json"),JSON.stringify(actual,null,2));
}
assert.equal(summary.length,3);writeFileSync(resolve(root,"startup-spectrum-comparison.json"),JSON.stringify(summary,null,2));
