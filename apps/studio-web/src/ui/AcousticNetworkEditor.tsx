import type { AcousticNetworkSpec, AcousticNetBcKind, AcousticNetworkResult, Vec3 } from "@g3d/core-contracts";
import { useState } from "react";

const inputClass = "w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono";
export const emptyAcousticNetwork = (): AcousticNetworkSpec => ({
  fluidDensityKgM3:24, speedOfSoundMs:410, kinematicViscosityM2s:0, linePressurePa:3500000,
  nodes:[], pipes:[], sources:[], orifices:[], freqMinHz:2, freqMaxHz:80, numFreqSteps:390,
});
function Num({label,value,change,optional=false}:{label:string;value:number|undefined;change:(n:number|undefined)=>void;optional?:boolean}){
  return <label className="block min-w-0 text-slate-300">{label}<input aria-label={label} type="number" step="any" value={Number.isFinite(value)?value:""} onChange={e=>change(e.target.value===""?(optional?undefined:NaN):Number(e.target.value))} className={inputClass}/></label>;
}
const buttonClass="rounded border border-slate-600 bg-slate-800 px-2 py-1 text-slate-200";
function isDraft(value:unknown): value is AcousticNetworkSpec {
  if (!value || typeof value !== "object") return false;
  const s=value as AcousticNetworkSpec;
  const finite=(n:unknown)=>typeof n==="number"&&Number.isFinite(n);
  const opt=(n:unknown)=>n===undefined||finite(n);
  return [s.fluidDensityKgM3,s.speedOfSoundMs,s.linePressurePa,s.freqMinHz,s.freqMaxHz,s.numFreqSteps].every(finite) &&
    opt(s.kinematicViscosityM2s) && Array.isArray(s.nodes) && s.nodes.every(n=>n&&typeof n.id==="string"&&
      Array.isArray(n.positionM)&&n.positionM.length===3&&n.positionM.every(finite)&&typeof n.bcKind==="string"&&
      opt(n.anechoicIdMm)&&opt(n.bottleVolumeM3)&&(n.deadLeg===undefined||(Array.isArray(n.deadLeg)&&n.deadLeg.length===2&&n.deadLeg.every(finite)))) &&
    Array.isArray(s.pipes)&&s.pipes.every(p=>p&&typeof p.id==="string"&&[p.startNode,p.endNode,p.innerDiameterMm].every(finite)&&opt(p.lengthOverrideM)&&opt(p.dampingFactor)) &&
    (s.orifices===undefined||(Array.isArray(s.orifices)&&s.orifices.every(o=>o&&typeof o.id==="string"&&[o.startNode,o.endNode,o.resistancePaSM3].every(finite)&&opt(o.inertanceKgM4)))) &&
    Array.isArray(s.sources)&&s.sources.every(q=>q&&[q.nodeIndex,q.qReM3s,q.qImM3s].every(finite)) &&
    (s.discreteFreqsHz===undefined||(Array.isArray(s.discreteFreqsHz)&&s.discreteFreqsHz.every(finite)));
}
export function AcousticNetworkEditor({spec,change,locked}:{spec:AcousticNetworkSpec;change:(s:AcousticNetworkSpec)=>void;locked:boolean}){
  const patch=(p:Partial<AcousticNetworkSpec>)=>change({...spec,...p});
  const number=(key:"fluidDensityKgM3"|"speedOfSoundMs"|"linePressurePa"|"kinematicViscosityM2s"|"freqMinHz"|"freqMaxHz"|"numFreqSteps",label:string)=><Num label={label} value={spec[key]} change={v=>patch({[key]:v})}/>;
  const nextId=(prefix:string,ids:string[])=>{let i=1;while(ids.includes(prefix+i)) i++;return prefix+i;};
  const [importError,setImportError]=useState("");
  const end=(label:string,value:number,onChange:(v:number)=>void)=><label className="min-w-0">{label}<select aria-label={label} className={inputClass} value={value} onChange={e=>onChange(Number(e.target.value))}>{spec.nodes.map((n,i)=><option key={i} value={i}>{n.id}</option>)}</select></label>;
  return <fieldset disabled={locked} className="space-y-2">
    <div className="flex flex-wrap gap-2"><button type="button" className={buttonClass} onClick={()=>patch(emptyAcousticNetwork())}>Clear network</button>
    <label className={buttonClass}>Open network JSON<input aria-label="Open acoustic network JSON" type="file" accept=".json" className="block max-w-full text-[10px]" onChange={async e=>{try{const f=e.target.files?.[0];if(!f)return;const obj=JSON.parse(await f.text());const s=obj.spec??obj;if(!isDraft(s))throw new Error("Malformed acoustic network JSON; current draft unchanged.");change(s);setImportError("");}catch(err){setImportError(String(err));}finally{e.target.value="";}}}/></label></div>
    {importError&&<div role="alert">{importError}</div>}
    <div className="grid grid-cols-2 gap-2">{number("fluidDensityKgM3","Density kg/m3")}{number("speedOfSoundMs","Sound speed m/s")}{number("kinematicViscosityM2s","Kinematic viscosity m2/s")}{number("linePressurePa","Line pressure Pa")}{number("freqMinHz","Start frequency Hz")}{number("freqMaxHz","End frequency Hz")}{number("numFreqSteps","Frequency intervals (1-2000)")}</div>
    <div className="font-semibold text-indigo-300">Nodes ({spec.nodes.length})</div>
    {spec.nodes.map((n,i)=>{
      const set=(p:Partial<typeof n>)=>patch({nodes:spec.nodes.map((x,j)=>j===i?{...x,...p}:x)});
      const used=spec.pipes.some(p=>p.startNode===i||p.endNode===i)||spec.sources.some(s=>s.nodeIndex===i)||(spec.orifices??[]).some(o=>o.startNode===i||o.endNode===i);
      return <div key={i} className="rounded border border-slate-700 p-2 space-y-1">
        <div className="flex gap-2"><input aria-label={`Node ${i+1} ID`} value={n.id} onChange={e=>set({id:e.target.value})} className={inputClass}/><button type="button" disabled={used||i!==spec.nodes.length-1} className={buttonClass} onClick={()=>patch({nodes:spec.nodes.slice(0,-1)})}>Remove</button></div>
        <div className="grid grid-cols-3 gap-1">{(["X","Y","Z"] as const).map((axis,k)=><Num key={axis} label={`Node ${i+1} ${axis} m`} value={n.positionM[k]} change={v=>set({positionM:n.positionM.map((x,j)=>j===k?v!:x) as Vec3})}/>)}</div>
        <label>Boundary<select aria-label={`Node ${i+1} boundary`} className={inputClass} value={n.bcKind} onChange={e=>set({bcKind:e.target.value as AcousticNetBcKind})}>{["internal","open","closed","anechoic"].map(b=><option key={b}>{b}</option>)}</select></label>
        <div className="grid grid-cols-2 gap-1"><Num label={`Node ${i+1} matched ID mm`} optional value={n.anechoicIdMm} change={v=>set({anechoicIdMm:v})}/><Num label={`Node ${i+1} bottle m3`} optional value={n.bottleVolumeM3} change={v=>set({bottleVolumeM3:v})}/></div>
        <label className="flex gap-1"><input type="checkbox" checked={!!n.deadLeg} onChange={e=>set({deadLeg:e.target.checked?[1,100]:undefined})}/>Dead leg (closed)</label>
        {n.deadLeg&&<div className="grid grid-cols-2 gap-1"><Num label={`Node ${i+1} dead-leg length m`} value={n.deadLeg[0]} change={v=>set({deadLeg:[v!,n.deadLeg![1]]})}/><Num label={`Node ${i+1} dead-leg ID mm`} value={n.deadLeg[1]} change={v=>set({deadLeg:[n.deadLeg![0],v!]})}/></div>}
      </div>;
    })}
    <button type="button" className={buttonClass} onClick={()=>patch({nodes:[...spec.nodes,{id:nextId("N",spec.nodes.map(n=>n.id)),positionM:[0,0,0],bcKind:"internal"}]})}>Add node</button>
    <div className="font-semibold text-indigo-300">Pipes ({spec.pipes.length})</div>
    {spec.pipes.map((p,i)=>{
      const set=(v:Partial<typeof p>)=>patch({pipes:spec.pipes.map((x,j)=>j===i?{...x,...v}:x)});
      return <div key={i} className="rounded border border-slate-700 p-2 space-y-1"><div className="flex gap-2"><input aria-label={`Pipe ${i+1} ID`} value={p.id} onChange={e=>set({id:e.target.value})} className={inputClass}/><button type="button" className={buttonClass} onClick={()=>patch({pipes:spec.pipes.filter((_,j)=>j!==i)})}>Remove</button></div>
        <div className="grid grid-cols-2 gap-1">{end(`Pipe ${i+1} start`,p.startNode,v=>set({startNode:v}))}{end(`Pipe ${i+1} end`,p.endNode,v=>set({endNode:v}))}<Num label={`Pipe ${i+1} ID mm`} value={p.innerDiameterMm} change={v=>set({innerDiameterMm:v!})}/><Num label={`Pipe ${i+1} damping`} value={p.dampingFactor} change={v=>set({dampingFactor:v})}/><Num label={`Pipe ${i+1} length override m`} optional value={p.lengthOverrideM} change={v=>set({lengthOverrideM:v})}/></div></div>;
    })}
    <button type="button" disabled={spec.nodes.length<2} className={buttonClass} onClick={()=>patch({pipes:[...spec.pipes,{id:nextId("P",spec.pipes.map(p=>p.id)),startNode:0,endNode:spec.nodes.length-1,innerDiameterMm:200,dampingFactor:.012}]})}>Add pipe</button>
    <div className="font-semibold text-indigo-300">Orifices ({spec.orifices?.length??0})</div>
    {(spec.orifices??[]).map((o,i)=>{
      const set=(v:Partial<typeof o>)=>patch({orifices:spec.orifices!.map((x,j)=>j===i?{...x,...v}:x)});
      return <div key={i} className="rounded border border-slate-700 p-2 space-y-1"><div className="flex justify-between">{o.id}<button type="button" className={buttonClass} onClick={()=>patch({orifices:spec.orifices!.filter((_,j)=>j!==i)})}>Remove</button></div><div className="grid grid-cols-2 gap-1">{end(`Orifice ${i+1} start`,o.startNode,v=>set({startNode:v}))}{end(`Orifice ${i+1} end`,o.endNode,v=>set({endNode:v}))}<Num label={`Orifice ${i+1} resistance Pa s/m3`} value={o.resistancePaSM3} change={v=>set({resistancePaSM3:v!})}/><Num label={`Orifice ${i+1} inertance kg/m4`} value={o.inertanceKgM4} change={v=>set({inertanceKgM4:v})}/></div></div>;
    })}
    <button type="button" disabled={spec.nodes.length<2} className={buttonClass} onClick={()=>patch({orifices:[...(spec.orifices??[]),{id:nextId("O",[...spec.pipes,...(spec.orifices??[])].map(p=>p.id)),startNode:0,endNode:spec.nodes.length-1,resistancePaSM3:1e6,inertanceKgM4:0}]})}>Add orifice</button>
    <div className="font-semibold text-indigo-300">Coherent volume-flow sources ({spec.sources.length})</div>
    {spec.sources.map((s,i)=>{
      const set=(v:Partial<typeof s>)=>patch({sources:spec.sources.map((x,j)=>j===i?{...x,...v}:x)});
      return <div key={i} className="rounded border border-slate-700 p-2 space-y-1"><div className="flex justify-between">Source {i+1}<button type="button" className={buttonClass} onClick={()=>patch({sources:spec.sources.filter((_,j)=>j!==i)})}>Remove</button></div><div className="grid grid-cols-2 gap-1">{end(`Source ${i+1} node`,s.nodeIndex,v=>set({nodeIndex:v}))}<Num label={`Source ${i+1} real m3/s`} value={s.qReM3s} change={v=>set({qReM3s:v!})}/><Num label={`Source ${i+1} imaginary m3/s`} value={s.qImM3s} change={v=>set({qImM3s:v!})}/></div></div>;
    })}
    <button type="button" disabled={!spec.nodes.length} className={buttonClass} onClick={()=>patch({sources:[...spec.sources,{nodeIndex:0,qReM3s:.01,qImM3s:0}]})}>Add source</button>
    <button type="button" className={buttonClass} onClick={()=>downloadAcousticJson({spec},"acoustic-network.json")}>Save editable network JSON</button>
  </fieldset>;
}
export function downloadAcousticJson(data:unknown,name:string){
  const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
  const href=URL.createObjectURL(blob),a=document.createElement("a");a.href=href;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
}
export function exportAcousticPhasors(spec:AcousticNetworkSpec,result:AcousticNetworkResult){
  downloadAcousticJson({schema:"acoustic-phasor-audit-v1",method:"Rust WASM complex nodal admittance",authority:"screening only; NOT structural load handover",convention:"real and imaginary 0-peak, common frequency exp(i wt); positive axial diagnostic along start-to-end chord, not elbow/tee total force",spec,result,signedPressureDifferenceForce:result.spectrum.map(s=>({frequencyHz:s.frequencyHz,reaches:spec.pipes.map(p=>{
    const a=spec.nodes[p.startNode].positionM,b=spec.nodes[p.endNode].positionM,delta=b.map((v,j)=>v-a[j]),len=Math.hypot(...delta),area=Math.PI*(p.innerDiameterMm/1000)**2/4;
    return {pipeId:p.id,realN:delta.map(d=>d/len*area*(s.nodePressureRePa[p.startNode]-s.nodePressureRePa[p.endNode])),imaginaryN:delta.map(d=>d/len*area*(s.nodePressureImPa[p.startNode]-s.nodePressureImPa[p.endNode]))};
  })}))},"acoustic-phasor-audit.json");
}
