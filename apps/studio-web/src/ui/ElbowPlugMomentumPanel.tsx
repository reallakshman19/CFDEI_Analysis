import {useState} from "react";
import type {ElbowPlugMomentumSpec,ElbowPlugMomentumResult,FluidDynamicsPort,HorizontalTangent} from "@g3d/core-contracts";
const fields=[["innerDiameterMm","Pipe ID (mm)"],["centerlineRadiusM","Bend radius (m)"],["liquidDensityKgM3","Plug density (kg/m³)"],
  ["gasDensityKgM3","Background gas density (kg/m³)"],["plugVelocityMs","Prescribed common plug speed (m/s)"],["plugLengthM","Plug length (m)"],["sampleCount","Time intervals"]] as const;
export function ElbowPlugMomentumPanel({engine}:{engine?:FluidDynamicsPort}){
 const [v,setV]=useState<Record<string,string>>({sourceId:"",inletTangent:"",outletTangent:"",...Object.fromEntries(fields.map(([k])=>[k,""]))});
 const [result,setResult]=useState<ElbowPlugMomentumResult>();const [key,setKey]=useState("");const [error,setError]=useState("");
 const current=JSON.stringify(v),active=key===current?result:undefined;
 function load(){setV({sourceId:"Synthetic prescribed plug",inletTangent:"+X",outletTangent:"+Z",innerDiameterMm:"100",centerlineRadiusM:"0.2",liquidDensityKgM3:"1000",gasDensityKgM3:"10",plugVelocityMs:"2",plugLengthM:"0.4",sampleCount:"80"});}
 function run(){setResult(undefined);setError("");try{
   if(!engine?.solveElbowPlugMomentum||Object.values(v).some(x=>!x.trim()))throw Error("Enter every reviewed source input.");
   const spec={sourceId:v.sourceId,inletTangent:v.inletTangent as HorizontalTangent,outletTangent:v.outletTangent as HorizontalTangent,
     ...Object.fromEntries(fields.map(([k])=>[k,Number(v[k])]))} as unknown as ElbowPlugMomentumSpec;
   setResult(engine.solveElbowPlugMomentum(spec));setKey(current);
 }catch(e){setError(String(e));}}
 return <section aria-label="Prescribed elbow plug momentum" className="space-y-3 rounded border border-slate-700 p-3 md:col-span-12">
  <h3 className="font-bold">Slug momentum source · prescribed no-slip plug, 90° horizontal bend</h3>
  <p>Reduced-order signed momentum reaction only. No phase-change, automatic slug prediction, pressure thrust, total wall loads, FVM or structural fatigue. Cavitation/flashing require qualified local pressure/vapor and phase-change evidence.</p>
  <button type="button" onClick={load} className="rounded bg-slate-700 p-1">Load synthetic plug benchmark</button>
  <label>Reviewed source<input aria-label="Reviewed plug source" value={v.sourceId} onChange={e=>setV({...v,sourceId:e.target.value})} className="block w-full bg-slate-950 p-1"/></label>
  <div className="grid grid-cols-2 gap-2">{(["inletTangent","outletTangent"] as const).map(k=><label key={k}>{k}<select aria-label={k} className="block w-full bg-slate-950 p-1" value={v[k]} onChange={e=>setV({...v,[k]:e.target.value})}><option value="">Select direction</option>{["+X","-X","+Z","-Z"].map(a=><option key={a}>{a}</option>)}</select></label>)}{fields.map(([k,l])=><label key={k}>{l}<input aria-label={l} type="number" value={v[k]} className="block w-full bg-slate-950 p-1" onChange={e=>setV({...v,[k]:e.target.value})}/></label>)}</div>
  <button type="button" onClick={run} className="rounded bg-sky-800 px-3 py-1">Compute plug momentum history</button>
  {error&&<p role="alert">{error}</p>}{result&&!active&&<p>Result stale: source edited.</p>}
  {active&&<div><strong>{active.status}</strong><p>Peak excess over gas {Math.max(...active.samples.map(x=>Math.hypot(...x.excessOverGasN))).toPrecision(6)} N · {active.samples.length} synchronized samples</p>
  <a download="elbow-plug-momentum.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(active,null,2))}>Download plug source receipt</a></div>}
 </section>;
}
