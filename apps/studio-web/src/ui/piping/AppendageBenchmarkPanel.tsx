import {useRef,useEffect,useState} from "react";
import type {DynamicsCheckPort} from "@g3d/core-contracts";
import type {ShellSubmodelRenderData} from "@g3d/viewport-gpu";
import {tubeOverlay} from "./fitFipBenchmarks";
import {APPENDAGE_ID,APPENDAGE_TIPS,APPENDAGE_LOADS,APPENDAGE_MESHES,appendageTube,runAppendage} from "./appendageBenchmark";
import {triggerTextDownload} from "../eiReportExporter";
export function AppendageBenchmarkPanel({engine,show3D}:{engine?:DynamicsCheckPort;show3D:(d:ShellSubmodelRenderData|null)=>void}){
 const [view,setView]=useState(false),[busy,setBusy]=useState(false),[rows,setRows]=useState<ReturnType<typeof runAppendage>[]>([]),[error,setError]=useState("");
 const token=useRef(0),display=useRef(show3D);display.current=show3D;useEffect(()=>()=>{token.current++;display.current(null);},[]);
 const load=()=>{display.current(tubeOverlay(appendageTube));setView(true);};
 async function run(){if(!engine)return;const id=++token.current;setRows([]);setError("");setBusy(true);load();try{for(const tip of APPENDAGE_TIPS)for(const w of APPENDAGE_LOADS)for(const n of APPENDAGE_MESHES){await new Promise(r=>setTimeout(r,0));if(token.current!==id)return;const row=runAppendage(engine,tip,w,n);setRows(a=>[...a,row]);}}catch(e){if(token.current===id)setError(String(e));}finally{if(token.current===id)setBusy(false);}}
 const complete=rows.length===12&&!busy,latest=rows.at(-1),poly=latest?.result.stations.map(s=>`${10+300*s.stationM/.6},${90-75*s.wetModeShape}`).join(" ");
 return <section aria-label="Uniform appendage benchmark">
 <p>CA-EI08 · synthetic 600 mm × 30/10 mm uniform cantilever, E 193 GPa, metal 8000 kg/m³, contained and external liquid 1000 kg/m³, added-mass coefficient 1. 0 and 2 kg tip masses; ±100 N/m distributed load.</p>
 <dl className="mf-benchmark-status"><div><dt>CFD</dt><dd>NOT APPLICABLE</dd></div><div><dt>FEA</dt><dd>{complete?"FRESH TYPESCRIPT FE":"READY"}</dd></div><div><dt>Engineering</dt><dd>HOLD</dd></div></dl>
 <div className="mf-grid"><button disabled={busy} onClick={load}>Load to 3D</button><button disabled>Run CFD</button><button disabled={busy||!engine?.solveLocalAppendageFe} onClick={()=>void run()}>Run FEA</button></div>
 {view&&<><p className="mf-note">Isolated benchmark overlay · physical project unchanged</p><button onClick={()=>{display.current(null);setView(false);}}>Return to project canvas</button></>}
 {busy&&<p role="status">Executing uniform beam case {rows.length+1} / 12…</p>}{error&&<p role="alert">{error}</p>}
 {rows.length>0&&<section aria-label="Uniform appendage benchmark result"><h3>{complete?(rows.every(r=>r.passed)?"PASS · numerical control only":"FAIL · review differences"):"PARTIAL"}</h3>
 <table className="mf-benchmark-table"><thead><tr><th>kg</th><th>N/m</th><th>Mesh</th><th>Dry Hz</th><th>Wet Hz</th><th>Tip mm</th><th>Root MPa</th><th>Check</th></tr></thead><tbody>{rows.map(r=><tr key={r.tip+":"+r.load+":"+r.mesh}><td>{r.tip}</td><td>{r.load}</td><td>{r.mesh}</td><td>{r.result.dryFrequencyHz.toFixed(3)}</td><td>{r.result.wetFrequencyHz.toFixed(3)}</td><td>{(r.result.staticTipM*1000).toFixed(4)}</td><td>{(r.result.signedRootStressPa/1e6).toFixed(3)}</td><td>{r.passed?"PASS":"FAIL"}</td></tr>)}</tbody></table>
 {latest&&<><svg role="img" aria-label="Normalized first wet bending mode" viewBox="0 0 320 100" className="w-full"><line x1="10" y1="90" x2="310" y2="90" stroke="#64748b"/><polyline points={poly} fill="none" stroke="#38bdf8"/></svg><p>Latest normalized wet mode, two degenerate transverse modes. Maximum reference error {Math.max(...latest.checks.map(c=>c.errorPct)).toExponential(3)}%; signed root moment {latest.result.signedRootMomentNm.toFixed(4)} N·m.</p></>}
 <p>Independent continuous beam end-mass eigenfrequencies, distributed load deflection, root moment and surface stress. No tapered well, concentrated tip force, mounting flexibility, wake CFD, weld hotspot, PTC or fatigue qualification.</p><button onClick={()=>triggerTextDownload(APPENDAGE_ID+".json",JSON.stringify({caseId:APPENDAGE_ID,rows,complete,engineeringStatus:"HOLD_WELD_WAKE_MOUNTING_FATIGUE",cfd:"NOT_APPLICABLE"}),"application/json")}>Export benchmark receipt</button></section>}
 </section>;
}
