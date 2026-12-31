import {useState} from "react";
import type {CompressibleCavityControlReceipt,CompressibleCavityControlSpec,FluidDynamicsPort} from "@g3d/core-contracts";
const material={liquidDensityKgM3:998,vaporDensityKgM3:.025,vaporPressurePa:3670,liquidSoundMs:1480,mixtureSoundMs:3};
const controls:Record<"front"|"radial",CompressibleCavityControlSpec>={
 front:{kind:"PLANAR_FRONT",material,lengthM:.4,initialFrontM:.1,preVoid:.68,postVoid:.05,cells:160,cfl:.3},
 radial:{kind:"RADIAL_CAVITY",material,initialRadiusM:.001,ambientPressurePa:101325,cellsPerRadius:8,cfl:.3},
};
export function CompressibleCavityControlPanel({engine}:{engine?:FluidDynamicsPort}){
 const [raw,setRaw]=useState(""),[review,setReview]=useState(false),[result,setResult]=useState<CompressibleCavityControlReceipt>();
 const [key,setKey]=useState(""),[busy,setBusy]=useState(false),[err,setErr]=useState("");
 const current=JSON.stringify({raw,review}),active=key===current?result:undefined;
 function load(kind:"front"|"radial"){setRaw(JSON.stringify(controls[kind],null,2));setReview(false);setErr("");}
 async function run(){
  setBusy(true);setResult(undefined);setErr("");
  try{
   if(!review||!engine?.solveCompressibleCavityControl)throw Error("Review the bounded symmetry case, pressure basis and explicit material closure.");
   setResult(await engine.solveCompressibleCavityControl(JSON.parse(raw)));setKey(current);
  }catch(e){setErr(String(e));}finally{setBusy(false);}
 }
 const history=active?.history??[],dt=history.at(-1)?.timeS??1;
 const lo=Math.min(...history.flatMap(h=>h.absolutePressurePa)),hi=Math.max(...history.flatMap(h=>h.absolutePressurePa));
 return <section aria-label="Compressible cavity control" className="space-y-2 rounded border border-slate-700 p-3 md:col-span-12">
  <h3 className="font-bold text-sky-200">Compressible cavitation collapse · CA-G02 prototype</h3>
  <p>Actual conservative barotropic finite-volume symmetry controls. Absolute Pa; local probes only. No general 3D venturi, measured collapse pressure trace, thermal flashing, wall force or erosion qualification.</p>
  <div className="flex flex-wrap gap-2">
   <button type="button" disabled={busy} className="rounded bg-slate-700 p-2" onClick={()=>load("front")}>Load planar RH front control</button>
   <button type="button" disabled={busy} className="rounded bg-slate-700 p-2" onClick={()=>load("radial")}>Load radial implosion control</button>
  </div>
  <label>Explicit synthetic compressible control JSON<textarea aria-label="Compressible cavity input JSON" rows={7} value={raw} disabled={busy} onChange={e=>{setRaw(e.target.value);setReview(false);}} className="block w-full bg-slate-950 p-1"/></label>
  <label className="block"><input type="checkbox" checked={review} disabled={busy} onChange={e=>setReview(e.target.checked)}/> Reviewed symmetry, thermodynamic limitations and pressure in absolute Pa; this does not represent my piping network.</label>
  <button type="button" disabled={busy} onClick={run} className="rounded bg-sky-800 p-2">{busy?"Solving compressible FV…":"Solve compressible FV control"}</button>
  {err&&<p role="alert">{err}</p>}{result&&!active&&<p>Result stale: input edited or review withdrawn.</p>}
  {active&&<div className="space-y-1">
   <strong>{active.status}</strong><p>{active.cells} FV cells · {active.steps} steps · CFL {active.maxCFL.toFixed(3)}.</p>
   <p>Mass closure {active.massClosureRelative.toExponential(2)}; momentum closure {active.momentumClosureRelative.toExponential(2)} (fraction).</p>
   <p>{active.reference.method}: {active.reference.quantity}</p>
   <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr><th>Reference</th><th>Computed</th><th>Difference (%)</th></tr></thead>
    <tbody>{active.reference.expected.map((v,i)=><tr key={i}><td>{v.toPrecision(6)}</td><td>{active.reference.calculated[i].toPrecision(6)}</td><td>{active.reference.errorPct[i].toPrecision(5)}</td></tr>)}</tbody></table></div>
   <svg role="img" aria-label="Calculated absolute pressure histories at local probes" viewBox="0 0 330 145" className="w-full max-h-52 bg-slate-950">
    <text x="5" y="12" fill="white" fontSize="8">{hi.toPrecision(5)} Pa abs</text><text x="5" y="140" fill="white" fontSize="8">{lo.toPrecision(5)} Pa abs</text>
    {active.probesM.map((_,j)=><polyline key={j} fill="none" stroke={j?"#fbbf24":"#38bdf8"} points={history.map(h=>`${30+290*h.timeS/dt},${130-110*(h.absolutePressurePa[j]-lo)/Math.max(1e-8,hi-lo)}`).join(" ")}/>)}
   </svg>
   <p>Probe coordinates (m): {active.probesM.join(", ")}. Local calculated pressure history, not integrated wall force.</p>
   <ul className="text-amber-200 list-disc pl-4">{active.limitations.map(x=><li key={x}>{x}</li>)}</ul>
   <a download="compressible-cavity-control.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(active,null,2))}>Download signed-basis cavity control receipt</a>
  </div>}
 </section>;
}
