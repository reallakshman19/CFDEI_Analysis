import {useEffect,useRef,useState} from "react";
import type {FluidDynamicsPort,CfdExporterPort} from "@g3d/core-contracts";
import type {ShellSubmodelRenderData} from "@g3d/viewport-gpu";
import {CA_G05_SOURCE,CA_G05_ID,loadCaG05,caG05Preview,runCaG05,caG05Deck,type CaG05Packet} from "./caG05Benchmark";
import {triggerTextDownload} from "../eiReportExporter";

export function CaG05BenchmarkPanel({fluid,exporter,show3D}:{fluid?:FluidDynamicsPort;exporter?:CfdExporterPort;show3D:(data:ShellSubmodelRenderData|null)=>void}){
 const [packet,setPacket]=useState<CaG05Packet>(),[busy,setBusy]=useState(false),[error,setError]=useState(""),[view,setView]=useState(""),[result,setResult]=useState<Awaited<ReturnType<typeof runCaG05>>>();
 const ticket=useRef(0),display=useRef(show3D);display.current=show3D;
 useEffect(()=>()=>{ticket.current++;display.current(null);},[]);
 async function action(mode:"fluid"|"shell"|"run"){
  const run=++ticket.current;setBusy(true);setError("");setResult(undefined);
  try{
   const data=packet??await loadCaG05();if(ticket.current!==run)return;
   setPacket(data);display.current(caG05Preview(data.history,mode==="fluid"));setView(mode==="fluid"?"CFD wall mesh":"Reviewed structural midsurface");
   if(mode==="run"){if(!fluid)throw Error("Structural runtime unavailable");const r=await runCaG05(fluid,data);if(ticket.current===run)setResult(r);}
  }catch(e){if(ticket.current===run)setError(String(e));}finally{if(ticket.current===run)setBusy(false);}
 }
 async function exportDeck(){
  try{if(!exporter)throw Error("CFD deck exporter unavailable");const bytes=await caG05Deck(exporter),url=URL.createObjectURL(new Blob([Uint8Array.from(bytes)],{type:"application/x-tar"}));const a=document.createElement("a");a.href=url;a.download=CA_G05_ID+"-openfoam.tar";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(String(e));}
 }
 const cmp=result?.comparison,plot=result?.result.points.map(p=>p.gauge_top_pa[0][0]/1e6)??[],mx=Math.max(1e-20,...plot.map(Math.abs));
 return <section aria-label="CA-G05 coupled benchmark">
  <p><strong>Cavitation / flashing numerical control.</strong> 3D OpenFOAM v2512, bubbly venturi; 50 mm ID, 16.67 mm throat, 13.7 m/s throat velocity, 40 kPa outlet absolute. 33 archived pressure frames, 0.008–0.040 s, pressure-only relative to outlet (not net operating pressure).</p>
  <p>Reviewed synthetic 1 mm steel shell; inlet fixed, E 200 GPa, ν 0.30, density 7850 kg/m³, zero damping, 8 substeps; initial static equilibrium. This is not a plant weld or measured cavitation force model.</p>
  <dl className="mf-benchmark-status"><div><dt>CFD</dt><dd>{packet?"REPLAY VERIFIED":"ARCHIVE AVAILABLE"}</dd></div><div><dt>FEA</dt><dd>{cmp?"FRESH EXECUTION":busy?"WORKING":"NOT RUN"}</dd></div><div><dt>Engineering</dt><dd>HOLD</dd></div></dl>
  <div className="mf-grid">
  <button disabled={busy} onClick={()=>void action("fluid")}>Load CFD wall to 3D</button>
  <button disabled={busy} onClick={()=>void action("shell")}>Load to 3D</button>
  <button disabled title="Current local daemon rejects interPhaseChangeFoam; no substitute mock or solver.">Run CFD</button>
  <button disabled={busy||!fluid?.solveSurfaceTractionDynamic} onClick={()=>void action("run")}>Replay CFD → Run FEA</button>
  <button disabled={!exporter} onClick={()=>void exportDeck()}>Export exact CFD deck</button></div>
  <p className="mf-alert">Fresh CFD is unavailable through the current local runner (unsupported interPhaseChangeFoam). The exported original deck can be used with the pinned OpenFOAM version; no new CFD run is claimed here.</p>
  {view&&<><p className="mf-note">Isolated benchmark overlay · {view} · 1,536 quads · physical project unchanged</p><button onClick={()=>{display.current(null);setView("");}}>Return to project canvas</button></>}
  {packet&&<p>Verified original frame, settings and reference SHA-256; source {CA_G05_SOURCE.head.slice(0,8)}, workflow {CA_G05_SOURCE.run}.</p>}
  {busy&&<><p role="status">Loading or solving coherent transient benchmark…</p><button onClick={()=>{ticket.current++;setBusy(false);}}>Stop waiting for current worker</button></>}
  {error&&<p role="alert" className="mf-alert">{error}</p>}
  {cmp&&result&&<section aria-label="Coupled benchmark result"><h3>{cmp.status} · numerical replay comparison</h3>
   <p>257 newly calculated response samples; 33 replayed CFD frames. Peak-scaled signed differences versus frozen native reference (not experimental error).</p>
   <table className="mf-benchmark-table"><thead><tr><th>Quantity</th><th>Samples</th><th>Scaled error</th><th>Check</th></tr></thead><tbody>{cmp.metrics.map(m=><tr key={m.field}><td>{m.field}</td><td>{m.samples}</td><td>{m.peakScaledError.toExponential(3)}</td><td>{m.passed?"PASS":"FAIL"}</td></tr>)}</tbody></table>
   <p>Maximum force/moment/virtual-work balance residual {cmp.balance.toExponential(3)}; equation residual {cmp.residual.toExponential(3)}.</p>
   <svg role="img" aria-label="Signed transient shell stress history" viewBox="0 0 320 110" className="w-full max-h-32"><line x1="10" x2="310" y1="55" y2="55" stroke="#64748b"/><polyline fill="none" stroke="#38bdf8" strokeWidth="2" points={plot.map((v,i)=>`${10+300*i/Math.max(1,plot.length-1)},${55-48*v/mx}`).join(" ")}/></svg>
   <p>First gauge signed top t1 stress (MPa): {Math.min(...plot).toPrecision(5)} to {Math.max(...plot).toPrecision(5)}. No complete nodal dynamic field returned by this solver; mesh overlay is geometry only.</p>
   <p>{cmp.engineeringStatus}; physical force/fatigue not qualified.</p>
   <button onClick={()=>triggerTextDownload(CA_G05_ID+".json",JSON.stringify(result),"application/json")}>Export benchmark receipt</button>
  </section>}
 </section>;
}
