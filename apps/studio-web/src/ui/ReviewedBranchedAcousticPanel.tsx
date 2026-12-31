import {useState} from "react";
import type {AcousticNetworkPort,AcousticNetworkSpec,ReviewedBranchedAcousticResult} from "@g3d/core-contracts";
const example:AcousticNetworkSpec={fluidDensityKgM3:20,speedOfSoundMs:340,kinematicViscosityM2s:0,linePressurePa:4e6,
 nodes:[{id:"J",positionM:[0,0,0],bcKind:"internal"},{id:"X",positionM:[2,0,0],bcKind:"closed"},{id:"Y",positionM:[0,3,0],bcKind:"closed"},{id:"Z",positionM:[0,0,4],bcKind:"closed"}],
 pipes:[{id:"PX",startNode:0,endNode:1,innerDiameterMm:100,dampingFactor:.01},{id:"PY",startNode:0,endNode:2,innerDiameterMm:80,dampingFactor:.01},{id:"PZ",startNode:0,endNode:3,innerDiameterMm:60,dampingFactor:.01}],
 sources:[{nodeIndex:0,qReM3s:.001,qImM3s:.0003}],freqMinHz:1,freqMaxHz:90,numFreqSteps:20};
export function ReviewedBranchedAcousticPanel({port,initiallyOpen=false}:{port?:AcousticNetworkPort;initiallyOpen?:boolean}){
 const [text,setText]=useState(""),[source,setSource]=useState(""),[freq,setFreq]=useState(""),[caps,setCaps]=useState(""),[review,setReview]=useState(false);
 const [result,setResult]=useState<ReviewedBranchedAcousticResult>(),[key,setKey]=useState(""),[error,setError]=useState("");
 const current=JSON.stringify({text,source,freq,caps,review}),active=current===key?result:undefined;
 function run(){setResult(undefined);setError("");try{
  if(!port?.solveReviewedBranchedAcoustic||!review||!source.trim()||!freq.trim())throw Error("Review the source geometry and coherent forcing first.");
  setResult(port.solveReviewedBranchedAcoustic({sourceId:source,network:JSON.parse(text),frequencyHz:Number(freq),reviewedPhysicalCapNodeIds:caps.split(",").map(x=>x.trim()).filter(Boolean),sourceReviewed:review}));setKey(current);
 }catch(e){setError(String(e));}}
 return <details open={initiallyOpen||undefined} className="rounded border border-indigo-700 p-2 md:col-span-12"><summary className="font-bold">Reviewed branched acoustic phasor source</summary>
 <section aria-label="Reviewed branched acoustic source" className="space-y-2 mt-2">
 <p>Explicit pipe-only plane-wave source network, shared-frequency complex pressure and exact terminal cap pressure-force vectors. No generated structural supports, pressure envelope transfer, junction wall force or total stress.</p>
 <button type="button" className="rounded bg-slate-700 p-1" onClick={()=>{setText(JSON.stringify(example,null,2));setSource("Synthetic independently solvable 3D star");setFreq("17");setCaps("X,Y,Z");setReview(false);}}>Load explicit 3D star benchmark</button>
 <label>Reviewed source ID<input aria-label="Reviewed acoustic source ID" value={source} className="block w-full bg-slate-950 p-1" onChange={e=>setSource(e.target.value)}/></label>
 <label>Coherent frequency (Hz)<input aria-label="Coherent source frequency (Hz)" type="number" value={freq} onChange={e=>setFreq(e.target.value)} className="block w-full bg-slate-950 p-1"/></label>
 <label>Explicit physical cap node IDs (comma separated)<input aria-label="Reviewed cap node IDs" value={caps} onChange={e=>setCaps(e.target.value)} className="block w-full bg-slate-950 p-1"/></label>
 <label>Reviewed network JSON (coordinates, pipe IDs, properties, coherent sources)<textarea aria-label="Reviewed acoustic network JSON" value={text} rows={7} onChange={e=>setText(e.target.value)} className="block w-full bg-slate-950 p-1"/></label>
 <label className="block"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/> Reviewed exact pipe geometry, common frequency/phase, physical cap identities and plane-wave assumptions.</label>
 <button type="button" onClick={run} className="rounded bg-indigo-800 p-2">Solve reviewed branched phasor</button>
 {error&&<p role="alert">{error}</p>}{result&&!active&&<p>Result stale: reviewed source edited.</p>}
 {active&&<div><strong>{active.status}</strong><p>Maximum relative nodal flow residual {active.maxRelativeFlowResidual.toExponential(3)}.</p>
 {active.capSources.map(c=><p key={c.nodeId}>{c.nodeId}: signed real [{c.forceRealN.map(x=>x.toPrecision(4)).join(", ")}], imag [{c.forceImagN.map(x=>x.toPrecision(4)).join(", ")}] N</p>)}
 <a download="branched-acoustic-source.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(active,null,2))}>Download branched source receipt</a></div>}
 </section></details>;
}
