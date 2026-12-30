import {useState} from "react";
import type {FluidDynamicsPort,SignedWeldGaugeSource,SignedWeldGaugeResult} from "@g3d/core-contracts";
export function SignedWeldGaugePanel({engine}:{engine?:FluidDynamicsPort}){
 const [raw,setRaw]=useState(""),[review,setReview]=useState(false),[result,setResult]=useState<SignedWeldGaugeResult>(),[key,setKey]=useState(""),[error,setError]=useState("");
 const current=JSON.stringify({raw,review}),active=key===current?result:undefined;
 function load(){const input:SignedWeldGaugeSource={sourceId:"Synthetic signed linear gradient",meshId:"hand",loadCaseId:"case:reverse",frameId:"Global XYZ",weldLineId:"ideal line",evidenceRef:"Hand signed gradient from -104 to -110 MPa",methodBasis:"Explicit two-point linear extrapolation; no design code claim",reviewConfirmed:false,wallThicknessM:.01,toePositionM:[0,0,0],onSurfacePathDirection:[1,0,0],surfaceNormal:[0,0,1],surface:"TOP",gauges:[{positionM:[.004,0,0],stressPa:[-104e6,0,0,0,0,0]},{positionM:[.01,0,0],stressPa:[-110e6,0,0,0,0,0]}]};setRaw(JSON.stringify(input,null,2));setReview(false);}
 function run(){setError("");setResult(undefined);try{if(!review||!engine?.extrapolateSignedWeldGauge)throw Error("Review signed tensor source and physical gauge path first.");const s:SignedWeldGaugeSource=JSON.parse(raw);setResult(engine.extrapolateSignedWeldGauge({...s,reviewConfirmed:review}));setKey(current);}catch(e){setError(String(e));}}
 return <section aria-label="Signed local weld gauge extrapolation" className="space-y-2 rounded border border-slate-700 p-3 md:col-span-12">
  <h3 className="font-bold">Signed local surface stress · weld path candidate</h3><p>Two reviewed physical gauge coordinates, same signed global stress tensor frame and surface; project onto the in-surface direction normal to the weld line and extrapolate to the toe. Not a von Mises or absolute-peak extrapolation; no code fatigue claim or notch stress.</p>
  <button type="button" className="rounded bg-slate-700 p-1" onClick={load}>Load signed hand benchmark</button>
  <label className="block">Import signed gauge JSON<input type="file" aria-label="Import signed weld gauge JSON" accept=".json" onChange={async e=>{const f=e.target.files?.[0];if(f){setRaw(await f.text());setReview(false);}}}/></label>
  <label>Gauge source JSON<textarea aria-label="Signed weld gauge source JSON" rows={6} value={raw} onChange={e=>{setRaw(e.target.value);setReview(false);}} className="block w-full bg-slate-950 p-1"/></label>
  <label className="block"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/> Reviewed physical toe, side, in-surface weld-normal direction, material thickness and signed tensor provenance.</label>
  <button type="button" className="rounded bg-sky-800 p-2" onClick={run}>Extrapolate signed weld gauge</button>
  {error&&<p role="alert">{error}</p>}{result&&!active&&<p>Result stale: source edited.</p>}
  {active&&<div><strong>{active.status}</strong><p>Gauge distances {active.distancesOverThickness.map(v=>v.toFixed(3)).join(", ")} t; signed stress {active.signedGaugePa.map(v=>(v/1e6).toPrecision(5)).join(", ")} MPa; signed toe {(active.signedToePa/1e6).toPrecision(6)} MPa.</p>
   <a download="signed-weld-gauge.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(active,null,2))}>Download signed weld gauge receipt</a></div>}
 </section>;
}
