import {useState} from "react";
import type {EquilibriumFlashSource,EquilibriumFlashSettings,EquilibriumFlashResult,FluidDynamicsPort} from "@g3d/core-contracts";
import {TERESA_FLASH_CASES} from "./teresaFlashCases";
const init:EquilibriumFlashSettings={cells:32,dtS:.05,durationS:120,propertiesReviewed:false};
const fmt=(x:number,digits=4)=>Number.isFinite(x)?x.toFixed(digits):"invalid";
const labelKeys=["caseId","runId","sourceRef","paperRef","eosRef","eos","attribution","fluid","upstreamPhase","sourceEstimatedQualityBasis"] as const;
const numericKeys=["upstreamPressureAbsPa","upstreamTemperatureK","upstreamSaturationTemperatureK","feedPressureAbsPa","feedMeasuredTemperatureK","feedSaturationTemperatureK","upstreamEnthalpyJkg","satLiquidH_Jkg","satVapourH_Jkg","satLiquidDensityKgM3","satVapourDensityKgM3","massFlowKgS","lengthM","diameterM","sourceEstimatedQuality"] as const;
const sourceUrl=(v:string)=>{try{const url=new URL(v);return url.protocol==="https:"?url.href:undefined;}catch{return undefined;}};
function readSource(text:string):EquilibriumFlashSource{
 const v=JSON.parse(text) as EquilibriumFlashSource;
 if(!v||!labelKeys.every(k=>typeof v[k]==="string"&&v[k].length>0&&v[k].length<=1024)||
  !numericKeys.every(k=>Number.isFinite(v[k]))||!Array.isArray(v.measured)||!v.measured.length||
  !v.measured.every(m=>m&&[m.stationM,m.meanVoid,m.sampleCount,m.sampleRateHz].every(Number.isFinite)&&typeof m.rawSha256==="string")||
  ![v.sourceRef,v.paperRef,v.eosRef].every(sourceUrl))throw Error("Incomplete or non-HTTPS thermodynamic source receipt.");
 return v;
}
export function EquilibriumFlashPanel({engine}:{engine?:FluidDynamicsPort}){
 const [s,setSource]=useState<EquilibriumFlashSource>(TERESA_FLASH_CASES[10]),[k,setK]=useState(init),[r,setR]=useState<EquilibriumFlashResult>(),[err,setErr]=useState(""),[receiptKey,setKey]=useState("");
 const key=JSON.stringify({s,k}),active=receiptKey===key?r:undefined;
 function changeSource(next:EquilibriumFlashSource){setSource(next);setK({...k,propertiesReviewed:false});setR(undefined);setErr("");}
 function run(){setErr("");setR(undefined);try{if(!engine?.solvePressureControlledFlash)throw Error("Pressure-controlled FV engine not available.");
 setR(engine.solvePressureControlledFlash(s,k));setKey(key);}catch(e){setErr(String(e));}}
 const change=(name:"cells"|"dtS"|"durationS",v:number)=>setK({...k,[name]:v});
 return <section aria-label="Thermodynamic equilibrium flashing" className="space-y-2 rounded border border-slate-700 p-3 md:col-span-12">
 <h3 className="font-bold">Thermodynamic equilibrium flashing — pressure-controlled 1D finite-volume mass / enthalpy control</h3>
 <p className="text-amber-300">Prototype under imposed downstream absolute pressure and mass flow. No 3D momentum, nozzle geometry, slip, finite-rate phase-change, wall force or fatigue qualification. Measured void is not vapour mass fraction.</p>
 <div className="grid gap-2 md:grid-cols-2">
  <label>Load TERESA (N649) measured benchmark<select aria-label="TERESA flashing benchmark" className="block w-full bg-slate-950" value={s.caseId} onChange={e=>{const v=TERESA_FLASH_CASES.find(x=>x.caseId===e.target.value);if(v)changeSource(v);}}>
   {TERESA_FLASH_CASES.map(v=><option key={v.caseId} value={v.caseId}>{v.caseId} · {v.runId}</option>)}{!TERESA_FLASH_CASES.some(v=>v.caseId===s.caseId)&&<option value={s.caseId}>{s.caseId}</option>}</select></label>
  <label>Import reviewed independent EOS receipt JSON<input type="file" aria-label="Import thermodynamic flash receipt" accept=".json" onChange={async e=>{
   const f=e.target.files?.[0];if(f)try {changeSource(readSource(await f.text()));}catch(ex){setErr(String(ex));}}}/></label>
 </div>
 <p>{s.fluid} · <a className="text-sky-400 underline" href={sourceUrl(s.sourceRef)} target="_blank" rel="noreferrer">Physical source archive</a> · <a className="text-sky-400 underline" href={sourceUrl(s.paperRef)} target="_blank" rel="noreferrer">Experimental paper</a> · <a className="text-sky-400 underline" href={sourceUrl(s.eosRef)} target="_blank" rel="noreferrer">EOS provenance</a></p>
 <p>{s.attribution} · {s.eos}</p>
 <div className="grid grid-cols-2 gap-1 font-mono">
  <p>Upstream P abs: {fmt(s.upstreamPressureAbsPa/1e5)} bar</p><p>Upstream T: {fmt(s.upstreamTemperatureK-273.15,2)} °C (subcooled)</p>
  <p>Feed P abs: {fmt(s.feedPressureAbsPa/1e5)} bar</p><p>Feed T measured / saturation: {fmt(s.feedMeasuredTemperatureK-273.15,2)} / {fmt(s.feedSaturationTemperatureK-273.15,2)} °C</p>
  <p>Upstream h: {fmt(s.upstreamEnthalpyJkg/1000,3)} kJ/kg</p><p>Sat h(liq/vap): {fmt(s.satLiquidH_Jkg/1000,3)} / {fmt(s.satVapourH_Jkg/1000,3)} kJ/kg</p>
  <p>Sat density (liq/vap): {fmt(s.satLiquidDensityKgM3,2)} / {fmt(s.satVapourDensityKgM3,2)} kg/m³</p><p>Mass flow {fmt(s.massFlowKgS)} kg/s · ID {fmt(s.diameterM*1000,1)} mm · L {s.lengthM} m</p>
  <p className="col-span-2">Published quality estimate (not measured): {fmt(s.sourceEstimatedQuality)}. Not a solver input.</p>
 </div>
 <p>Thermodynamic point is fixed to receipt; a changed pressure or temperature needs a new EOS evaluation, not stale properties.</p>
 <div className="grid grid-cols-3 gap-2">
  <label>Axial cells<input aria-label="Flash axial cells" type="number" min={8} max={128} step={8} value={k.cells} onChange={e=>change("cells",Number(e.target.value))} className="block w-full bg-slate-950"/></label>
  <label>Step (s)<input aria-label="Flash simulation step seconds" type="number" step="any" value={k.dtS} onChange={e=>change("dtS",Number(e.target.value))} className="block w-full bg-slate-950"/></label>
  <label>Duration (s)<input aria-label="Flash simulation duration seconds" type="number" step="any" value={k.durationS} onChange={e=>change("durationS",Number(e.target.value))} className="block w-full bg-slate-950"/></label>
 </div>
 <label className="block"><input type="checkbox" checked={k.propertiesReviewed} onChange={e=>setK({...k,propertiesReviewed:e.target.checked})}/> Reviewed absolute P,T, saturation EOS record, fixed-pressure/no-slip/adiabatic assumptions, and synthetic startup.</label>
 <button type="button" onClick={run} className="rounded bg-sky-800 p-2">Run thermodynamic FV benchmark</button>
 {err&&<p role="alert">{err}</p>}{r&&!active&&<p>Result stale: source/settings edited.</p>}
 {active&&<div aria-label="Flash result" className="space-y-2">
  <strong className="text-amber-300">{active.status}</strong>
  <p>Generated equilibrium mass quality {fmt(active.equilibriumMassQuality)} · homogeneous void {fmt(active.equilibriumVoid)} · {active.steadyReached?"Numerical steady reached":"Numerical steady NOT reached"} (residual {fmt(active.steadyDeviationPctPoints)} pp)</p>
  <p>Global mass/enthalpy closure {active.relativeGlobalMassResidual.toExponential(2)} / {active.relativeGlobalEnthalpyResidual.toExponential(2)}</p>
  <table className="w-full text-left"><thead><tr><th>Station</th><th>WMS raw mean void</th><th>FV calculated</th><th>Abs error (pp)</th><th>Rel error (%)</th></tr></thead><tbody>
   {active.stations.map(v=><tr key={v.stationM} className={v.relativeErrorPct>5?"text-amber-300":""}><td>{v.stationM} m</td><td>{fmt(v.measuredMeanVoid)}</td><td>{fmt(v.calculatedVoid)}</td><td>{fmt(v.absoluteErrorPctPoints,3)}</td><td>{fmt(v.relativeErrorPct,3)}</td></tr>)}
  </tbody></table>
  <p>Numerical startup is not matched to WMS steady measurements; chart is the simulated mass/enthalpy control only.</p>
  <div className="flex flex-wrap gap-3">{active.stations.map((st,j)=><span key={st.stationM} style={{color:j%2===0?"#38bdf8":"#fbbf24"}}>● Station {st.stationM} m</span>)}</div>
  <svg role="img" aria-label="Synthetic numerical startup void history" viewBox="0 0 320 118" className="w-full max-h-40 bg-slate-950">
   {[0,.5,1].map(a=><g key={a} fill="#cbd5e1" fontSize={7}><line x1={30} x2={310} y1={94-84*a} y2={94-84*a} stroke="#334155"/><text x={15} y={96-84*a}>{a}</text></g>)}
   <text x={5} y={49} transform="rotate(-90 5 49)" fontSize={7} fill="#cbd5e1">Void fraction</text>
   {[0,.5,1].map(a=><g key={a} fontSize={7} fill="#cbd5e1"><text x={30+280*a} textAnchor={a===0?"start":a===1?"end":"middle"} y={104}>{fmt(a*k.durationS,1)} s</text></g>)}
   <text x={170} y={114} textAnchor="middle" fontSize={7} fill="#cbd5e1">Synthetic elapsed time</text>
   {active.stations.map((st,j)=><polyline key={st.stationM} fill="none" stroke={j%2===0?"#38bdf8":"#fbbf24"} strokeWidth={1.5}
     points={active.syntheticStartupHistory.map(t=>`${30+280*t.timeS/k.durationS},${94-84*t.stationVoid[j]}`).join(" ")}/>)}
  </svg>
  <a download="thermodynamic-flash-receipt.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(active,null,2))}>Download numerical flash receipt</a>
 </div>}
 </section>;
}
