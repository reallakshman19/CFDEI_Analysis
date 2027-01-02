import {useEffect,useRef,useState} from "react";
import type {DynamicsCheckPort,PipeStressPort} from "@g3d/core-contracts";
import type {ShellSubmodelRenderData} from "@g3d/viewport-gpu";
import {tubeOverlay} from "./fitFipBenchmarks";
import {MECHANICAL_ID,HAND_FATIGUE_ID,MECHANICAL_MESHES,PHASES,mechanicalTube,runMechanical,mechanicalScreen,handFatigue} from "./mechanicalFatigueBenchmark";
import {triggerTextDownload} from "../eiReportExporter";

export function MechanicalFatigueBenchmarkPanel({id,beam,dynamics,show3D}:{id:string;beam?:PipeStressPort;dynamics?:DynamicsCheckPort;show3D:(data:ShellSubmodelRenderData|null)=>void}){
 const [view,setView]=useState(false),[error,setError]=useState(""),[screen,setScreen]=useState<ReturnType<typeof mechanicalScreen>>(),[hand,setHand]=useState<ReturnType<typeof handFatigue>>(),[rows,setRows]=useState<ReturnType<typeof runMechanical>[]>([]);
 const display=useRef(show3D);display.current=show3D;useEffect(()=>()=>display.current(null),[]);
 const load=()=>{display.current(tubeOverlay(mechanicalTube));setView(true);};
 function run(){setError("");setRows([]);try{if(!beam||!dynamics)throw Error("Existing solver ports unavailable");load();setRows(PHASES.flatMap(p=>MECHANICAL_MESHES.map(n=>runMechanical(beam,dynamics,p,n))));}catch(e){setError(String(e));}}
 function check(){setError("");try{setScreen(mechanicalScreen());}catch(e){setError(String(e));}}
 function runHand(){setHand(undefined);setError("");try{if(!dynamics)throw Error("Fatigue runtime unavailable");setHand(handFatigue(dynamics));}catch(e){setError(String(e));}}
 const complete=rows.length===9,latest=rows.at(-1)?.fibers[0],curve=latest?.spec.blocks[0].samples??[];
 const max=Math.max(1e-9,...curve.map(p=>Math.abs(p.stressMpa))),points=curve.map((p,i)=>`${10+i*300/64},${65-55*p.stressMpa/max}`).join(" ");
 const download=(payload:unknown)=>triggerTextDownload(id+".json",JSON.stringify(payload,null,2),"application/json");
 if(id===HAND_FATIGUE_ID)return <section aria-label="Independent hand fatigue benchmark"><p>CA-EI09 · Separate hand-entered nested/reversed signed histories, no physical geometry or FEA source. Explicit synthetic curve, 100 MPa / 100,000 cycles / slope 3.</p>
 <div className="mf-grid"><button disabled>Load to 3D</button><button disabled>Run CFD</button><button disabled>Run FEA</button><button disabled={!dynamics?.evaluateReviewableFatigue} onClick={runHand}>Load &amp; check</button></div>
 {error&&<p role="alert">{error}</p>}{hand&&<section aria-label="Hand fatigue benchmark result"><h3>{hand.passed?"PASS · numerical control only":"FAIL"}</h3><p>Cycles: {hand.result.blockResults.map(b=>b.cycles).join(" + ")} · Damage {hand.result.totalDamage.toPrecision(8)} vs 0.0002064. No lifetime claim.</p><button onClick={()=>download({caseId:id,...hand,engineeringStatus:"HOLD_PHYSICAL_FATIGUE"})}>Export benchmark receipt</button></section>}</section>;
 return <section aria-label="Mechanical excitation benchmark">
 <p>CA-EI05 · Wet 8 m cantilever, OD 219.1 mm, wall 8.18 mm, E 200 GPa, steel/water 7850/1000 kg/m³. Prescribed 2 Hz, 100 kN axial and 205.29291 N transverse peak force with 0°, 90°, 180° relative phase. Fixed root +Z and −Z fibers.</p>
 <dl className="mf-benchmark-status"><div><dt>Screen</dt><dd>ANALYTICAL SEPARATE</dd></div><div><dt>CFD</dt><dd>NOT APPLICABLE</dd></div><div><dt>FEA → Fatigue</dt><dd>{complete?"FRESH HARMONIC & RAINFLOW":"READY"}</dd></div><div><dt>Engineering</dt><dd>HOLD</dd></div></dl>
 <div className="mf-grid"><button onClick={load}>Load to 3D</button><button disabled>Run CFD</button><button onClick={check}>Load &amp; check static screen</button><button disabled={!beam?.solveCoherentHarmonicCandidate||!dynamics?.evaluateReviewableFatigue} onClick={run}>Run FEA → fatigue</button></div>
 {view&&<><p className="mf-note">Isolated benchmark overlay · physical project unchanged · root at X=0, fixed outer fibers ±Z.</p><button onClick={()=>{display.current(null);setView(false);}}>Return to project canvas</button></>}
 {error&&<p role="alert">{error}</p>}
 {screen&&<section aria-label="Mechanical static screen result"><h3>{screen.passed?"PASS · separate analytical screen":"FAIL"}</h3><p>Static deadweight only, zero applied static point load; not harmonic stress or fatigue input. LOF unassessed.</p><table className="mf-benchmark-table"><thead><tr><th>Metric</th><th>Reference</th><th>Actual</th></tr></thead><tbody>{screen.checks.map(c=><tr key={c.name}><td>{c.name}</td><td>{c.expected.toPrecision(7)}</td><td>{Number(c.actual).toPrecision(7)}</td></tr>)}</tbody></table></section>}
 {rows.length>0&&<section aria-label="Linked mechanical fatigue benchmark result"><h3>{complete&&rows.every(r=>r.passed)?"PASS · numerical control only":"FAIL · review differences"}</h3>
 <table className="mf-benchmark-table"><thead><tr><th>Phase</th><th>Mesh</th><th>Fiber</th><th>Range MPa</th><th>Ref MPa</th><th>Damage</th><th>Check</th></tr></thead><tbody>{rows.flatMap(r=>r.fibers.map(f=><tr key={r.phase+":"+r.mesh+":"+f.side}><td>{r.phase}°</td><td>{r.mesh}</td><td>{f.side===1?"+Z":"−Z"}</td><td>{f.range.toPrecision(6)}</td><td>{f.referenceRange.toPrecision(6)}</td><td>{f.fatigue.totalDamage.toExponential(3)}</td><td>{f.passed?"PASS":"FAIL"}</td></tr>))}</tbody></table>
 <svg role="img" aria-label="Signed nominal stress history at fixed root fiber" viewBox="0 0 320 130" className="w-full"><line x1="10" y1="65" x2="310" y2="65" stroke="#64748b"/><polyline points={points} fill="none" stroke="#38bdf8"/></svg><p>Latest +Z, 180°, 16 elements: one signed half-second event. One synthetic S-N curve; no mean correction, repetitions, weld hotspot or lifetime. Near cancellation errors normalized by reinforcement range.</p>
 <button onClick={()=>download({caseId:MECHANICAL_ID,rows,screen:screen??null,complete,engineeringStatus:"HOLD_PHYSICAL_EXCITATION_WELD_FATIGUE",cfd:"NOT_APPLICABLE"})}>Export benchmark receipt</button></section>}
 </section>;
}
