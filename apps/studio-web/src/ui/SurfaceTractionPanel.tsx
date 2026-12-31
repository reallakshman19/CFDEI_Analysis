import {TransferCheck} from "./piping/EvidencePanels";
import {SurfaceTractionDynamicPanel} from "./SurfaceTractionDynamicPanel";
import {SurfaceTractionShellPanel} from "./SurfaceTractionShellPanel";
import {useState} from "react";
import type {FluidDynamicsPort,SurfaceTractionSource,SurfaceTractionReceipt,Vec3} from "@g3d/core-contracts";
const triplet=(v:Vec3)=>v.map(x=>x.toExponential(4)).join(", ");
export function SurfaceTractionPanel({engine}:{engine?:FluidDynamicsPort}){
 const [raw,setRaw]=useState(""),[review,setReview]=useState(false),[result,setResult]=useState<SurfaceTractionReceipt>(),[key,setKey]=useState(""),[error,setError]=useState("");
 const current=JSON.stringify({raw,review}),active=key===current?result:undefined;
 function load(){
  const positions:Vec3[]=[[0,0,0],[2,0,0],[2,1,0],[0,1,0]];
  const v=positions.map((positionM,i)=>({id:"p"+i,positionM}));
  const example:SurfaceTractionSource={sourceId:"Synthetic uniform face resultant",sourceMeshId:"synthetic interface",targetMeshId:"synthetic offset section",frameId:"Global XYZ (m)",patchId:"face-a",evidenceRef:"Hand F=(2,-4,10) N; M=(5,-10,-5) N m",timeS:0,loadBasis:"TOTAL_TRACTION",pressureBasis:"synthetic signed force; no physical CFD",fullPatchReviewed:false,expectedFaceCount:1,maxOffsetM:.05,momentOriginM:[0,0,0],sourceVertices:v,sourceFaces:[{id:"A",vertices:["p0","p1","p2","p3"],forceN:[2,-4,10],centroidM:[1,.5,0]}],targetNodes:v.map(x=>({id:"n"+x.id,sourceVertexId:x.id,positionM:[x.positionM[0],x.positionM[1],.05]})),targetFaces:[{sourceFaceId:"A",nodes:["np0","np1","np2","np3"]}],referenceForceN:[2,-4,10],referenceMomentNm:[5,-10,-5]};
  setRaw(JSON.stringify(example,null,2));setReview(false);
 }
 function run(){setResult(undefined);setError("");try{if(!review||!engine?.transferSurfaceTraction)throw Error("Review the exact complete source patch and target mapping first.");
  const data:SurfaceTractionSource=JSON.parse(raw);setResult(engine.transferSurfaceTraction({...data,fullPatchReviewed:review}));setKey(current);}catch(e){setError(String(e));}}
 const pts=active?.nodalLoads.filter((_,i)=>i%Math.max(1,Math.ceil(active.nodalLoads.length/700))===0)??[],xy=pts.map(n=>[n.positionM[0]-.5*n.positionM[2],n.positionM[1]+.5*n.positionM[2]]);
 const minX=Math.min(...xy.map(p=>p[0])),minY=Math.min(...xy.map(p=>p[1])),sc=Math.min(280/Math.max(1e-12,Math.max(...xy.map(p=>p[0]))-minX),100/Math.max(1e-12,Math.max(...xy.map(p=>p[1]))-minY));
 const largest=Math.max(1e-30,...pts.map(p=>Math.hypot(...p.forceN)));
 return <section aria-label="Reviewed distributed surface traction" className="space-y-2 rounded border border-slate-700 p-3 md:col-span-12">
  <h3 className="font-bold">Distributed CFD traction to explicit structural interface</h3>
  <p>Conforming face correspondence only; preserves signed force, moment and discrete virtual work with explicit offset couples. No nearest-node inference. Pressure-only and total traction are different sources. Not a coupled FSI solve or fatigue verdict.</p>
  <button className="rounded bg-slate-700 p-1" type="button" onClick={load}>Load offset-face hand benchmark</button>
  <label className="block">Import reviewed source and target JSON<input type="file" aria-label="Import reviewed surface traction JSON" accept=".json" onChange={async e=>{const f=e.target.files?.[0];if(f){if(f.size>30_000_000){setError("Source exceeds 30 MB review limit.");return;}setRaw(await f.text());setReview(false);}}}/></label>
  <label>Source and explicit target pairing JSON<textarea aria-label="Surface traction source JSON" value={raw} rows={6} onChange={e=>{setRaw(e.target.value);setReview(false);}} className="block w-full bg-slate-950 p-1"/></label>
  <label className="block"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/> Reviewed complete patch, signed SI forces, common frame, target identities, physical offset and independent force/moment reference.</label>
  <button type="button" className="rounded bg-sky-800 p-2" onClick={run}>Transfer reviewed surface traction</button>
  {error&&<p role="alert">{error}</p>}{result&&!active&&<p>Result stale: source or pairing edited.</p>}
  {active&&<div><strong>{active.status}</strong><p>{active.source.loadBasis} · {active.source.expectedFaceCount} faces · {active.nodalLoads.length} nodes</p>
   <p>Source F [{triplet(active.sourceForceN)}] N, M [{triplet(active.sourceMomentNm)}] N·m</p>
   <p>Target F [{triplet(active.targetForceN)}] N, M [{triplet(active.targetMomentNm)}] N·m</p>
   <p>Reference error F {active.referenceForceErrorPct.toExponential(2)}%, M {active.referenceMomentErrorPct.toExponential(2)}%; virtual work {active.virtualWorkResidualRelative.toExponential(2)}.</p>
   <svg role="img" aria-label="Projected target interface force vectors" viewBox="0 0 320 140" className="w-full max-h-40 bg-slate-950">{pts.map((p,i)=>{const x=20+(xy[i][0]-minX)*sc,y=120-(xy[i][1]-minY)*sc;return <g key={p.id}><circle cx={x} cy={y} r={1.5} fill="#94a3b8"/><line x1={x} y1={y} x2={x+15*(p.forceN[0]-.5*p.forceN[2])/largest} y2={y-15*(p.forceN[1]+.5*p.forceN[2])/largest} stroke="#38bdf8"/></g>;})}</svg>
   <p>Preview {pts.length}/{active.nodalLoads.length} nodes; all loads exported. Offset couple included, not shown in projection.</p>
   <button type="button" className="text-sky-300 underline" onClick={()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(active,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="surface-traction-transfer.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Download surface traction receipt</button></div>}
 {active&&<SurfaceTractionShellPanel key={key} engine={engine} receipt={active}/>}
 <details className="mf"><summary>Check paired CFD and FEA work histories</summary>
   <div className="mf-panel mf-wide"><TransferCheck work/></div>
 </details>
 <SurfaceTractionDynamicPanel engine={engine}/>
 </section>;
}
