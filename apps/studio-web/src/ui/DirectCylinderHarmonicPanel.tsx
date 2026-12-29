import {useState,useRef} from "react";
import type {DirectCylinderHarmonicSpec,DirectCylinderHarmonicResult,ShellPsdPort} from "@g3d/core-contracts";
import type {ShellSubmodelRenderData} from "@g3d/viewport-gpu";
const fields=[["outerDiameterMm","Cylinder OD (mm)"],["wallThicknessMm","Cylinder wall (mm)"],["lengthM","Cylinder length (m)"],
 ["youngsModulusPa","Shell E (Pa)"],["poissonsRatio","Shell Poisson ratio"],["densityKgM3","Shell density (kg/m³)"],["frequencyHz","Harmonic pressure frequency (Hz)"],
 ["lossFactor","Structural loss factor"],["pressureRealPa","Peak real pressure (Pa)"],["pressureImagPa","Peak imaginary pressure (Pa)"],
 ["circumferenceCells","Circumferential cells"],["axialCells","Axial shell cells"]] as const;
const example={sourceId:"Synthetic uniform breathing shell benchmark",outerDiameterMm:"505",wallThicknessMm:"5",lengthM:"0.5",youngsModulusPa:"200000000000",poissonsRatio:"0.3",densityKgM3:"7850",
 frequencyHz:"1684.2618073150788",lossFactor:"0.02",pressureRealPa:"100000",pressureImagPa:"0",circumferenceCells:"48",axialCells:"4",circumferentialOrder:"0"};
export function DirectCylinderHarmonicPanel({engine,onDisplay,onClose}:{engine?:ShellPsdPort;onDisplay?:(data:ShellSubmodelRenderData|null,fit?:boolean)=>void;onClose:()=>void}){
 const [fieldsData,setFields]=useState<Record<string,string>>({sourceId:"",circumferentialOrder:"",...Object.fromEntries(fields.map(([k])=>[k,""]))}),[review,setReview]=useState(false),
 [result,setResult]=useState<DirectCylinderHarmonicResult>(),[key,setKey]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[phase,setPhase]=useState(0),[magnification,setMagnification]=useState(100);
 const current=JSON.stringify({fieldsData,review}),active=current===key?result:undefined;const latest=useRef(current);latest.current=current;
 function edit(k:string,v:string){setFields({...fieldsData,[k]:v});setReview(false);onDisplay?.(null);}
 async function run(){setResult(undefined);setError("");try{
  if(!review||!engine?.solveDirectCylinderHarmonic||Object.values(fieldsData).some(v=>!v.trim()))throw Error("Reviewed source, geometry, physical properties and mesh required.");
  setBusy(true);const request={sourceId:fieldsData.sourceId,circumferentialOrder:Number(fieldsData.circumferentialOrder),reviewConfirmed:true,...Object.fromEntries(fields.map(([k])=>[k,Number(fieldsData[k])]))} as unknown as DirectCylinderHarmonicSpec;
  const x=await engine.solveDirectCylinderHarmonic(request);if(latest.current===current){setResult(x);setKey(current);}
 }catch(e){setError(String(e));}finally{setBusy(false);}}
 function display(){
  if(!active||!onDisplay)return;const a=phase*Math.PI/180,cs=Math.cos(a),sn=Math.sin(a),n=active.nodeCoordsM.length/3;
  const disp=Float32Array.from({length:n*3},(_,i)=>active.realU[6*Math.floor(i/3)+i%3]*cs-active.imagU[6*Math.floor(i/3)+i%3]*sn);
  const vm=(r:number[],im:number[])=>{const [x,y,t]=r.map((v,i)=>v*cs-im[i]*sn);return Math.sqrt(x*x-x*y+y*y+3*t*t);};
  const nodalVonMisesF32=Float32Array.from({length:n},(_,i)=>Math.max(vm(active.realTop[i],active.imagTop[i]),vm(active.realBottom[i],active.imagBottom[i])));
  onDisplay({nodeCoordsF32:Float32Array.from(active.nodeCoordsM),quadConnU32:Uint32Array.from(active.quads),elemRegion:new Uint8Array(active.quads.length/4),weldToeRing:new Uint32Array(),nodalDispF32:disp,nodalVonMisesF32,deformScale:magnification},true);onClose();
 }
 return <section className="space-y-2 rounded border border-sky-700 p-3 md:col-span-12" aria-label="Direct 3D shell harmonic candidate">
 <h3 className="font-bold">Direct complex 3D MITC4 shell · isolated Rust WASM</h3>
 <p>Standalone thin smooth cylinder, explicit plane-strain axial restraint, signed normal face pressure and structural loss factor. Instantaneous phase stress only; no weld, bending discontinuity or fatigue acceptance. Nonuniform orders remain prototype controls.</p>
 <button type="button" onClick={()=>{setFields(example);setReview(false);onDisplay?.(null);}} className="rounded bg-slate-700 p-1">Load direct cylinder benchmark</button>
 <label>Pressure source ID<input aria-label="Direct shell source ID" value={fieldsData.sourceId} onChange={e=>edit("sourceId",e.target.value)} className="block w-full bg-slate-950 p-1"/></label>
 <div className="grid grid-cols-2 gap-2">{fields.map(([k,l])=><label key={k}>{l}<input aria-label={l} type="number" step="any" value={fieldsData[k]} onChange={e=>edit(k,e.target.value)} className="block w-full bg-slate-950 p-1"/></label>)}
 <label>Circumferential pressure order<select aria-label="Circumferential pressure order" value={fieldsData.circumferentialOrder} onChange={e=>edit("circumferentialOrder",e.target.value)} className="block w-full bg-slate-950 p-1"><option value="">Choose order</option>{[0,2,4,6].map(v=><option key={v}>{v}</option>)}</select></label></div>
 <label className="block"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/> Reviewed geometry, coherent pressure source, material, boundary assumptions and frequency.</label>
 <button type="button" onClick={()=>onDisplay?.(null)} className="rounded bg-slate-700 p-1">Clear shell overlay</button>
 <button type="button" disabled={busy} className="rounded bg-sky-800 p-2" onClick={()=>void run()}>{busy?"Solving isolated shell worker...":"Solve direct 3D shell harmonic"}</button>
 {error&&<p role="alert">{error}</p>}{result&&!active&&<p>Result stale: reviewed inputs edited.</p>}{active&&<div role="region" aria-label="Direct shell harmonic receipt"><strong>{active.status}</strong><p>{active.runtime} · {active.nodeCoordsM.length/3} nodes · {active.quads.length/4} quads · signed radial real {(active.radialRealM*1e6).toPrecision(7)} µm, imaginary {(active.radialImagM*1e6).toPrecision(7)} µm · residual {active.relativeEquationResidual.toExponential(3)}</p>
 <label>Display phase (degrees)<input aria-label="Direct shell display phase" type="range" min="0" max="360" value={phase} onChange={e=>setPhase(Number(e.target.value))}/>{phase}</label><label> Magnification<input aria-label="Direct shell deformation scale" type="range" min="0" max="1000" value={magnification} onChange={e=>setMagnification(Number(e.target.value))}/>{magnification}×</label>
 <button type="button" onClick={display} className="rounded bg-indigo-800 p-1">Show instantaneous stress in shared 3D canvas</button>
 <div><a download="direct-shell-harmonic.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(active,null,2))}>Download direct shell receipt</a></div></div>}
 </section>;
}
