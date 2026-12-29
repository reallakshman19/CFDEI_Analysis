import {useState} from "react";
import type {DynamicsCheckPort,LocalAppendageFeResult,LocalAppendageFeSpec} from "@g3d/core-contracts";
const example:LocalAppendageFeSpec={sourceId:"Synthetic closed-form uniform cantilever",lengthM:.6,odMm:30,boreMm:10,
  modulusPa:193e9,metalDensityKgM3:8000,containedDensityKgM3:1000,externalDensityKgM3:1000,
  externalAddedMassCoefficient:1,tipMassKg:2,lineForceNPerM:100,elements:16};
const fields=[["lengthM","Unsupported length (m)"],["odMm","Uniform OD (mm)"],["boreMm","Bore ID (mm; 0 = solid)"],
  ["modulusPa","Young modulus (Pa)"],["metalDensityKgM3","Metal density (kg/m³)"],["containedDensityKgM3","Contained fluid density (kg/m³)"],
  ["externalDensityKgM3","External fluid density (kg/m³)"],["externalAddedMassCoefficient","Reviewed external added mass coefficient"],
  ["tipMassKg","Tip mass (kg)"],["lineForceNPerM","Signed uniform force (N/m)"],["elements","Mesh elements"]] as const;
export function LocalAppendageFePanel({engine}:{engine?:DynamicsCheckPort}){
  const [inputs,setInputs]=useState<Record<string,string>>({sourceId:"",...Object.fromEntries(fields.map(([k])=>[k,""]))});
  const [result,setResult]=useState<LocalAppendageFeResult>();const [key,setKey]=useState("");const [error,setError]=useState("");
  const current=JSON.stringify(inputs),active=result&&key===current?result:undefined;
  function run(){setResult(undefined);setError("");
    if(!engine?.solveLocalAppendageFe||Object.values(inputs).some(v=>!v.trim())){setError("Enter all reviewed inputs, including zeros and source ID.");return;}
    const spec={sourceId:inputs.sourceId,...Object.fromEntries(fields.map(([k])=>[k,Number(inputs[k])]))} as unknown as LocalAppendageFeSpec;
    try{setResult(engine.solveLocalAppendageFe(spec));setKey(current);}catch(e){setError(String(e));}
  }
  return <section aria-label="Uniform local appendage FE" className="space-y-2 rounded border border-slate-700 p-3 md:col-span-12">
    <h3 className="font-bold">Opt-in local appendage FE · uniform straight SBC / thermowell</h3>
    <p>Euler–Bernoulli beam, fixed root and reviewed tip/distributed masses. Circular section has two identical transverse modes. Not a tapered well, flexible weld, brace, vortex forcing or PTC/code approval.</p>
    <button type="button" className="rounded bg-slate-700 px-2 py-1" onClick={()=>setInputs(Object.fromEntries(Object.entries(example).map(([k,v])=>[k,String(v)])))}>Load synthetic uniform benchmark</button>
    <label>Reviewed source ID<input aria-label="Reviewed appendage source" value={inputs.sourceId} className="block w-full bg-slate-950 p-1" onChange={e=>setInputs({...inputs,sourceId:e.target.value})}/></label>
    <div className="grid grid-cols-2 gap-2">{fields.map(([k,label])=><label key={k}>{label}<input aria-label={label} type="number" className="block w-full bg-slate-950 p-1" value={inputs[k]} onChange={e=>setInputs({...inputs,[k]:e.target.value})}/></label>)}</div>
    <button type="button" onClick={run} className="rounded bg-sky-800 px-3 py-1">Solve reviewed appendage FE</button>
    {error&&<p role="alert">{error}</p>}{result&&!active&&<p>Result stale: inputs edited.</p>}{active&&<div className="space-y-2">
      <strong>{active.status}</strong><p>Dry {active.dryFrequencyHz.toFixed(4)} Hz · wet {active.wetFrequencyHz.toFixed(4)} Hz · eigen residual {active.wetEigenResidual.toExponential(2)}</p>
      <p>Signed static tip {(active.staticTipM*1000).toPrecision(5)} mm · root moment {active.signedRootMomentNm.toPrecision(5)} N·m · nominal surface stress {(active.signedRootStressPa/1e6).toPrecision(5)} MPa</p>
      <svg viewBox="0 0 300 100" role="img" aria-label="Normalized first transverse mode" className="w-full max-h-28 bg-slate-950">
        <line x1="20" y1="85" x2="280" y2="85" stroke="#64748b"/><polyline points={active.stations.map(s=>`${20+260*s.stationM/active.source.lengthM},${85-65*s.wetModeShape}`).join(" ")} stroke="#38bdf8" fill="none" strokeWidth="2"/>
      </svg><a download="local-appendage-fe.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(active,null,2))}>Download appendage FE receipt</a>
    </div>}
  </section>;
}
