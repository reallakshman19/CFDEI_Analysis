import {useState} from "react";
import type {AcousticNetworkSpec,NonlinearPipeStressSpec,Vec3} from "@g3d/core-contracts";
import {deriveReviewedClosedCapHarmonicForces,solveAcousticPhasorAtFrequencyTs,solveStraightPipeHarmonicCandidate,type StraightPipeHarmonicLoad,type StraightPipeHarmonicSettings} from "@g3d/solver-fea";

type Result=ReturnType<typeof solveStraightPipeHarmonicCandidate>;
interface Receipt {inputKey:string;model:NonlinearPipeStressSpec;source?:AcousticNetworkSpec;sourcePressure?:ReturnType<typeof solveAcousticPhasorAtFrequencyTs>;cap?:ReturnType<typeof deriveReviewedClosedCapHarmonicForces>;load:StraightPipeHarmonicLoad;settings:StraightPipeHarmonicSettings;result:Result;}
const labels:Record<string,string>={f:"Frequency (Hz)",n:"Beam elements",eta:"Loss factor",rx:"Real Fx (N peak)",ry:"Real Fy (N peak)",rz:"Real Fz (N peak)",ix:"Imag Fx (N peak)",iy:"Imag Fy (N peak)",iz:"Imag Fz (N peak)",c:"Sound speed (m/s)",p:"Mean acoustic pressure (Pa absolute)",nu:"Kinematic viscosity (m²/s)",damp:"Acoustic attenuation factor",qre:"Real volume flow (m³/s peak)",qim:"Imag volume flow (m³/s peak)"};
const numeric=(v:string|undefined,key:string)=>{if(v===undefined||!v.trim()||!Number.isFinite(Number(v)))throw Error(`Enter ${labels[key]}`);return Number(v);};
function HarmonicCenterline({receipt}:{receipt:Receipt}){
 const [phase,setPhase]=useState(0),[scale,setScale]=useState(25);
 const anchor=receipt.model.supports[0].nodeIndex,base=receipt.model.nodesM[anchor],θ=phase*Math.PI/180;
 const project=(v:Vec3):[number,number]=>[(v[0]-v[2])*.8660254038,v[1]-(v[0]+v[2])*.5];
 const orig=receipt.result.translations.map(p=>project(base.map((x,i)=>x+receipt.result.axis[i]*p.stationM) as Vec3));
 const shape=receipt.result.translations.map(p=>project(base.map((x,i)=>x+receipt.result.axis[i]*p.stationM+scale*(p.peakRealM[i]*Math.cos(θ)-p.peakImagM[i]*Math.sin(θ))) as Vec3));
 const all=[...orig,...shape],minX=Math.min(...all.map(p=>p[0])),maxX=Math.max(...all.map(p=>p[0])),minY=Math.min(...all.map(p=>p[1])),maxY=Math.max(...all.map(p=>p[1])),unit=Math.min(280/Math.max(maxX-minX,1e-6),100/Math.max(maxY-minY,1e-6));
 const points=(arr:[number,number][])=>arr.map(p=>`${20+(p[0]-minX)*unit},${120-(p[1]-minY)*unit}`).join(" ");
 return <div><p>Isometric centerline projection · display magnification {scale}× · phase {phase}°</p><svg role="img" aria-label="Harmonic centerline phase projection" viewBox="0 0 320 140" className="w-full rounded bg-slate-950"><polyline points={points(orig)} fill="none" stroke="#64748b" strokeDasharray="5 3" strokeWidth="2"/><polyline points={points(shape)} fill="none" stroke="#38bdf8" strokeWidth="2"/></svg><label>Phase (degrees)<input aria-label="Harmonic display phase" type="range" min="0" max="360" value={phase} onChange={e=>setPhase(Number(e.target.value))}/></label> <label>Magnification<input aria-label="Harmonic display magnification" type="range" min="1" max="100" value={scale} onChange={e=>setScale(Number(e.target.value))}/></label></div>;
}
export function StraightPipeHarmonicPanel({spec}:{spec:NonlinearPipeStressSpec}){
 const [mode,setMode]=useState<"mechanical"|"closed_cap">("mechanical"),[fields,setFields]=useState<Record<string,string>>({}),[review,setReview]=useState(false),[evidence,setEvidence]=useState(""),[receipt,setReceipt]=useState<Receipt|null>(null),[error,setError]=useState("");
 const key=JSON.stringify({spec,mode,fields,review,evidence});const shown=receipt?.inputKey===key?receipt:null;
 const anchor=spec.supports.length===1&&spec.supports[0].kind==="anchor"?spec.supports[0].nodeIndex:-1;
 const eligible=spec.nodesM.length===2&&spec.elements.length===1&&anchor>=0&&anchor<2&&!!spec.reviewedSource&&spec.elements[0].fittingKind==="straight"&&!spec.elements[0].physicalArc&&!spec.elements[0].physicalTaper&&spec.elements[0].pressurePa===0&&spec.elements[0].deltaTempC===0&&!spec.referenceCase;
 const num=(k:string)=>numeric(fields[k],k);
 const solve=()=>{setError("");setReceipt(null);try{
  if(!eligible||!review||!evidence.trim())throw Error("Explicit reviewed source, coherent force and evidence required");
  const settings:StraightPipeHarmonicSettings={meshElements:num("n"),lossFactor:num("eta"),massModel:"AXIAL_METAL_ONLY_TRANSVERSE_ENTRAINED_CONTENTS"};
  const nodeId=spec.reviewedSource!.nodeIds[1-anchor],frequencyHz=num("f");let source:AcousticNetworkSpec|undefined,sourcePressure:Receipt["sourcePressure"],cap:Receipt["cap"],load:StraightPipeHarmonicLoad;
  if(mode==="closed_cap"){
   const m=spec.elements[0];source={fluidDensityKgM3:m.fluidDensityKgM3,speedOfSoundMs:num("c"),kinematicViscosityM2s:num("nu"),linePressurePa:num("p"),nodes:spec.nodesM.map((positionM,i)=>({positionM,id:spec.reviewedSource!.nodeIds[i],bcKind:i===anchor?("internal" as const):("closed" as const)})),pipes:[{id:m.id,startNode:m.startNode,endNode:m.endNode,innerDiameterMm:m.outerDiameterMm-2*m.wallThicknessMm,dampingFactor:num("damp")}],sources:[{nodeIndex:anchor,qReM3s:num("qre"),qImM3s:num("qim")}],freqMinHz:frequencyHz,freqMaxHz:frequencyHz,numFreqSteps:20};
   sourcePressure=solveAcousticPhasorAtFrequencyTs(source,frequencyHz);cap=deriveReviewedClosedCapHarmonicForces(source,sourcePressure,spec,[{nodeId,memberId:m.id,evidenceRef:evidence,physicalClosedCap:true}]);
   load={nodeId,frequencyHz,peakForceRealN:cap.loads[0].peakForceRealN,peakForceImagN:cap.loads[0].peakForceImagN,evidenceRef:evidence};
  }else load={nodeId,frequencyHz,peakForceRealN:[num("rx"),num("ry"),num("rz")],peakForceImagN:[num("ix"),num("iy"),num("iz")],evidenceRef:evidence};
  const result=solveStraightPipeHarmonicCandidate(spec,load,settings);setReceipt({inputKey:key,model:structuredClone(spec),source,sourcePressure,cap,load,settings,result});
 }catch(e){setError(e instanceof Error?e.message:String(e));}};
 const inputs=(keys:string[])=>keys.map(k=><label key={k} className="space-y-0.5">{labels[k]}<input aria-label={labels[k]} type="number" step="any" value={fields[k]??""} onChange={e=>{setFields(f=>({...f,[k]:e.target.value}));setReview(false);}} className="block w-full rounded bg-slate-950 border border-slate-700 p-1"/></label>);
 const exportReceipt=()=>{if(!shown)return;const a=document.createElement("a"),u=URL.createObjectURL(new Blob([JSON.stringify({schema:"g3d/coherent-harmonic-candidate-v1",...shown},null,2)+"\n"],{type:"application/json"}));a.href=u;a.download="coherent-harmonic-candidate.json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 const showVec=(v:Vec3)=>v.map(x=>(x*1000).toExponential(5)).join(", ");
 return <details className="rounded border border-sky-800 p-2"><summary className="font-semibold text-sky-200">Coherent harmonic response · bounded beam FEA</summary><section aria-label="Coherent harmonic response" className="space-y-2 mt-2">
  {!eligible?<p className="text-amber-200">HOLD: requires a reviewed, unprestressed slender straight pipe with one fixed end and one free end.</p>:<>
   <p>Reviewed member {spec.elements[0].id} · driven node {spec.reviewedSource!.nodeIds[1-anchor]}. Linear Euler–Bernoulli, explicit transverse entrained mass, axial metal-only, no FSI, prestress or fatigue qualification.</p>
   <label>Excitation <select aria-label="Harmonic excitation" value={mode} onChange={e=>{setMode(e.target.value as typeof mode);setReview(false);}} className="rounded bg-slate-950 border border-slate-700 p-1"><option value="mechanical">Mechanical nodal phasor</option><option value="closed_cap">Acoustic pressure on physical closed cap</option></select></label>
   {mode==="mechanical"&&<button type="button" onClick={()=>{setFields({f:"2",n:"16",eta:"0",rx:"1000",ry:"200",rz:"0",ix:"0",iy:"0",iz:"100"});setEvidence("CA-EI05 analytical coherent load example");setReview(false);}} className="rounded border border-slate-600 p-1">Stage CA-EI05 example forces</button>}
   <div className="grid grid-cols-2 gap-1">{inputs(["f","n","eta",...(mode==="mechanical"?["rx","ry","rz","ix","iy","iz"]:["c","p","nu","damp","qre","qim"])])}</div>
   <label>Source / physical cap evidence<input aria-label="Source evidence" value={evidence} onChange={e=>{setEvidence(e.target.value);setReview(false);}} className="block w-full rounded border border-slate-700 bg-slate-950 p-1"/></label>
   <label className="flex gap-2"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/>I reviewed the coherent excitation, model and assumptions{mode==="closed_cap"?", including the actual physical closed cap and mean-pressure omission":""}.</label>
   <button type="button" disabled={!review} onClick={solve} className="rounded bg-sky-700 p-2 disabled:opacity-40">Solve coherent harmonic candidate</button>
   {error&&<p role="alert" className="text-rose-200">{error}</p>}
   {shown&&<div aria-label="Harmonic result receipt" role="region" className="space-y-1 rounded border border-slate-600 p-2"><p>Signed peak displacement (mm), global XYZ</p><div data-testid="harmonic-tip-real-mm">Real: {showVec(shown.result.tipRealM)}</div><div data-testid="harmonic-tip-imag-mm">Imag: {showVec(shown.result.tipImagM)}</div><p>Instantaneous peak vector magnitude: {(shown.result.tipPeakMagnitudeM*1000).toFixed(5)} mm</p><p>Equation residual {shown.result.equationResidual.toExponential(3)}; {shown.result.meshElements} beam elements.</p><HarmonicCenterline receipt={shown}/><button type="button" onClick={exportReceipt} className="rounded border border-slate-600 p-1">Export coherent harmonic receipt</button></div>}
  </>}
 </section></details>;
}
