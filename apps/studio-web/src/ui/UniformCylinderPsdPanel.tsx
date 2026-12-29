import { useState } from "react";
import type { ShellPsdPort, UniformCylinderPsdSpec, UniformCylinderPsdResult } from "@g3d/core-contracts";
export function UniformCylinderPsdPanel({engine,od,t}:{engine?:ShellPsdPort;od:number;t:number}){
  const [data,setData]=useState({youngsModulusPa:"",poissonsRatio:"",densityKgM3:"",dampingRatio:"",freqMinHz:"",freqMaxHz:"",pressurePsdPa2Hz:"",sourceId:""});
  const [result,setResult]=useState<UniformCylinderPsdResult>(); const [error,setError]=useState("");
  const fields=[["youngsModulusPa","E (Pa)"],["poissonsRatio","Poisson ratio"],["densityKgM3","Metal density (kg/m³)"],
    ["dampingRatio","Damping ratio"],["freqMinHz","Band lower (Hz)"],["freqMaxHz","Band upper (Hz)"],
    ["pressurePsdPa2Hz","Uniform one-sided PSD (Pa²/Hz)"],["sourceId","Reviewed pressure PSD source ID"]] as const;
  const inputKey=JSON.stringify({od,t,data});
  const [key,setKey]=useState("");
  const active=result&&key===inputKey?result:undefined;
  function run(){
    setResult(undefined);setError("");
    if(!engine?.solveUniformCylinderPsd||Object.values(data).some(v=>!v.trim())){setError("Complete all reviewed source/material inputs.");return;}
    const spec:UniformCylinderPsdSpec={outerDiameterMm:od,wallThicknessMm:t,sourceId:data.sourceId,
      youngsModulusPa:Number(data.youngsModulusPa),poissonsRatio:Number(data.poissonsRatio),densityKgM3:Number(data.densityKgM3),
      dampingRatio:Number(data.dampingRatio),freqMinHz:Number(data.freqMinHz),freqMaxHz:Number(data.freqMaxHz),
      pressurePsdPa2Hz:Number(data.pressurePsdPa2Hz)};
    try{setResult(engine.solveUniformCylinderPsd(spec));setKey(inputKey);}catch(e){setError(String(e));}
  }
  return <section className="space-y-2 rounded border border-slate-700 p-3 md:col-span-12" aria-label="Uniform cylinder pressure PSD control">
    <h3 className="font-bold">Opt-in uniform cylinder pressure PSD · reduced-order</h3>
    <p>OD {od} mm, wall {t} mm. Thin smooth plane-strain cylinder and spatially uniform pressure only. No computed turbulence source, junction/weld fatigue, FSI or EI compliance.</p>
    <div className="grid grid-cols-2 gap-2">{fields.map(([id,label])=><label key={id}>{label}<input aria-label={label}
      className="block w-full rounded border border-slate-700 bg-slate-950 p-1" type={id==="sourceId"?"text":"number"} value={data[id]}
      onChange={e=>setData({...data,[id]:e.target.value})}/></label>)}</div>
    <button type="button" onClick={run} className="rounded bg-sky-800 px-3 py-1">Compute reviewed pressure PSD</button>
    {error&&<p role="alert">{error}</p>}
    {result&&!active&&<p>Result stale: source or geometry edited.</p>}
    {active&&<div aria-label="Uniform cylinder PSD result"><strong>{active.status}</strong><p>Breathing {active.breathingFrequencyHz.toFixed(2)} Hz · input RMS {active.pressureRmsPa.toFixed(3)} Pa</p>
      <p>Hoop RMS {active.hoopStressRmsMpa.toPrecision(6)} MPa · equivalent RMS {active.equivalentStressRmsMpa.toPrecision(6)} MPa · grid change {active.gridChangePct.toPrecision(3)}%</p>
      <a download="uniform-cylinder-psd.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(active,null,2))}>Download source/result receipt</a></div>}
  </section>;
}
