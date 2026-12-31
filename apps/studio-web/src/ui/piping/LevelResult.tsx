import {SignedTee} from "./SignedTee";
import {TeeReference} from "./TeeReference";
import {useEffect,useState,type MutableRefObject} from "react";
import {type PipeStressCaseResult,type Vec3,plus,times} from "@g3d/core-contracts";
import type {ViewportCanvasHandle} from "../../viewport/ViewportCanvas";
import {triggerTextDownload} from "../eiReportExporter";
import {ChannelField} from "./ChannelField";
import type {Level} from "./meshStudies";

type Beam=Extract<Level,{kind:"beam"|"branch"|"assembly"}>;
type Props={
  level:Level;viewport:MutableRefObject<ViewportCanvasHandle|null>;
  serviceLabel?:string;revision:number;selected?:string;pick:(id:string)=>void;
};
const fmt=(v?:number|null)=>v!=null&&Number.isFinite(v)?Number(v.toPrecision(6)).toString():"unavailable";
export const measure=(l:Level)=>{
  if(l.kind==="channel")return fmt(l.result.at(-1)?.channelMeanVelocityMs)+" m/s";
  if(l.kind==="tee")return l.result.quadCount+" quads · "+fmt(l.result.maxHeaderHotspotMpa)+" MPa";
  if(l.kind==="acoustic")return fmt(l.result.peakFrequencyHz)+" Hz · "+fmt(l.result.peakPulsationPpPa)+" Pa p-p";
  return l.deck.elements.length+" elements · "+fmt(l.result.coldModesHz[0])+" Hz";
};
export function signed(s:PipeStressCaseResult["supportReactions"][number],onSupport:boolean){
  return [...s.forceN,...s.momentNm].map(x=>onSupport?-x:x);
}
function BeamProbe({level:l,viewport,revision,selected,pick,serviceLabel}:Omit<Props,"level">&{level:Beam}){
  const [key,choose]=useState(l.kind==="assembly"&&l.deck.occasionalForces?.some(f=>f.forceN.some(x=>x!==0))?"OCC":"SUS"),[onSupport,reverse]=useState(false),[scale,setScale]=useState(1);
  const [component,setComponent]=useState(1);
  const c=l.result.caseResults?.find(x=>x.caseId===key)??l.result.caseResults?.[0];
  const nodeId=(i:number)=>l.deck.reviewedSource?.nodeIds[i];
  const [support,focus]=useState<number>();
  const active=c?.supportReactions.find(r=>r.supportIndex===support&&nodeId(r.nodeIndex)===selected)
    ??c?.supportReactions.find(r=>nodeId(r.nodeIndex)===selected)??c?.supportReactions[0];
  const direction=onSupport?"on support":"on pipe",values=active?signed(active,onSupport):[];
  const axes=["Fx","Fy","Fz","Mx","My","Mz"];
  const probe=values[component];
  useEffect(()=>{
    if(!c)return;
    const view=viewport.current;
    const translations=c.nodeDofs.map(row=>row.slice(0,3) as Vec3);
    view?.setPipeStressOverlay(l.deck,{...l.result,opeDispM:translations},scale);
    if(active){
      const pos=plus(l.deck.nodesM[active.nodeIndex],times(translations[active.nodeIndex],scale));
      view?.studyArrow(pos,[0,1,2].map(i=>i===component%3?Math.sign(probe):0) as Vec3,component>=3);
    }
    return ()=>{view?.setPipeStressOverlay(null,null);view?.studyArrow(null,[0,0,0],false);};
  },[l,c,scale,active,probe,component,viewport]);
  useEffect(()=>{viewport.current?.fitToScene();return ()=>viewport.current?.fitToScene();},[l,viewport]);

  const download=()=>{
    if(!c)return;
    const quoted=(s:string)=>'"'+s.replaceAll('"','""')+'"';
    const lines=c.supportReactions.map(r=>[revision,l.n,c.caseId,direction,r.supportIndex+1,r.nodeIndex+1,...signed(r,onSupport),
      quoted(l.deck.reviewedSource?.supportRecordIds[r.supportIndex]??""),quoted(nodeId(r.nodeIndex)??""),quoted(serviceLabel??"")]);
    triggerTextDownload("signed-reactions.csv",["Revision,Level,Case,Action,Support,Node,Fx_N,Fy_N,Fz_N,Mx_Nm,My_Nm,Mz_Nm,SupportID,PortID,Service",...lines.map(a=>a.join(","))].join("\n"),"text/csv");
  };
  const [member,setMember]=useState(0);
  const selectedMember=l.deck.elements.findIndex(e=>e.id.split("::")[0]===selected);
  useEffect(()=>{if(selectedMember>=0)setMember(selectedMember);},[selectedMember]);
  const idx=member;
  if(!c)return <p>No signed cases returned.</p>;
  const stress=l.result.elementStresses[Math.max(0,idx)];
  return <>
    <h3>Signed reactions</h3>
    <div className="mf-grid"><label>Load case<select aria-label="Load case" value={c.caseId} onChange={e=>choose(e.target.value)}>
      {l.result.caseResults?.map(k=><option key={k.caseId}>{k.caseId}</option>)}</select></label>
      <label>Probe<select aria-label="Probe" value={component} onChange={e=>setComponent(+e.target.value)}>
        {axes.map((a,i)=><option key={a} value={i}>{a}</option>)}</select></label></div>
    <div className="mf-grid"><button aria-pressed={!onSupport} onClick={()=>reverse(false)}>On pipe</button>
      <button aria-pressed={onSupport} onClick={()=>reverse(true)}>On support</button></div>
    <p className="mf-note" data-testid="signed-probe">Global {axes[component]} {direction} · {fmt(probe)} {component<3?"N":"N·m"}</p>
    {c.supportReactions.map(r=>{
      const v=signed(r,onSupport);
      return <button key={r.supportIndex} aria-pressed={r===active} onClick={()=>{const id=nodeId(r.nodeIndex);focus(r.supportIndex);if(id)pick(id);}}>
        S{r.supportIndex+1} · {l.deck.supports[r.supportIndex].kind} · node {r.nodeIndex+1} · {r.status}<br/>
        {l.deck.reviewedSource&&<small>{l.deck.reviewedSource.supportRecordIds[r.supportIndex]}<br/></small>}F (N) {v.slice(0,3).map(fmt).join(" / ")}<br/>M (N·m) {v.slice(3).map(fmt).join(" / ")}
      </button>;
    })}
    {c.rigidBodyPortLoads?.map(r=><details key={r.bodyId}><summary>{r.bodyId} · {r.massKg} kg</summary>
      {[r.start,r.end].map((w,i)=><p key={i}>Port {i?"B":"A"} · global N / N·m<br/>{[...w.forceN,...w.momentNm].map(fmt).join(" / ")}</p>)}</details>)}
    <button onClick={download}>Export signed reactions</button>
    <label>Deformation scale<input type="number" value={scale} onChange={e=>setScale(+e.target.value)}/></label>
    <button onClick={()=>setScale(0)}>Undeformed</button>
    <p>Arrow shows global component direction only. Moment arrows mark the right-hand axis. Displacement is for {c.caseId}.</p>
    <label>Member<select value={idx} onChange={e=>setMember(+e.target.value)}>
      {l.deck.elements.map((el,i)=><option key={el.id} value={i}>{i+1} · {el.id}</option>)}</select></label>
    {c.memberEndForces?.[idx]&&<p>Local end forces · N, N·m<br/>{c.memberEndForces[idx].localEndForces.map(fmt).join(" / ")}</p>}
    {l.kind==="beam"&&stress&&<p>{stress.elementId} · SUS {fmt(stress.susStressMpa)} MPa · EXP {fmt(stress.expStressMpa)} MPa</p>}
    {c.caseId==="SERVICE"?<p>Gray · service displacements and forces only. No code utilization.</p>:<><p>Color · maximum calculated utilization across cases. Green ≤ 0.7, amber ≤ 1, red above 1. Gray indicates unavailable ratios.</p>
    <p>Cold modes (Hz) · {l.result.coldModesHz.map(fmt).join(" / ")||"unavailable"}<br/>
      Operating (Hz) · {l.result.hotOperatingModesHz.map(fmt).join(" / ")||"unavailable"}</p>
    </>}
    {l.refHz&&<div className="mf-note">
      Euler–Bernoulli comparison · paired bending frequencies
      {[l.refHz,l.refHz*(4.694091132974/1.875104068712)**2].map((reference,i)=>{
        const frequency=l.result.coldModesHz[2*i];
        const error=100*(frequency/reference-1);
        return <p key={i}>Pair {i+1} · {fmt(reference)} Hz reference · {fmt(error)}% error</p>;
      })}
      {l.n===1&&<p>One element can overpredict the second bending pair. Check finer meshes. Pair order assumes a uniform tube. Mode shapes unavailable.</p>}
    </div>}
    <p>End translation · global X / Y / Z (mm) · {c.nodeDofs[l.deck.elements.at(-1)!.endNode].slice(0,3).map(v=>fmt(v*1000)).join(" / ")}</p>
    <p>Convergence · SUS {l.result.susConverged?"yes":"no"} · OPE {l.result.opeConverged?"yes":"no"} · OCC {l.result.occConverged?"yes":"no"}. PSD unavailable.</p>
    <p>Equilibrium · relative force {fmt(c.equilibrium.forceRelative)} · moment {fmt(c.equilibrium.momentRelative)}</p>
    <details><summary>Residual history</summary>
      {l.result.caseHistory?.length?l.result.caseHistory.map((h,i)=><p key={i}>{h.caseId} · {h.iterations} iterations · {fmt(h.residual)} · {h.accepted?"accepted":"rejected"}</p>):"No residual history reported."}
    </details>
  </>;
}

export function LevelResult(props:Props){
  const {level:l,viewport}=props;
  useEffect(()=>{
    if(l.kind!=="tee")return;
    const view=viewport.current;
    view?.setShellSubmodel({...l.result,deformScale:0});view?.fitToScene();
    return ()=>{view?.setShellSubmodel(null);view?.fitToScene();};
  },[l,viewport]);
  if(l.kind==="tee")return <><h3>Local shell · MPa</h3>
    <p>Header hoop {fmt(l.result.barlowHoopMpa)} · header hotspot {fmt(l.result.maxHeaderHotspotMpa)} · branch hotspot {fmt(l.result.maxBranchHotspotMpa)}</p>
    {l.result.branchBands&&<p>Branch · {l.result.branchBands.bands} bands · longest edge {fmt(l.result.branchBands.originalMaxMm)} → {fmt(l.result.branchBands.maxMm)} mm
       <br/>Axial / chord ≤ {l.result.branchBands.maxRatio.toFixed(3)} · pitch {fmt(l.result.branchBands.pitchMm)} mm</p>}
    <SignedTee key={JSON.stringify(l.deck)} level={l} view={viewport}/>
    <TeeReference key={JSON.stringify(l.deck)} level={l}/>
    <details><summary>Weld toe paths · {l.result.polarHotspots.length} stations</summary>
      <p>Each row shows the two raw mesh rings then the hotspot in MPa. The extrapolation retains a minimum of the first ring stress. H = header, B = branch.</p>
      {l.result.polarHotspots.map(h=><p key={h.angleDeg}>{fmt(h.angleDeg)}° · H {fmt(h.header04tMpa)} / {fmt(h.header10tMpa)} → {fmt(h.headerHotspotMpa)}
        <br/>B {fmt(h.branch04tMpa)} / {fmt(h.branch10tMpa)} → {fmt(h.branchHotspotMpa)}</p>)}
    </details>
    <p>Maximum von Mises {fmt(l.result.maxVonMisesMpa)} MPa · displacement {fmt(l.result.maxDispMm)} mm. Local mesh shown undeformed. No residual trace returned.</p></>;
  if(l.kind==="channel")return <ChannelField frames={l.result}/>;
  if(l.kind==="acoustic"){
    const length=l.deck.pipes.reduce((s,p)=>s+p.lengthOverrideM!,0);
    return <><h3>Pressure response</h3><p>Developed length {fmt(length)} m · c/4L {fmt(l.deck.speedOfSoundMs/(4*length))} Hz</p>
      <p>Sweep peak {fmt(l.result.peakFrequencyHz)} Hz · {fmt(l.result.peakPulsationPpPa)} Pa p-p. No structural transfer or PSD inferred.</p>
      <svg viewBox="0 0 300 96" aria-label="Pressure sweep in pascals peak to peak" width="100%">
        <polyline fill="none" stroke="#56dfc3" strokeWidth="2" points={l.result.spectrum.map((p,i)=>
          (i*298/Math.max(1,l.result.spectrum.length-1))+","+(94-90*p.maxPulsationPpPa/(l.result.peakPulsationPpPa||1))).join(" ")}/>
      </svg><p>{l.deck.freqMinHz} – {l.deck.freqMaxHz} Hz</p></>;
  }
  return <BeamProbe {...props} level={l}/>;
}
