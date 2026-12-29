import {useState} from "react";
import type {FluidDynamicsPort,ReviewedForceHistorySpec,ReviewedForceSpectrumResult} from "@g3d/core-contracts";
export function ReviewedForceSpectrumPanel({engine}:{engine?:FluidDynamicsPort}){
 const [data,setData]=useState({sourceId:"",frameId:"",pointOrPatchId:"",segmentSamples:"",overlapSamples:"",csv:""});
 const [review,setReview]=useState(false),[result,setResult]=useState<ReviewedForceSpectrumResult>(),[key,setKey]=useState(""),[error,setError]=useState("");
 const current=JSON.stringify({data,review}),active=key===current?result:undefined;
 const fields=[["sourceId","Force source ID / version"],["frameId","Reviewed coordinate frame"],["pointOrPatchId","Exact source point / patch ID"],["segmentSamples","Segment samples (power of 2)"],["overlapSamples","Overlap samples (0 or half)"]] as const;
 function load(){setData({sourceId:"Synthetic phased forces, not CFD",frameId:"global XYZ",pointOrPatchId:"synthetic patch",segmentSamples:"128",overlapSamples:"64",
  csv:Array.from({length:256},(_,i)=>[i/128,5+2*Math.cos(2*Math.PI*8*i/128),3*Math.sin(2*Math.PI*8*i/128),4*(-1)**i].join(",")).join("\n")});setReview(false);}
 function run(){setResult(undefined);setError("");try{
  if(!engine?.solveReviewedForceSpectrum||Object.values(data).some(v=>!v.trim()))throw Error("Enter every reviewed source input.");
  const spec:ReviewedForceHistorySpec={sourceId:data.sourceId,frameId:data.frameId,pointOrPatchId:data.pointOrPatchId,
   antiAliasAndFullRecordReviewed:review,segmentSamples:Number(data.segmentSamples),overlapSamples:Number(data.overlapSamples),
   samples:data.csv.trim().split(/\r?\n/).map(line=>{const v=line.split(",");if(v.length!==4||v.some(x=>!x.trim()||!Number.isFinite(Number(x))))throw Error("Use time_s,Fx_N,Fy_N,Fz_N numeric rows.");return {timeS:Number(v[0]),forceN:v.slice(1).map(Number) as [number,number,number]};})};
  setResult(engine.solveReviewedForceSpectrum(spec));setKey(current);
 }catch(e){setError(String(e));}}
 const max=active?Math.max(1e-30,...active.bins.flatMap(b=>b.autoN2Hz)):1;
 return <section aria-label="Reviewed synchronous force spectrum" className="space-y-3 rounded border border-slate-700 p-3 md:col-span-12">
  <h3 className="font-bold">Signed force source spectrum · FIT/FIV candidate</h3>
  <p>One-sided Hann/Welch power normalization, simultaneous XYZ cross-spectra, no resampling or truncated tails. Source power, not stress PSD or structural/EI qualification. Sampling adequacy must be independently reviewed.</p>
  <button type="button" className="rounded bg-slate-700 p-1" onClick={load}>Load synthetic phased-force benchmark</button>
  <div className="grid grid-cols-2 gap-2">{fields.map(([k,l])=><label key={k}>{l}<input aria-label={l} value={data[k]} onChange={e=>setData({...data,[k]:e.target.value})} className="block w-full bg-slate-950 p-1"/></label>)}</div>
  <label>time_s,Fx_N,Fy_N,Fz_N<textarea aria-label="Signed XYZ force CSV" value={data.csv} rows={5} onChange={e=>setData({...data,csv:e.target.value})} className="block w-full bg-slate-950 p-1"/></label>
  <label className="block">Import exact signed force CSV<input aria-label="Import reviewed signed force CSV" type="file" accept=".csv,.txt" onChange={async e=>{const f=e.target.files?.[0];if(f){const csv=await f.text();setData(v=>({...v,csv}));setReview(false);}}}/></label>
  <label className="block"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/> Reviewed full, synchronized record; known time clock, SI force sign/frame and anti-alias bandwidth.</label>
  <button type="button" className="rounded bg-sky-800 px-3 py-1" onClick={run}>Compute reviewed force spectrum</button>
  {error&&<p role="alert">{error}</p>}{result&&!active&&<p>Result stale: source edited.</p>}
  {active&&<div><strong>{active.status}</strong><p>{active.segmentCount} segments · Δf {active.frequencyResolutionHz.toPrecision(5)} Hz · integrated N² ({active.integratedAutoPsdN2.map(x=>x.toPrecision(6)).join(", ")}) · Parseval {active.relativeParsevalError.toExponential(2)}</p>
   <svg viewBox="0 0 320 100" role="img" aria-label="Three signed force auto spectra" className="w-full max-h-32 bg-slate-950">
    {["#f87171","#34d399","#60a5fa"].map((color,k)=><polyline key={k} stroke={color} fill="none" points={active.bins.map((b,i)=>`${10+300*i/(active.bins.length-1)},${90-80*b.autoN2Hz[k]/max}`).join(" ")}/>)}
   </svg><p>X red · Y green · Z blue; full complex cross-spectra and coherence in source receipt.</p>
   <a download="reviewed-force-spectrum.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(active,null,2))}>Download force spectrum receipt</a></div>}
 </section>;
}
