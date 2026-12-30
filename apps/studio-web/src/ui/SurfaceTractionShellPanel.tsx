import {useState} from "react";
import type {FluidDynamicsPort,SurfaceTractionReceipt,SurfaceTractionShellSettings,SurfaceTractionShellResult} from "@g3d/core-contracts";
export function SurfaceTractionShellPanel({engine,receipt}:{engine?:FluidDynamicsPort;receipt:SurfaceTractionReceipt}){
 const [raw,setRaw]=useState(""),[review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[result,setResult]=useState<SurfaceTractionShellResult>(),[key,setKey]=useState("");
 const current=JSON.stringify({raw,review}),active=key===current?result:undefined;
 async function run(){setError("");setResult(undefined);setBusy(true);try{if(!review||!engine?.solveSurfaceTractionShell)throw Error("Review structural midsurface, stiffness, load scope and exact clamped nodes.");
  const settings:SurfaceTractionShellSettings=JSON.parse(raw);const r=await engine.solveSurfaceTractionShell(receipt.source,{...settings,reviewConfirmed:review});setResult(r);setKey(current);
 }catch(e){setError(String(e));}finally{setBusy(false);}}
 const nodes=active?.nodeIds.map((id,i)=>({id,x:active.nodeCoordsM[i*3],y:active.nodeCoordsM[i*3+1],z:active.nodeCoordsM[i*3+2],vm:active.nodalSurfaceVmPa[i]}))??[];
 const xy=nodes.map(n=>[n.x-.5*n.z,n.y+.5*n.z]),xmin=Math.min(...xy.map(p=>p[0])),ymin=Math.min(...xy.map(p=>p[1])),scale=Math.min(280/Math.max(1e-12,Math.max(...xy.map(p=>p[0]))-xmin),100/Math.max(1e-12,Math.max(...xy.map(p=>p[1]))-ymin)),max=Math.max(1e-30,...nodes.map(n=>n.vm));
 return <section aria-label="Reviewed mapped shell solve" className="space-y-2 border-t border-slate-700 pt-2">
  <h4 className="font-semibold">Opt-in static shell response</h4><p>Target nodes must be the physical structural midsurface; enter wall and material, exact clamped node IDs and basis. Same transferred forces and offset couples. Local stress / weld fatigue remains held.</p>
  <label>Import structural settings JSON<input aria-label="Import mapped shell settings JSON" type="file" accept=".json" onChange={async e=>{const f=e.target.files?.[0];if(f){setRaw(await f.text());setReview(false);}}}/></label>
  <label>Settings JSON<textarea aria-label="Mapped shell settings JSON" value={raw} rows={5} onChange={e=>{setRaw(e.target.value);setReview(false);}} className="block w-full bg-slate-950 p-1"/></label>
  <label className="block"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/> Reviewed physical midsurface, explicit material/thickness, exact clamped nodes and source load scope.</label>
  <button type="button" className="rounded bg-sky-800 p-2" disabled={busy} onClick={()=>void run()}>{busy?"Solving reviewed shell…":"Solve reviewed mapped shell"}</button>
  {error&&<p role="alert">{error}</p>}{result&&!active&&<p>Result stale: structural settings changed.</p>}
  {active&&<div><strong>{active.status}</strong><p>Maximum displacement {(1000*active.maxDisplacementM).toPrecision(5)} mm; surface VM {(active.maxSurfaceVmPa/1e6).toPrecision(5)} MPa. No weld hotspot verdict.</p>
   <svg role="img" aria-label="Mapped shell surface stress projection" className="w-full max-h-40 bg-slate-950" viewBox="0 0 320 140">{nodes.map((n,i)=>i%Math.max(1,Math.ceil(nodes.length/1000))===0?<circle key={n.id} cx={20+(xy[i][0]-xmin)*scale} cy={120-(xy[i][1]-ymin)*scale} r={2} fill={`hsl(${240*(1-n.vm/max)} 85% 50%)`}/>:null)}</svg>
   <button className="text-sky-300 underline" type="button" onClick={()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(active)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="mapped-shell-response.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Download mapped shell response</button></div>}
 </section>;
}
