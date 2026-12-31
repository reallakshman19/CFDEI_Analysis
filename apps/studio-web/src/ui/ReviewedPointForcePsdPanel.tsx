import {useState} from "react";
import type {NonlinearPipeStressSpec,PipeStressPort,ReviewedForceHistorySpec,ReviewedPointForcePsdResult,Vec3} from "@g3d/core-contracts";
type Receipt={key:string;result:ReviewedPointForcePsdResult;model:NonlinearPipeStressSpec};
export function ReviewedPointForcePsdPanel({spec,port}:{spec:NonlinearPipeStressSpec;port?:PipeStressPort}){
 const [history,setHistory]=useState<ReviewedForceHistorySpec>(),[fields,setFields]=useState<Record<string,string>>({}),[review,setReview]=useState(false),[receipt,setReceipt]=useState<Receipt>(),[error,setError]=useState("");
 const anchor=spec.supports.length===1&&spec.supports[0].kind==="anchor"?spec.supports[0].nodeIndex:-1;
 const eligible=spec.nodesM.length===2&&spec.elements.length===1&&[0,1].includes(anchor)&&!!spec.reviewedSource&&spec.elements[0].fittingKind==="straight"&&!spec.elements[0].physicalArc&&!spec.elements[0].physicalTaper&&spec.elements[0].pressurePa===0&&spec.elements[0].deltaTempC===0&&!spec.referenceCase;
 const node=eligible?spec.reviewedSource!.nodeIds[1-anchor]:"",position=eligible?spec.nodesM[1-anchor]:[0,0,0];
 const key=JSON.stringify({spec,history,fields,review}),active=receipt?.key===key?receipt:undefined;
 const labels=[["px","Reviewed source X (m)"],["py","Reviewed source Y (m)"],["pz","Reviewed source Z (m)"],["rx","Radial fiber X"],["ry","Radial fiber Y"],["rz","Radial fiber Z"],["mesh","PSD beam elements"],["eta","PSD loss factor"],["evidence","Reviewed point-force evidence"]] as const;
 function load(){
  // Explicit synthetic source at the current exact point; never a claimed FVM or measured force.
  setHistory({sourceId:"Synthetic coherent 1 Hz point-force example",frameId:"GLOBAL_MODEL_XYZ",pointOrPatchId:node,antiAliasAndFullRecordReviewed:true,segmentSamples:64,overlapSamples:0,
   samples:Array.from({length:64},(_,i)=>({timeS:i/8,forceN:[1000*Math.cos(2*Math.PI*i/8),200*Math.cos(2*Math.PI*i/8),100*Math.sin(2*Math.PI*i/8)]}))});
  const axis=spec.nodesM[1-anchor].map((x,i)=>x-spec.nodesM[anchor][i]),l=Math.hypot(...axis);
  const r:Vec3=Math.abs(axis[1]/l)<.99?[0,1,0]:[0,0,1],q=r.map((x,i)=>x-axis[i]/l*axis.reduce((s,v,j)=>s+v/l*r[j],0)) as Vec3,n=Math.hypot(...q);
  setFields({px:String(position[0]),py:String(position[1]),pz:String(position[2]),rx:String(q[0]/n),ry:String(q[1]/n),rz:String(q[2]/n),mesh:"16",eta:"0",evidence:"Synthetic exact reviewed end-point force control"});setReview(false);
 }
 async function imported(f:File){try{const raw=JSON.parse(await f.text());const data=raw.source??raw.history??raw;
  if(!data||!Array.isArray(data.samples)||typeof data.sourceId!=="string"||typeof data.frameId!=="string"||typeof data.pointOrPatchId!=="string")throw Error("Expected a reviewed force spectrum source receipt with raw signed XYZ samples.");
  setHistory(data);setReview(false);setReceipt(undefined);setError("");
 }catch(e){setError(String(e));}}
 function run(){setError("");setReceipt(undefined);try{
  if(!eligible||!history||!port?.solveReviewedPointForcePsd||!review||labels.some(([k])=>!fields[k]?.trim()))throw Error("Reviewed exact source point, location, radial fiber and bounded mesh required.");
  const v=(k:string)=>Number(fields[k]);
  const result=port.solveReviewedPointForcePsd(spec,{history,binding:{networkId:spec.reviewedSource!.networkId,nodeId:node,sourcePositionM:[v("px"),v("py"),v("pz")],
   radialDirection:[v("rx"),v("ry"),v("rz")],pointForceWithoutMomentReviewed:true,evidenceRef:fields.evidence},settings:{meshElements:v("mesh"),lossFactor:v("eta"),massModel:"AXIAL_METAL_ONLY_TRANSVERSE_ENTRAINED_CONTENTS"}});
  setReceipt({key,result,model:structuredClone(spec)});
 }catch(e){setError(String(e));}}
 return <details className="rounded border border-sky-800 p-2"><summary className="font-semibold text-sky-200">Coherent force PSD → nominal root stress · bounded beam FEA</summary>
  <section aria-label="Reviewed point-force stress spectrum" className="space-y-2 mt-2">
  {!eligible?<p>HOLD: one reviewed unprestressed slender straight member, anchored and free tip only.</p>:<>
   <p>Target node {node}, model position [{position.join(", ")}] m. Only a signed point force at this exact global model coordinate, no applied moment or patch-to-node approximation. Root normal stress at reviewed radial fiber; no weld SCF or fatigue qualification.</p>
   <button type="button" onClick={load} className="rounded bg-slate-700 p-1">Stage synthetic reviewed point-force PSD</button>
   <label>Import raw force spectrum receipt<input aria-label="Import point-force spectrum receipt" type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];if(f)void imported(f);}}/></label>
   {history&&<p>Source: {history.sourceId} · frame {history.frameId} · point {history.pointOrPatchId} · {history.samples.length} samples.</p>}
   <div className="grid grid-cols-2 gap-1">{labels.map(([k,l])=><label key={k}>{l}<input aria-label={l} value={fields[k]??""} type={k==="evidence"?"text":"number"} step="any" onChange={e=>{setFields({...fields,[k]:e.target.value});setReview(false);}} className="block w-full bg-slate-950 p-1"/></label>)}</div>
   <label className="block"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/> Reviewed exact source point, global XYZ, no force moment, source sampling and radial stress fiber.</label>
   <button type="button" onClick={run} className="rounded bg-sky-800 p-2">Solve coherent point-force stress PSD</button>
   {error&&<p role="alert">{error}</p>}{receipt&&!active&&<p>Result stale: source or model edited.</p>}
   {active&&<div role="region" aria-label="Point-force root stress receipt"><strong>{active.result.status}</strong><p>Nominal root RMS {active.result.rootStressRmsMpa.toPrecision(7)} MPa · {active.result.bins.length} frequency bins · equilibrium residual {active.result.maximumEquationResidual.toExponential(3)}.</p>
    <a download="point-force-root-stress.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(active,null,2))}>Download point-force stress receipt</a></div>}
  </>}
  </section></details>;
}
