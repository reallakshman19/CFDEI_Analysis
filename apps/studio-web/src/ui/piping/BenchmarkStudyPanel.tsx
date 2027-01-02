import {SLUG_IDS} from "./slugBenchmark";
import {SlugBenchmarkPanel} from "./SlugBenchmarkPanel";
import {MECHANICAL_ID,HAND_FATIGUE_ID} from "./mechanicalFatigueBenchmark";
import {MechanicalFatigueBenchmarkPanel} from "./MechanicalFatigueBenchmarkPanel";
import {APPENDAGE_ID,isAppendageSource,appendageSourceTube} from "./appendageBenchmark";
import {AppendageBenchmarkPanel} from "./AppendageBenchmarkPanel";
import {SURGE_ID} from "./surgeBenchmark";
import {SurgeBenchmarkPanel} from "./SurgeBenchmarkPanel";
import {FitFipBenchmarkPanel} from "./FitFipBenchmarkPanel";
import {FIT_FIP_PHYSICAL,empiricalTube,tubeOverlay} from "./fitFipBenchmarks";
import {CaG05BenchmarkPanel} from "./CaG05BenchmarkPanel";
import {CA_G05_ID} from "./caG05Benchmark";
import {useEffect,useMemo,useRef,useState} from "react";
import type {EmpiricalCalculatorPort,ShellPsdPort,DirectCylinderHarmonicResult,FluidDynamicsPort,CfdExporterPort,PipeStressPort,DynamicsCheckPort} from "@g3d/core-contracts";
import type {ShellSubmodelRenderData} from "@g3d/viewport-gpu";
import {AIV_CYLINDER_ID,AIV_CYLINDER_MESHES,benchmarkRegistry,benchmarkCapabilities,checkEmpiricalBenchmark,cylinderReference,cylinderSpec,cylinderPreview,cylinderResultOverlay,runCylinderBenchmark,type compareCylinderResult} from "./benchmarkStudies";
import {triggerTextDownload} from "../eiReportExporter";

type EmpReceipt=ReturnType<typeof checkEmpiricalBenchmark>;
type FeRow=ReturnType<typeof compareCylinderResult>;
type Props={empirical?:EmpiricalCalculatorPort;shell?:ShellPsdPort;fluid?:FluidDynamicsPort;exporter?:CfdExporterPort;beam?:PipeStressPort;dynamics?:DynamicsCheckPort;show3D:(data:ShellSubmodelRenderData|null)=>void};
const text=(v:number|string|null|undefined)=>typeof v==="number"?v.toPrecision(8):v??"—";
const label=(s:string)=>s.replaceAll("_"," ");
export function BenchmarkStudyPanel({empirical,shell,fluid,exporter,beam,dynamics,show3D}:Props){
  const registry=useMemo(()=>benchmarkRegistry(empirical),[empirical]);
  const [mechanism,setMechanism]=useState("AIV"),[id,setId]=useState(AIV_CYLINDER_ID),[view,setView]=useState<"model"|"result"|null>(null);
  const [emp,setEmp]=useState<EmpReceipt>(),[rows,setRows]=useState<FeRow[]>([]),[last,setLast]=useState<DirectCylinderHarmonicResult>();
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const ticket=useRef(0),display=useRef(show3D);display.current=show3D;
  useEffect(()=>()=>{ticket.current++;display.current(null);},[]);
  const filtered=registry.filter(r=>mechanism==="ALL"||r.mechanism===mechanism||(r.id===APPENDAGE_ID&&["SBC","Thermowell"].includes(mechanism))||(r.id===MECHANICAL_ID&&mechanism==="Fatigue"));
  const selected=filtered.find(r=>r.id===id)??filtered[0];const capabilities=selected&&benchmarkCapabilities(selected);
  function reset(){ticket.current++;setBusy(false);setView(null);setEmp(undefined);setRows([]);setLast(undefined);setError("");display.current(null);}
  function select(next:string){reset();setId(next);}
  function changeMechanism(next:string){reset();setMechanism(next);setId(registry.find(r=>next==="ALL"||r.mechanism===next)?.id??"");}
  const showShape=()=>{setError("");try{if(selected?.geometry==="partial"&&selected.empirical&&empirical){display.current(tubeOverlay(isAppendageSource(selected.id)?appendageSourceTube(selected.empirical):empiricalTube(selected.empirical,empirical)));}else if(selected?.id===AIV_CYLINDER_ID)display.current(cylinderPreview());else throw Error("Source geometry unavailable.");setView("model");}catch(e){setError(String(e));}};
  function runCheck(){
    if(!selected?.empirical||!empirical)return;
    setError("");try{setEmp(checkEmpiricalBenchmark(empirical,selected.empirical));}catch(e){setError(String(e));}
  }
  async function solve(){
    if(selected?.id!==AIV_CYLINDER_ID||!shell)return;
    showShape();setRows([]);setLast(undefined);setError("");setBusy(true);
    const run=++ticket.current;
    try{await runCylinderBenchmark(shell,(r,detail)=>{setRows(previous=>[...previous,r]);setLast(detail);},()=>ticket.current===run);}
    catch(e){if(ticket.current===run)setError(String(e));}
    finally{if(ticket.current===run)setBusy(false);}
  }
  const complete=rows.length===AIV_CYLINDER_MESHES.length&&!busy;
  const resultText=complete?(rows.every(r=>r.status==="PASS")?"PASS · numerical control only":"FAIL · review numerical differences"):rows.length?"PARTIAL · not all mesh levels completed":"NOT RUN";
  return <section aria-label="Mechanism benchmarks" className="mf-study">
    <h3>Mechanism benchmarks</h3>
    <p>Frozen references · one-click checks · only equivalent physical cases can run CFD / FEA.</p>
    <label>Mechanism<select aria-label="Benchmark mechanism" value={mechanism} onChange={e=>changeMechanism(e.target.value)}>
      <option value="ALL">All ({registry.length})</option>{[...new Set(registry.map(r=>r.mechanism))].map(m=><option key={m}>{m}</option>)}</select></label>
    <label>Benchmark<select aria-label="Benchmark case" value={selected?.id??""} onChange={e=>select(e.target.value)}>
      {filtered.map(r=><option key={r.id} value={r.id}>{r.label} · {r.id}</option>)}</select></label>
    {selected&&SLUG_IDS.some(id=>id===selected.id)?<SlugBenchmarkPanel key={selected.id} id={selected.id} fluid={fluid} exporter={exporter} show3D={show3D}/>:selected&&(selected.id===MECHANICAL_ID||selected.id===HAND_FATIGUE_ID)?<MechanicalFatigueBenchmarkPanel key={selected.id} id={selected.id} beam={beam} dynamics={dynamics} show3D={show3D}/>:selected?.id===APPENDAGE_ID?<AppendageBenchmarkPanel engine={dynamics} show3D={show3D}/>:selected?.id===SURGE_ID?<SurgeBenchmarkPanel beam={beam} show3D={show3D}/>:selected&&FIT_FIP_PHYSICAL.some(id=>id===selected.id)?<FitFipBenchmarkPanel key={selected.id} id={selected.id} beam={beam} exporter={exporter} show3D={show3D}/>:selected?.id===CA_G05_ID?<CaG05BenchmarkPanel fluid={fluid} exporter={exporter} show3D={show3D}/>:selected&&capabilities&&<>
      <p className="mf-note">{selected.id}</p><p>{selected.source}</p><p className="mf-alert">{selected.limit}</p>
      <dl className="mf-benchmark-status">{Object.entries(capabilities).map(([k,v])=><div key={k}><dt>{k==="coupled"?"CFD → FEA":k.toUpperCase()}</dt><dd>{label(v)}</dd></div>)}</dl>
      <button className="mf-primary" disabled={selected.kind!=="empirical"||!empirical} onClick={runCheck}>Load &amp; check</button>
      <div className="mf-grid">
        <button disabled={capabilities.geometry!=="READY"||busy} onClick={showShape}>Load to 3D</button>
        <button disabled={capabilities.cfd!=="READY"} title={selected.limit}>Run CFD</button>
        <button disabled={capabilities.fea!=="READY"||!shell?.solveDirectCylinderHarmonic||busy} onClick={()=>void solve()}>Run FEA</button>
        <button disabled={capabilities.coupled!=="READY"} title={selected.limit}>Run CFD → FEA</button>
      </div>
      {view&&<p className="mf-note">Isolated benchmark overlay · physical project unchanged · {selected.geometry==="partial"&&selected.empirical&&empirical?(()=>{const t=isAppendageSource(selected.id)?appendageSourceTube(selected.empirical!):empiricalTube(selected.empirical!,empirical!);return `${t.kind==="SPAN"?(t.tipOuterDiameterM===undefined?"OD "+(t.outerDiameterM*1000).toPrecision(6)+" mm · wall "+((t.outerDiameterM-t.innerDiameterM)*500).toPrecision(6)+" mm · ":"Root OD "+(t.outerDiameterM*1000).toPrecision(6)+" mm · Tip OD "+(t.tipOuterDiameterM*1000).toPrecision(6)+" mm · "):""}Bore ${(t.innerDiameterM*1000).toPrecision(6)} mm · length ${t.lengthM.toPrecision(5)} m · ${t.reportedFlowBoreM===undefined?"":"Reported flow bore "+(t.reportedFlowBoreM*1000).toPrecision(6)+" mm · "}${t.mainBoreM===undefined?"":"Source main bore "+(t.mainBoreM*1000).toPrecision(6)+" mm · "}${t.description}`;})():"shell midsurface (OD 505 mm, wall 5 mm, L 0.5 m)"}</p>}
      {view==="result"&&last&&<p className="mf-alert">Phase 0° · instantaneous von Mises stress; red is relative maximum, not failure. Scale 0–{text(cylinderResultOverlay(last).nodalVonMisesF32!.reduce((a,v)=>Math.max(a,v),0)/1e6)} MPa; deformation ×100.</p>}
      {view&&<button onClick={()=>{display.current(null);setView(null);}}>Return to project canvas</button>}
      {selected.id===AIV_CYLINDER_ID&&<details open><summary>Analytical reference &amp; physical basis</summary>
        <p>Signed complex radial response at {text(cylinderReference.frequencyHz)} Hz: {text(cylinderReference.realM*1e6)} µm real, {text(cylinderReference.imagM*1e6)} µm imaginary. Uniform 100 kPa pressure, plane strain, loss factor 0.02, E 200 GPa, ν 0.30, density 7850 kg/m³, 24/48/96 cells × 4.</p>
        <p>{cylinderReference.witness}</p></details>}
      {error&&<p role="alert" className="mf-alert">{error}</p>}
      {busy&&<><p role="status">Solving Rust/WASM mesh {rows.length+1} of {AIV_CYLINDER_MESHES.length}…</p><button onClick={()=>{ticket.current++;setBusy(false);}}>Stop after current worker</button></>}
      {emp&&<section aria-label="Empirical benchmark result"><h3>{emp.status} · reference check</h3><p>Domain: {emp.domainStatus}. Reference verification is not engineering approval.</p>
        <table className="mf-benchmark-table"><thead><tr><th>Metric</th><th>Expected</th><th>Actual</th><th>Check</th></tr></thead><tbody>{emp.rows.map(r=><tr key={r.metric}><td>{r.metric}</td><td>{text(r.expected)}</td><td>{text(r.actual)}</td><td>{r.passed?"PASS":"FAIL"}</td></tr>)}</tbody></table>
        {Object.keys(emp.published).length>0&&<details><summary>Published reference values (as reported)</summary><pre className="mf-benchmark-json">{JSON.stringify(emp.published,null,2)}</pre></details>}
        <details><summary>Input provenance &amp; warnings</summary><pre className="mf-benchmark-json">{JSON.stringify(emp.inputs,null,2)}</pre>{emp.warnings.map((w,i)=><p key={i}>{w}</p>)}</details>
        <button onClick={()=>triggerTextDownload(emp.caseId+".json",JSON.stringify(emp,null,2),"application/json")}>Export benchmark receipt</button>
      </section>}
      {rows.length>0&&<section aria-label="FEA benchmark result"><h3>{resultText}</h3><p>Signed complex radial displacement (µm) vs independent formula; numerical control only.</p>
        <table className="mf-benchmark-table"><thead><tr><th>Mesh</th><th>Real</th><th>Imag.</th><th>Error %</th><th>Check</th></tr></thead><tbody>{rows.map(r=><tr key={r.mesh}><td>{r.mesh}</td><td>{text(r.radialRealM*1e6)}</td><td>{text(r.radialImagM*1e6)}</td><td>{r.errorPct.toFixed(3)}</td><td>{r.status}</td></tr>)}</tbody></table>
        <p>Engineering qualification: HOLD (junction and fatigue not established). No CFD or coupled simulation claimed.</p>
        {last&&<button onClick={()=>{display.current(cylinderResultOverlay(last));setView("result");}}>Show FEA phase-zero result in 3D</button>}
        <button onClick={()=>triggerTextDownload(AIV_CYLINDER_ID+".json",JSON.stringify({caseId:AIV_CYLINDER_ID,reference:cylinderReference,requests:rows.map(r=>cylinderSpec(r.mesh)),rows,status:resultText,complete,engineeringStatus:"HOLD_JUNCTION_FATIGUE_QUALIFICATION"},null,2),"application/json")}>Export benchmark receipt</button>
      </section>}
    </>}
  </section>;
}
