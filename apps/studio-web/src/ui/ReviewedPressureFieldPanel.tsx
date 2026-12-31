import {useState} from "react";
import type {FluidDynamicsPort,ReviewedPressureFieldSpec,ReviewedPressureFieldResult} from "@g3d/core-contracts";
export function ReviewedPressureFieldPanel({engine}:{engine?:FluidDynamicsPort}){
 const [raw,setRaw]=useState(""),[review,setReview]=useState(false),[result,setResult]=useState<ReviewedPressureFieldResult>(),[key,setKey]=useState(""),[err,setErr]=useState("");
 const current=JSON.stringify({raw,review}),active=key===current?result:undefined;
 function load(){const example:ReviewedPressureFieldSpec={sourceId:"Synthetic pressure datum control",meshId:"synthetic three cells",fieldName:"p",basis:"KINEMATIC_GAUGE_M2S2",referenceAbsolutePa:100000,densityKgM3:1000,vaporPressurePa:100000,temperatureK:373.15,pressureUncertaintyPa:10,fullFieldAndDatumReviewed:false,expectedCellCount:3,cells:[{cellId:"A",positionM:[0,0,0],volumeM3:1,pressure:.02},{cellId:"B",positionM:[1,0,0],volumeM3:2,pressure:-.005},{cellId:"C",positionM:[2,0,0],volumeM3:3,pressure:-.02}]};setRaw(JSON.stringify(example,null,2));setReview(false);}
 function run(){setResult(undefined);setErr("");try{if(!review||!engine?.reviewPressureField)throw Error("Review absolute datum, complete mesh field, temperature and vapor basis first.");const input:ReviewedPressureFieldSpec=JSON.parse(raw);setResult(engine.reviewPressureField({...input,fullFieldAndDatumReviewed:review}));setKey(current);}catch(e){setErr(String(e));}}
 const display=active?.cells.filter((_,i)=>i%Math.max(1,Math.ceil(active.cells.length/1000))===0)??[];
 const xy=display.map(c=>[c.positionM[0]-.5*c.positionM[2],c.positionM[1]+.5*c.positionM[2]]),xmin=Math.min(...xy.map(x=>x[0])),xmax=Math.max(...xy.map(x=>x[0])),ymin=Math.min(...xy.map(x=>x[1])),ymax=Math.max(...xy.map(x=>x[1]));
 const scale=active?Math.min(280/Math.max(1e-9,xmax-xmin),100/Math.max(1e-9,ymax-ymin)):1;
 return <section aria-label="Reviewed absolute pressure vapor map" className="space-y-2 rounded border border-slate-700 p-3 md:col-span-12">
 <h3 className="font-bold">Cavitation / flashing pressure-field diagnostic</h3>
 <p>Review spatial absolute pressure vs vapor pressure at declared temperature. Explicit kinematic or dynamic gauge datum; p_rgh not accepted. Below-vapor cells hold phase-change qualification. No cavity volume, erosion, vapor fraction or fatigue prediction.</p>
 <button type="button" className="rounded bg-slate-700 p-1" onClick={load}>Load synthetic pressure-datum benchmark</button>
 <label>Import reviewed pressure field JSON<input type="file" aria-label="Import pressure field JSON" accept=".json" onChange={async e=>{const f=e.target.files?.[0];if(f){setRaw(await f.text());setReview(false);}}}/></label>
 <label>Source field and reviewed datum JSON<textarea aria-label="Pressure field source JSON" rows={6} value={raw} onChange={e=>{setRaw(e.target.value);setReview(false);}} className="block w-full bg-slate-950 p-1"/></label>
 <label className="block"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/> Reviewed full pressure field, pressure basis/reference, cell count, temperature, vapor pressure and uncertainty.</label>
 <button type="button" onClick={run} className="rounded bg-sky-800 p-2">Map pressure vapor margin</button>
 {err&&<p role="alert">{err}</p>}{result&&!active&&<p>Result stale: pressure/datum edited.</p>}
 {active&&<div><strong>{active.status}</strong><p>Minimum {active.minAbsolutePa.toPrecision(8)} Pa abs, cell {active.minCellId}; below-vapor volume {active.subsaturationVolumeM3.toPrecision(6)} m³; uncertainty volume {active.nearSaturationVolumeM3.toPrecision(6)} m³.</p>
 <svg role="img" aria-label="Pressure vapor margin spatial projection" viewBox="0 0 320 140" className="w-full max-h-40 bg-slate-950">{display.map((p,i)=><circle key={p.cellId} cx={20+(xy[i][0]-xmin)*scale} cy={120-(xy[i][1]-ymin)*scale} r={3} fill={p.class==="BELOW"?"#f87171":p.class==="UNCERTAIN"?"#fbbf24":"#34d399"}/>)}</svg>
 <p>Display {display.length}/{active.cells.length} cells; all cells included in computation. Red below, amber within uncertainty, green above.</p><a download="pressure-vapor-map.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(active,null,2))}>Download pressure vapor receipt</a></div>}
 </section>;
}
