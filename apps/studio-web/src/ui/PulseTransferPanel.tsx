import {useState} from "react";
import type {FluidDynamicsPort,PulseTransferControl,TractionImpulseReceipt,PulseBeamReceipt,SurfaceTractionDynamicResult,SolidTransientReceipt,Vec3} from "@g3d/core-contracts";
type Receipt={audit:TractionImpulseReceipt;beam?:PulseBeamReceipt;shell?:SurfaceTractionDynamicResult;solid?:SolidTransientReceipt};
const fmt=(v:Vec3)=>v.map(x=>Number(x.toPrecision(6))).join(", ");
/** A source audit is intentionally separate from any structural solve. This UI never infers
 * the support geometry of an imported field or upgrades a synthetic source to CFD evidence. */
export function PulseTransferPanel({engine}:{engine?:FluidDynamicsPort}){
 const [orientation,setOrientation]=useState<1|-1>(1),[originX,setOriginX]=useState(0),[steps,setSteps]=useState(32);
 const [raw,setRaw]=useState(""),[control,setControl]=useState<PulseTransferControl>(),[review,setReview]=useState(false),[busy,setBusy]=useState(false);
 const [receipt,setReceipt]=useState<Receipt>(),[resultKey,setResultKey]=useState(""),[error,setError]=useState("");
 const key=JSON.stringify([raw,review,orientation,originX,steps]),active=receipt&&key===resultKey?receipt:undefined;
 function invalidate(){setControl(undefined);setReview(false);}
 function load(){
  try{if(!engine?.createPulseTransferControl)throw Error("Pulse control is unavailable in this runtime.");
   const c=engine.createPulseTransferControl(orientation,originX,steps);setControl(c);setRaw(JSON.stringify(c.history));setReview(false);setError("");
  }catch(e){setError(String(e))}
 }
 async function run(structural:boolean){
  setBusy(true);setReceipt(undefined);setError("");
  try{
   if(!review||!engine?.auditTractionImpulse)throw Error("Review the signed source history first.");
   const audit=engine.auditTractionImpulse(JSON.parse(raw));
   const result:Receipt={audit};
   if(structural){
    if(!control||!engine.solvePulseBeamControl||!engine.solveSurfaceTractionDynamic||!engine.solveSolidTransient)throw Error("Load the exact synthetic fixture and use an enabled structural runtime.");
    result.beam=engine.solvePulseBeamControl(orientation,steps);
    result.shell=await engine.solveSurfaceTractionDynamic(control.history,control.shellSettings);
    result.solid=await engine.solveSolidTransient(control.solidInput);
   }
   setReceipt(result);setResultKey(key);
  }catch(e){setError(String(e))}finally{setBusy(false)}
 }
 return <details aria-label="Signed pressure pulse and impulse transfer" className="border border-slate-700 rounded p-2 space-y-2">
 <summary className="font-bold">Signed pressure pulse and impulse transfer (benchmark)</summary>
 <p>Audit simultaneous full-patch source force, moment and impulse. Built-in triangular pulse is synthetic, not measured cavitation, flashing or slug data. Imported histories are audit-only; no structural model guessed.</p>
 <div className="grid grid-cols-2 gap-2">
 <label>Face orientation<select aria-label="Pulse face orientation" className="bg-slate-950" disabled={busy} value={orientation} onChange={e=>{setOrientation(Number(e.target.value) as 1|-1);invalidate()}}><option value={1}>+Y</option><option value={-1}>−Y</option></select></label>
 <label>Moment origin X (m)<select aria-label="Pulse origin X" className="bg-slate-950" disabled={busy} value={originX} onChange={e=>{setOriginX(Number(e.target.value));invalidate()}}><option value="0">0</option><option value="0.1">0.10</option></select></label>
 <label>Pulse intervals<select aria-label="Pulse intervals" className="bg-slate-950" disabled={busy} value={steps} onChange={e=>{setSteps(Number(e.target.value));invalidate()}}>{[16,32,64,128].map(n=><option key={n}>{n}</option>)}</select></label>
 <button type="button" disabled={busy} onClick={load} className="bg-sky-800 rounded">Load 1 kPa triangular control</button>
 </div>
 <label>Import full-patch source history<input aria-label="Import pulse source history" type="file" accept=".json" disabled={busy} onChange={async e=>{const f=e.target.files?.[0];if(f){if(f.size>30e6){setError("History exceeds 30 MB");return}setRaw(await f.text());invalidate()}}}/></label>
 <textarea aria-label="Pulse source JSON" rows={2} disabled={busy} className="block w-full bg-slate-950" value={raw} onChange={e=>{setRaw(e.target.value);invalidate()}}/>
 <label className="block"><input type="checkbox" checked={review} disabled={busy} onChange={e=>setReview(e.target.checked)}/> Reviewed pressure basis, face orientation, common frame, time and complete patch.</label>
 <div className="flex flex-wrap gap-2"><button type="button" disabled={!review||busy} className="rounded bg-sky-800 p-2" onClick={()=>void run(false)}>Audit signed impulse</button>
 <button type="button" disabled={!control||!review||busy} className="rounded bg-sky-800 p-2" onClick={()=>void run(true)}>{busy?"Running…":"Solve beam, shell and Tet10 coupon"}</button></div>
 {error&&<p role="alert">{error}</p>}{receipt&&!active&&<p>Prior pulse receipt stale.</p>}
 {active&&<div><strong>{active.audit.status}</strong>
 <p>Force impulse (N·s): <output aria-label="Pulse signed force impulse">{fmt(active.audit.targetImpulseNs)}</output></p>
 <p>Moment impulse (N·m·s): <output aria-label="Pulse signed moment impulse">{fmt(active.audit.targetMomentImpulseNms)}</output></p>
 <p>{active.audit.samples.length} synchronized samples. Max force/moment/virtual work residual: {Math.max(active.audit.maxForceResidualRelative,active.audit.maxMomentResidualRelative,active.audit.maxVirtualWorkResidualRelative).toExponential(3)}</p>
 {active.beam&&active.shell&&active.solid&&<div><p>Three distinct linear FEA idealizations — not an equivalence claim. No physical damping, prestress, fatigue or FSI.</p>
 <p>{active.beam.method}: {active.beam.points.length} samples, signed tip Y (m): {active.beam.points.at(-1)!.tipYDisplacementM.toExponential(5)}</p>
 <p>{active.shell.method}: {active.shell.points.length} samples, signed final gauge top stress (MPa): {(active.shell.points.at(-1)!.gauge_top_pa[0][0]/1e6).toExponential(5)}</p>
 <p>{active.solid.method}: {active.solid.points.length} samples, signed final gauge Sxx (MPa): {(active.solid.points.at(-1)!.signed_gauge_stress_pa[0][0])/1e6}</p>
 </div>}
 <button type="button" onClick={()=>{const u=URL.createObjectURL(new Blob([JSON.stringify(active)],{type:"application/json"}));const a=document.createElement("a");a.href=u;a.download="signed-pressure-pulse-receipt.json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}}>Download pulse transfer receipt</button>
 </div>}
 </details>;
}
