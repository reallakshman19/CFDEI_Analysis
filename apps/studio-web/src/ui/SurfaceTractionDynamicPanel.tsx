import {PulseTransferPanel} from "./PulseTransferPanel";
import {WetStraightPipeModalControl} from "./WetStraightPipeModalControl";
import {SolidTransientPanel} from "./SolidTransientPanel";
import {DynamicFatigueQualificationPanel} from "./DynamicFatigueQualificationPanel";
import {useState} from "react";
import type {FluidDynamicsPort,SurfaceTractionHistory,SurfaceTractionDynamicSettings,SurfaceTractionDynamicResult} from "@g3d/core-contracts";
export function SurfaceTractionDynamicPanel({engine}:{engine?:FluidDynamicsPort}){
 const [raw,setRaw]=useState(""),[settings,setSettings]=useState(""),[review,setReview]=useState(false),[busy,setBusy]=useState(false),[err,setErr]=useState(""),[result,setResult]=useState<SurfaceTractionDynamicResult>(),[key,setKey]=useState("");
 const current=JSON.stringify([raw,settings,review]),active=current===key?result:undefined;
 async function run(){setBusy(true);setErr("");setResult(undefined);try{
  if(!review||!engine?.solveSurfaceTractionDynamic)throw Error("Review actual simultaneous source and physical model first.");
  const h:SurfaceTractionHistory=JSON.parse(raw),s:SurfaceTractionDynamicSettings=JSON.parse(settings);
  const r=await engine.solveSurfaceTractionDynamic(h,{...s,reviewConfirmed:true,shell:{...s.shell,reviewConfirmed:true}});setResult(r);setKey(current);
 }catch(e){setErr(String(e))}finally{setBusy(false)}}
 const plot=active?.points.map((p,i)=>[i,p.gauge_top_pa[0][0]/1e6])??[],mx=Math.max(1e-20,...plot.map(p=>Math.abs(p[1])));
 return <section aria-label="Coherent distributed transient shell" className="space-y-2 border border-slate-700 rounded p-3">
 <h3 className="font-bold">Coherent CFD traction history → 3D shell transient</h3>
 <p>Direct MITC4 / Newmark FEA, consistent structural mass and explicit Rayleigh damping. First observed load is a static equilibrium, not zero-state startup. All simultaneous face vectors are conserved; piecewise linear load interpolation, no invented phase or frequency content. Unrefined mesh up to 2,000 nodes; no fatigue verdict.</p>
 <label>Import source history JSON<input aria-label="Import coherent traction history" type="file" accept=".json" onChange={async e=>{const f=e.target.files?.[0];if(f){if(f.size>30e6){setErr("History exceeds 30 MB review bound");return}setRaw(await f.text());setReview(false)}}}/></label>
 <textarea aria-label="Coherent traction history JSON" value={raw} rows={3} className="block w-full bg-slate-950 p-1" onChange={e=>{setRaw(e.target.value);setReview(false)}}/>
 <label>Import transient structural settings<input aria-label="Import transient structural settings" type="file" accept=".json" onChange={async e=>{const f=e.target.files?.[0];if(f){setSettings(await f.text());setReview(false)}}}/></label>
 <textarea aria-label="Transient structural settings JSON" value={settings} rows={4} className="block w-full bg-slate-950 p-1" onChange={e=>{setSettings(e.target.value);setReview(false)}}/>
 <label className="block"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/> Reviewed synchronous full-patch source, initial static equilibrium, material, clamps, gauge node IDs, damping and time step.</label>
 <button className="rounded bg-sky-800 p-2" type="button" disabled={busy} onClick={()=>void run()}>{busy?"Solving coherent history…":"Solve coherent transient shell"}</button>
 {err&&<p role="alert">{err}</p>}{result&&!active&&<p>History or settings changed; prior result stale.</p>}
 {active&&<div><strong>{active.status}</strong><p>{active.points.length} response samples · source interval {active.sourceDtS} s · integration step {active.sourceDtS/active.settings.substeps} s · max residual {Math.max(...active.points.map(p=>p.relative_equation_residual)).toExponential(3)}</p>
 <p>First gauge {active.settings.gaugeNodeIds[0]}: signed top surface t1 (MPa), not von Mises. Other gauges and bottom tensors in receipt.</p>
 <svg role="img" aria-label="Signed transient shell stress history" viewBox="0 0 320 110" className="w-full max-h-32 bg-slate-950"><line x1="10" y1="55" x2="310" y2="55" stroke="#64748b"/><polyline fill="none" stroke="#38bdf8" strokeWidth="2" points={plot.map(p=>`${10+300*p[0]/Math.max(1,plot.length-1)},${55-48*p[1]/mx}`).join(" ")}/></svg>
 <p>Range {Math.min(...plot.map(p=>p[1])).toPrecision(4)} to {Math.max(...plot.map(p=>p[1])).toPrecision(4)} MPa (signed).</p>
 <button type="button" className="text-sky-300 underline" onClick={()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(active)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="coherent-transient-response.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}}>Download coherent transient receipt</button>
 <DynamicFatigueQualificationPanel key={key} receipt={active} engine={engine}/>
 </div>}
 <PulseTransferPanel engine={engine}/>
 <WetStraightPipeModalControl engine={engine}/>
 <SolidTransientPanel engine={engine}/>
 </section>;
}
