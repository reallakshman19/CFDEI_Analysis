import {useEffect,useRef,useState} from "react";
import type {PipeStressPort} from "@g3d/core-contracts";
import type {ShellSubmodelRenderData} from "@g3d/viewport-gpu";
import {tubeOverlay} from "./fitFipBenchmarks";
import {SURGE_ID,SURGE_MESHES,SURGE_STEPS,surgeTube,runSurgeBenchmark} from "./surgeBenchmark";
import {triggerTextDownload} from "../eiReportExporter";
export function SurgeBenchmarkPanel({beam,show3D}:{beam?:PipeStressPort;show3D:(d:ShellSubmodelRenderData|null)=>void}){
 const [view,setView]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[rows,setRows]=useState<Awaited<ReturnType<typeof runSurgeBenchmark>>[]>([]);
 const token=useRef(0),display=useRef(show3D);display.current=show3D;useEffect(()=>()=>{token.current++;display.current(null);},[]);
 const load=()=>{display.current(tubeOverlay(surgeTube));setView(true);};
 async function run(){if(!beam)return;const id=++token.current;setRows([]);setError("");setBusy(true);load();try{for(const step of SURGE_STEPS)for(const mesh of SURGE_MESHES){if(token.current!==id)return;const row=await runSurgeBenchmark(beam,step,mesh);if(token.current===id)setRows(a=>[...a,row]);}}catch(e){if(token.current===id)setError(String(e));}finally{if(token.current===id)setBusy(false);}}
 const complete=rows.length===6&&!busy,latest=rows.at(-1),curve=latest?.receipt.result.history??[],ref=latest?.reference.tip??[],mx=Math.max(1e-12,...ref.map(Math.abs),...curve.map(v=>Math.abs(v.tipAxialM)));
 const poly=(values:number[])=>values.map((v,i)=>`${10+300*i/70},${65-55*v/mx}`).join(" ");
 return <section aria-label="Surge transient benchmark">
 <p>CA-EI06 · 8 m, OD 219.1 mm, wall 8.18 mm, bore 202.74 mm. Reservoir pressure ±100 kPa step from 1 MPa gauge; fixed reservoir end, explicit blind cap. Intact liquid, zero initial flow, frictionless, c = 1000 m/s, 20 reaches.</p>
 <dl className="mf-benchmark-status"><div><dt>Hydraulics</dt><dd>RUST WASM MOC</dd></div><div><dt>CFD</dt><dd>NOT APPLICABLE</dd></div><div><dt>FEA</dt><dd>{complete?"FRESH AXIAL FE":"READY"}</dd></div><div><dt>Engineering</dt><dd>HOLD</dd></div></dl>
 <div className="mf-grid"><button disabled={busy} onClick={load}>Load to 3D</button><button disabled title="Hydraulic MOC, not 3D CFD">Run CFD</button><button disabled={busy||!beam?.solveCoherentSurgeCandidate} onClick={()=>void run()}>Run hydraulics → FEA</button></div>
 {view&&<><p className="mf-note">Isolated benchmark overlay · physical project unchanged</p><button onClick={()=>{display.current(null);setView(false);}}>Return to project canvas</button></>}
 {busy&&<p role="status">Executing signed case {rows.length+1} of 6…</p>}{error&&<p role="alert">{error}</p>}
 {rows.length>0&&<section aria-label="Surge transient benchmark result"><h3>{complete?(rows.every(r=>r.passed)?"PASS · numerical control only":"FAIL · review differences"):"PARTIAL"}</h3>
 <table className="mf-benchmark-table"><thead><tr><th>Step kPa</th><th>Mesh</th><th>Δp error Pa</th><th>Force error N</th><th>RMS %</th><th>Peak %</th><th>Check</th></tr></thead><tbody>{rows.map(r=><tr key={r.step+":"+r.mesh}><td>{r.step/1000}</td><td>{r.mesh}</td><td>{r.pressureErrorPa.toExponential(2)}</td><td>{r.forceErrorN.toExponential(2)}</td><td>{r.rmsPct.toFixed(3)}</td><td>{r.peakPct.toFixed(3)}</td><td>{r.passed?"PASS":"FAIL"}</td></tr>)}</tbody></table>
 {latest&&<><svg role="img" aria-label="Signed axial response versus independent reference" viewBox="0 0 320 130" className="w-full"><line x1="10" y1="65" x2="310" y2="65" stroke="#64748b"/><polyline points={poly(ref)} fill="none" stroke="#f59e0b"/><polyline points={poly(curve.map(v=>v.tipAxialM))} fill="none" stroke="#38bdf8"/></svg><p>Latest signed axial displacement (blue), independent 512-mode reference (amber), ±{(mx*1000).toFixed(4)} mm over 28 ms.</p></>}
 <p>Independent pressure reflection at 8 ms travel, signed cap force using bore area, exact modal ramp series. No 3D CFD, mean pressure prestress, FSI, bending, cavitation or fatigue qualification.</p><button onClick={()=>triggerTextDownload(SURGE_ID+".json",JSON.stringify({caseId:SURGE_ID,rows,complete,engineeringStatus:"HOLD_PHYSICAL_SURGE_FATIGUE",cfd:"NOT_APPLICABLE"}),"application/json")}>Export benchmark receipt</button></section>}
 </section>;
}
