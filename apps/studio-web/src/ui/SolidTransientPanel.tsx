import {useState} from "react";
import type {FluidDynamicsPort,SolidTransientInput,SolidTransientReceipt} from "@g3d/core-contracts";
export function SolidTransientPanel({engine}:{engine?:FluidDynamicsPort}){
 const [raw,setRaw]=useState(""),[review,setReview]=useState(false),[pending,setPending]=useState(false),[err,setErr]=useState(""),[r,setR]=useState<SolidTransientReceipt>(),[key,setKey]=useState(""),[index,setIndex]=useState(0);
 const active=r&&key===raw&&review?r:undefined;
 async function run(){setPending(true);setR(undefined);setErr("");try{if(!review||!engine?.solveSolidTransient)throw Error("Review input and use exact candidate runtime");const input=JSON.parse(raw) as SolidTransientInput;setR(await engine.solveSolidTransient({...input,reviewConfirmed:true}));setKey(raw);setIndex(0)}catch(e){setErr(String(e))}finally{setPending(false)}}
 function download(){if(!active)return;const u=URL.createObjectURL(new Blob([JSON.stringify(active)],{type:"application/json"}));const a=document.createElement("a");a.href=u;a.download="solid-transient-receipt.json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
 const values=active?.points.map(p=>p.signed_gauge_stress_pa[index][0]/1e6)??[],max=Math.max(1e-20,...values.map(Math.abs));
 return <details aria-label="Direct Tet10 physical weld transient" className="border border-slate-700 rounded p-2"><summary className="font-bold">Direct solid weld transient (Tet10 FEA)</summary>
 <p>Separate bounded fully fixed 3D solid model, exterior Tri6 resultant, zero initial state, explicit Rayleigh damping and actual signed tensor gauges. No fatigue class, life or sharp toe peak approval.</p>
 <label>Import reviewed solid setup<input type="file" accept=".json" aria-label="Import reviewed solid transient setup" onChange={async e=>{const f=e.target.files?.[0];if(f){if(f.size>20e6){setErr("Setup exceeds 20 MB");return}setRaw(await f.text());setReview(false)}}}/></label>
 <textarea aria-label="Solid transient input JSON" rows={3} className="block w-full bg-slate-950" value={raw} onChange={e=>{setRaw(e.target.value);setReview(false)}}/>
 <label className="block"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/> Reviewed mesh identity, fixed nodes, load history and signed physical gauges</label>
 <button type="button" className="bg-sky-800 p-2 rounded" disabled={!review||pending} onClick={()=>void run()}>{pending?"Solving solid transient…":"Solve direct Tet10 transient"}</button>
 {err&&<p role="alert">{err}</p>}{r&&!active&&<p>Prior solid result stale.</p>}
 {active&&<div><strong>{active.status}</strong><p>{active.points.length} samples · mass {active.mass_kg.toPrecision(5)} kg · max residual {Math.max(...active.points.map(p=>p.relative_residual)).toExponential(3)}</p>
 <label>Gauge node<select aria-label="Solid signed gauge" value={index} onChange={e=>setIndex(Number(e.target.value))}>{active.input.config.gauge_nodes.map((g,i)=><option key={i} value={i}>{g} (global Sxx)</option>)}</select></label>
 <svg role="img" aria-label="Signed solid gauge history" viewBox="0 0 320 110" className="w-full max-h-32 bg-slate-950"><line x1="10" y1="55" x2="310" y2="55" stroke="#64748b"/><polyline fill="none" stroke="#fbbf24" strokeWidth="2" points={values.map((v,i)=>`${10+300*i/Math.max(1,values.length-1)},${55-48*v/max}`).join(" ")}/></svg><p>Range {Math.min(...values).toPrecision(5)} to {Math.max(...values).toPrecision(5)} MPa</p>
 <button type="button" onClick={download}>Download signed solid transient receipt</button></div>}</details>;
}
