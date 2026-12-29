import {useState} from "react";
import type {DynamicsCheckPort,ReviewableFatigueResult,ReviewableFatigueSpec} from "@g3d/core-contracts";
type Block={sourceId:string;repetitions:string;csv:string};
const empty=():Block=>({sourceId:"",repetitions:"",csv:""});
const example=[{sourceId:"Nested excursion A",repetitions:"10",csv:"0,0\n1,100\n2,40\n3,80\n4,0"},
 {sourceId:"Separate reversed event B",repetitions:"10",csv:"0,-50\n1,50\n2,-50"}];
const fields=[["hotspotId","Hotspot / station ID"],["signedStressDefinition","Signed stress component and direction"],
  ["curveSourceId","Reviewed S-N source / edition"],["referenceRangeMpa","Reference stress range (MPa)"],
  ["referenceCycles","Reference cycles"],["slope","S-N slope"]] as const;
export function ReviewableFatiguePanel({engine}:{engine?:DynamicsCheckPort}){
  const [meta,setMeta]=useState<Record<string,string>>(Object.fromEntries(fields.map(([k])=>[k,""])));
  const [blocks,setBlocks]=useState<Block[]>([empty()]);const [confirmed,setConfirmed]=useState(false);
  const [result,setResult]=useState<ReviewableFatigueResult>();const [key,setKey]=useState("");const [error,setError]=useState("");
  const current=JSON.stringify({meta,blocks,confirmed}),active=key===current?result:undefined;
  function setBlock(i:number,k:keyof Block,v:string){setBlocks(blocks.map((b,j)=>i===j?{...b,[k]:v}:b));}
  function run(){setResult(undefined);setError("");
    try{
      if(!engine?.evaluateReviewableFatigue||Object.values(meta).some(v=>!v.trim()))throw Error("Enter reviewed hotspot, stress component and curve.");
      const spec:ReviewableFatigueSpec={hotspotId:meta.hotspotId,signedStressDefinition:meta.signedStressDefinition,curveSourceId:meta.curveSourceId,
        referenceRangeMpa:Number(meta.referenceRangeMpa),referenceCycles:Number(meta.referenceCycles),slope:Number(meta.slope),nonOverlappingEventsConfirmed:confirmed,
        blocks:blocks.map(b=>({sourceId:b.sourceId,repetitions:Number(b.repetitions),samples:b.csv.trim().split(/\r?\n/).map(line=>{
          const v=line.split(",");if(v.length!==2||v.some(x=>!x.trim()||!Number.isFinite(Number(x))))throw Error("Use numeric time_s,signed_stress_MPa pairs, one row per time.");
          return {timeS:Number(v[0]),stressMpa:Number(v[1])};
        })}))};
      setResult(engine.evaluateReviewableFatigue(spec));setKey(current);
    }catch(e){setError(String(e));}
  }
  function load(){setMeta({hotspotId:"Synthetic root",signedStressDefinition:"Signed axial component",curveSourceId:"Synthetic S-N, no code attribution",referenceRangeMpa:"100",referenceCycles:"100000",slope:"3"});setBlocks(example);setConfirmed(false);}
  return <section aria-label="Reviewed signed fatigue history" className="space-y-3 rounded border border-slate-700 p-3 md:col-span-12">
    <h3 className="font-bold">Integrated fatigue · signed stress histories</h3>
    <p>Rainflow open-record half cycles and Miner damage using a reviewed single-slope S-N curve. No assumed endurance limit or automatic mean correction. Simultaneous mechanisms must be combined before counting; do not count unsigned von Mises stress as a signed range.</p>
    <button type="button" onClick={load} className="rounded bg-slate-700 px-2 py-1">Load hand-check fatigue benchmark</button>
    <div className="grid grid-cols-2 gap-2">{fields.map(([k,label])=><label key={k}>{label}<input aria-label={label} value={meta[k]}
      type={["referenceRangeMpa","referenceCycles","slope"].includes(k)?"number":"text"} className="block w-full bg-slate-950 p-1" onChange={e=>setMeta({...meta,[k]:e.target.value})}/></label>)}</div>
    {blocks.map((b,i)=><fieldset key={i} className="rounded border border-slate-700 p-2 space-y-2"><legend>Event {i+1}</legend>
      <div className="grid grid-cols-2 gap-2"><label>Source ID<input aria-label={"Frame source "+(i+1)} value={b.sourceId} onChange={e=>setBlock(i,"sourceId",e.target.value)} className="block w-full bg-slate-950 p-1"/></label>
      <label>Repetitions<input aria-label={"Repetitions "+(i+1)} value={b.repetitions} onChange={e=>setBlock(i,"repetitions",e.target.value)} type="number" className="block w-full bg-slate-950 p-1"/></label></div>
      <label>time_s,signed_stress_MPa<textarea aria-label={"Signed stress CSV "+(i+1)} value={b.csv} onChange={e=>setBlock(i,"csv",e.target.value)} rows={4} className="block w-full bg-slate-950 p-1"/></label>
      {blocks.length>1&&<button type="button" onClick={()=>setBlocks(blocks.filter((_,j)=>i!==j))}>Remove event</button>}</fieldset>)}
    <button type="button" onClick={()=>setBlocks([...blocks,empty()])} className="rounded bg-slate-700 px-2 py-1">Add separate event</button>
    <label className="block"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Reviewed: same hotspot/component, full event histories, no overlap or omitted transition; simultaneous loads already combined.</label>
    <button type="button" onClick={run} className="rounded bg-sky-800 px-3 py-1">Count cycles and calculate damage</button>
    {error&&<p role="alert">{error}</p>}{result&&!active&&<p>Result stale: source, exposure or curve edited.</p>}
    {active&&<div><strong>{active.status}</strong><p>Total damage: {active.totalDamage.toPrecision(8)}</p>
      {active.blockResults.map(b=><p key={b.sourceId}>{b.sourceId}: {b.cycles} cycles · damage {b.damage.toPrecision(6)}</p>)}
      <a download="reviewable-fatigue.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(active,null,2))}>Download fatigue receipt</a></div>}
  </section>;
}
