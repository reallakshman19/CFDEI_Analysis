import {useEffect,useRef,useState} from "react";
import type {CfdExporterPort,PipeStressPort} from "@g3d/core-contracts";
import type {ShellSubmodelRenderData} from "@g3d/viewport-gpu";
import {FIT_FIP_MESHES,FIT_PSD_ID,FIT_ROUND_ID,physicalTube,tubeOverlay,solveFitPsd,solveFipCap} from "./fitFipBenchmarks";
import {loadRoundPipe,roundPipeReplay,roundPipeDeck,type RoundPacket} from "./fitRoundPipeBenchmark";
import {triggerTextDownload} from "../eiReportExporter";
type Row=ReturnType<typeof solveFitPsd>|ReturnType<typeof solveFipCap>;
export function FitFipBenchmarkPanel({id,beam,exporter,show3D}:{id:string;beam?:PipeStressPort;exporter?:CfdExporterPort;show3D:(data:ShellSubmodelRenderData|null)=>void}){
 const [view,setView]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[rows,setRows]=useState<Row[]>([]),[packet,setPacket]=useState<RoundPacket>(),[round,setRound]=useState<ReturnType<typeof roundPipeReplay>>(),[nr,setNr]=useState(48);
 const token=useRef(0),display=useRef(show3D);display.current=show3D;useEffect(()=>()=>{token.current++;display.current(null);},[]);
 const isRound=id===FIT_ROUND_ID,isPsd=id===FIT_PSD_ID;
 const load=()=>{display.current(tubeOverlay(physicalTube(id)));setView(true);};
 async function run(){
  const ticket=++token.current;setBusy(true);setError("");setRows([]);setRound(undefined);load();
  try{
   if(isRound){const p=await loadRoundPipe();if(token.current===ticket){setPacket(p);setRound(roundPipeReplay(p));}}
   else{if(!beam)throw Error("Beam runtime unavailable");for(const n of FIT_FIP_MESHES){await new Promise(r=>setTimeout(r,0));if(token.current!==ticket)return;const row=isPsd?solveFitPsd(beam,n):solveFipCap(beam,n);setRows(a=>[...a,row]);}}
  }catch(e){if(token.current===ticket)setError(String(e));}finally{if(token.current===ticket)setBusy(false);}
 }
 async function deck(){try{if(!exporter)throw Error("CFD export unavailable");const p=packet??await loadRoundPipe();setPacket(p);const bytes=await roundPipeDeck(exporter,p,nr),url=URL.createObjectURL(new Blob([Uint8Array.from(bytes)],{type:"application/x-tar"}));const a=document.createElement("a");a.href=url;a.download="round_pipe_"+nr+".tar";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(String(e));}}
 const complete=rows.length===3&&!busy;
 return <section aria-label="FIT FIP physical benchmark">
  <p>{physicalTube(id).description}</p>
  {isRound?<p>Re 200; 40 mm bore, 2 m, mean 0.05 m/s, density 1000 kg/m³, ν 1e-5 m²/s. OpenFOAM v2512 actual 40×16/32/48 wedge fields retained; Hagen–Poiseuille numerical control, not turbulent wall pressure or FIV excitation.</p>:<p>8 m, OD 219.1 mm, wall 8.18 mm, E 200 GPa, steel 7850 kg/m³, contents 1000 kg/m³, one fixed end. {isPsd?"64 coherent signed 1 Hz force samples at exact tip; 8 s record, zero damping. Nominal root stress only, not a derived CFD force.":"42.5 Hz, volume flow 0.001 m³/s peak, c 1400 m/s, acoustic attenuation 0.005, physical closed cap. Mean pressure omitted from incremental structure; prescribed acoustic excitation, not turbulent source CFD."}</p>}
  <dl className="mf-benchmark-status"><div><dt>CFD</dt><dd>{isRound?(round?"ARCHIVED FIELD REPLAY":"REPLAY AVAILABLE"):"SOURCE REQUIRED"}</dd></div><div><dt>FEA</dt><dd>{isRound?"NOT APPLICABLE":complete?"FRESH EXECUTION":"READY"}</dd></div><div><dt>Engineering</dt><dd>HOLD</dd></div></dl>
  <div className="mf-grid"><button disabled={busy} onClick={load}>Load to 3D</button><button disabled title="Fresh source-specific CFD not available in this benchmark adapter">Run CFD</button><button disabled={busy||(isRound?false:isPsd?!beam?.solveReviewedPointForcePsd:!beam?.solveCoherentHarmonicCandidate)} onClick={()=>void run()}>{isRound?"Replay CFD & check":isPsd?"Run FEA":"Run acoustics → FEA"}</button></div>
  {isRound&&<><label>CFD deck mesh<select aria-label="CFD deck mesh" value={nr} onChange={e=>setNr(Number(e.target.value))}>{[16,32,48].map(n=><option key={n}>{n}</option>)}</select></label><button disabled={!exporter} onClick={()=>void deck()}>Export exact CFD deck</button><p className="mf-alert">Archived real simpleFoam fields are replayed; deck can run externally. No fresh local CFD, coupled structural response or turbulence validation is claimed.</p></>}
  {view&&<><p className="mf-note">Isolated benchmark overlay · physical project unchanged</p><button onClick={()=>{display.current(null);setView(false);}}>Return to project canvas</button></>}
  {busy&&<p role="status">Executing benchmark…</p>}{error&&<p role="alert">{error}</p>}
  {round&&<section aria-label="FIT CFD replay result"><h3>{round.status} · archived CFD numerical reference</h3><table className="mf-benchmark-table"><thead><tr><th>Cells</th><th>Profile RMS %</th><th>Profile-derived shear %</th><th>Flow %</th><th>Check</th></tr></thead><tbody>{round.rows.map(r=><tr key={r.nr}><td>{r.cells}</td><td>{r.profileRmsPct.toFixed(3)}</td><td>{r.errors[2].toFixed(3)}</td><td>{r.errors[4].toFixed(3)}</td><td>{r.passed?"PASS":"FAIL"}</td></tr>)}</tbody></table><p>Five reference comparisons plus signed flux balance in receipt. Fitted centerline and profile-derived wall shear share one fit; direct wall traction NOT VERIFIED. Mesh trend not monotonic. No turbulent qualification.</p><button onClick={()=>triggerTextDownload(id+".json",JSON.stringify(round),"application/json")}>Export benchmark receipt</button></section>}
  {rows.length>0&&<section aria-label="FIT FIP FEA result"><h3>{complete?(rows.every(r=>r.passed)?"PASS · numerical control only":"FAIL · review differences"):"PARTIAL"}</h3><table className="mf-benchmark-table"><thead><tr><th>Mesh</th><th>Worst error %</th><th>Check</th></tr></thead><tbody>{rows.map(r=><tr key={r.mesh}><td>{r.mesh}</td><td>{Math.max(...r.checks.map(x=>x.errorPct)).toExponential(3)}</td><td>{r.passed?"PASS":"FAIL"}</td></tr>)}</tbody></table><table className="mf-benchmark-table"><thead><tr><th>Metric</th><th>Reference</th><th>Actual</th></tr></thead><tbody>{rows.at(-1)!.checks.map(c=><tr key={c.name}><td>{c.name}</td><td>{c.expected.toPrecision(5)}</td><td>{c.actual.toPrecision(5)}</td></tr>)}</tbody></table><p>Nominal structural response only; physical turbulence, weld and fatigue HOLD.</p><button onClick={()=>triggerTextDownload(id+".json",JSON.stringify({caseId:id,rows,complete,engineeringStatus:"HOLD_WELD_AND_FATIGUE_QUALIFICATION",cfd:"NOT_RUN"}),"application/json")}>Export benchmark receipt</button></section>}
 </section>;
}
