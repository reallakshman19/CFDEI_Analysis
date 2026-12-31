import {weldDisclosure,shearConflict} from "./weldDisclosure";
import {transferEnds} from "./reactionTransfer";
import {ShellStrip} from "./ShellStrip";
import {SolidRefinement} from "./SolidRefinement";
import {SignedComparisonPanel} from "./SignedComparisonPanel";
import {useRef,useState,type MutableRefObject} from "react";
import type {ViewportCanvasHandle} from "../../viewport/ViewportCanvas";
import type {Vec3,TeeSignedStation} from "@g3d/core-contracts";
import type {Tee} from "./toeDistance";
import {triggerTextDownload} from "../eiReportExporter";
const format=(v:Vec3)=>v.map(x=>(Math.abs(x)<.0005?0:x).toFixed(3)).join(" / ");
const labels={outer:"Outer face",inner:"Inner face",membrane:"Membrane",bending:"Outer bending"};
type Field=keyof typeof labels;
export function SignedTee({level,view}:{level:Tee;view:MutableRefObject<ViewportCanvasHandle|null>}){
 const {result:r,deck}=level,{signed:s,appliedCap:cap}=r;
 const transfer=transferEnds(level);
 const [index,select]=useState(0),[field,set]=useState<Field|"">(""),[component,choose]=useState(0);
 const [basis,setBasis]=useState("facet");
 const detail=useRef<HTMLDetailsElement>(null);
 const point=s?.stations[index],cyl=basis!=="facet"?point?.cylinder:undefined;
 const gradient=basis==="ring"?(point?.side==="branch"?point.ring:point?.gradients?.patch):
   basis==="director"||basis==="patch"?point?.gradients?.[basis]:undefined;
 const recovery=basis==="ring"&&point?.side==="header"?"patch":basis;
 const conflicts=point&&(recovery==="ring"||recovery==="director"||recovery==="patch")?
   (["outer","inner"] as const).flatMap(face=>{
     const c=shearConflict(point,face,recovery);return c?[c]:[];
   }):[];
 const range=field&&cyl?cyl[field]:undefined;
 function values(x:TeeSignedStation,key:Field,frame=basis):Vec3{
   if(frame==="ring")return (x.side==="branch"?x.ring!:x.gradients!.patch)[key];
   if(frame==="director"||frame==="patch")return x.gradients![frame][key];
   if(frame==="facet"||!x.cylinder)return x[key];
   return x.cylinder[key][frame==="corner"?"corner":frame==="curved"?"curved":frame==="equal"?"equal":"mean"];
 }
 function paint(key:Field|"",k:number,frame=basis){
  set(key);choose(k);
  const band=key?s?.stations.map(x=>({element:x.element,value:values(x,key,frame)[k]})):undefined;
  view.current?.setShellSubmodel({...r,deformScale:0,band});
 }
 return <>
   {r.weldPatch&&<p>{r.weldPatch.divisions} weld sectors · {r.weldPatch.depth}× radial · {r.weldPatch.capDivisions} cap sectors</p>}
   <p>Local cap · {deck.rightHand?"right hand":"legacy port"} · entered {format(deck.branchMomentNm)} N m</p>
   {cap&&<p>Applied M · {format(cap.momentNm)} N m<br/>Applied F · {format(cap.forceN)} N</p>}
   {r.boreTransfer&&<details open>
     <summary>Joined bore pressure balance</summary>
     <p>Branch thrust {r.boreTransfer.capN.toFixed(3)} N · mean-radius control {r.boreTransfer.meanCapN.toFixed(3)} N</p>
     <p>Header wall · {format(r.boreTransfer.headerN)} N<br/>
       Branch wall · {format(r.boreTransfer.branchN)} N<br/>
       Cut correction · −Y {r.boreTransfer.stripN.toFixed(3)} N</p>
     <p>Net pressure force · {format(r.boreTransfer.balanceN)} N<br/>
       Wall moment at cap · {format(r.boreTransfer.wallNm)} N m</p>
     {s?.ends&&<>
       <strong>Relative rotation · support reactions</strong>
       <p className="mf-alert">Section equilibrium does not establish local weld accuracy. Compare signed stresses with an independent solid before use.</p>
       <p>On pipe, about cap centre · tee X / Y / Z</p>
       {s.ends.map(e=><p key={e.side}>Header {e.side<0?"−X":"+X"} · {e.nodes} nodes<br/>
        F {format(e.forceN)} N<br/>M {format(e.momentNm)} N m</p>)}
       {transfer&&<details><summary>Transfer to adjacent bodies</summary>
         <p>Opposite action at each header end centre. Tee axes in SI. Apply only after mapping the frame and cut location. Excludes any additional cap thrust.</p>
         {transfer.map(t=><p key={t.side}>X {t.pointM[0]} m · F {format(t.forceN)} N<br/>M {format(t.momentNm)} N m</p>)}
         <button onClick={()=>triggerTextDownload("tee-end-actions.json",JSON.stringify({weldReview:weldDisclosure(level),deck,source:level.source,units:"m,N,Nm,Pa",frame:"tee",action:"on adjacent bodies",transfer}),"application/json")}>Export end actions</button>
       </details>}
       <p>Free equation residual {s.residual.toExponential(2)}</p>
     </>}
     {s?.cutIssue&&<p className="mf-alert">{s.cutIssue}</p>}
     {s?.cuts&&<>
       <strong>Recovered section resultants</strong>
       <p>Forces and couples from shell motion about the cap centre. Largest component difference relative to thrust or applied moment. A dash means zero reference load.</p>
       {s.cuts.map(c=><p key={c.cut} className={(c.forcePct??0)>1||(c.momentPct??0)>1?"mf-alert":""}>
         {c.cut==="branch"?"Branch cut":"Paired header cuts"} · {c.nodes} nodes<br/>
         F {format(c.forceN)} N · {c.forcePct?.toFixed(3)??"—"}%<br/>
         M {format(c.momentNm)} N m · {c.momentPct?.toFixed(3)??"—"}%
         {((c.forcePct??0)>1||(c.momentPct??0)>1)&&<strong> · Review above 1%</strong>}
       </p>)}
     </>}
     {!!r.boreTransfer.reversed&&<p className="mf-alert">{r.boreTransfer.reversed} reversed patches. Review the bore mapping.</p>}
   </details>}
   {s&&deck.rightHand&&<ShellStrip level={level} view={view} clear={()=>paint("",component)}/>}
   {s&&deck.rightHand&&<SolidRefinement level={level} inspect={(i,k,f,method)=>{
      select(i);setBasis(method);paint(f,k,method);
      if(detail.current){detail.current.open=true;detail.current.scrollIntoView({block:"nearest"});}
    }}/>}
   {s&&deck.rightHand&&<SignedComparisonPanel level={level} inspect={(v,frame)=>{
     const idx=s.stations.findIndex(a=>a.angle===v.angle&&a.side===v.side&&a.offset===v.offset);
     if(idx<0)return;
     select(idx);setBasis(frame);paint(v.field,["AA","TT","AT"].indexOf(v.component),frame);
     if(detail.current){detail.current.open=true;detail.current.scrollIntoView({block:"nearest"});}
   }}/>}
   {r.recoveryIssue&&<p className="mf-alert">Signed recovery unavailable · {r.recoveryIssue}</p>}
   {s&&point&&<details ref={detail}>
     <summary>Signed weld stresses · MPa</summary>
     <p>Facet corner on the toe side of each station. {s.ends?"Full translations and rotations from the relative solve.":"Recovered from native translations by rotational equilibrium."} Positive normal stress is tension.</p>
     {point.cylinder&&<label>Stress frame<select aria-label="Stress frame" value={basis} onChange={e=>{
       setBasis(e.target.value);paint(field,component,e.target.value);
     }}>
       <option value="facet">Single facet · local axes</option>
       <option value="cylinder">Cylinder · area weighted</option>
       <option value="corner">Cylinder · approaching corner</option>
       <option value="curved">Cylinder · curved faces</option>
       {s.stations.every(x=>x.gradients)&&<>
        <option value="director">Cylinder · director gradients</option>
        {s.stations.every(x=>x.side!=="branch"||x.ring)&&<option value="ring">Branch ring · header patch</option>}
        <option value="patch">Cylinder · quadratic patch</option>
       </>}
       <option value="equal">Cylinder · equal corners</option>
     </select></label>}
     {cyl&&<p>Mesh-sensitive diagnostic. {gradient?"Face displacement including director rotation. The raw facet range is shown separately.":basis==="corner"?"Single approaching corner.":basis==="curved"?"Equal corners with the through-wall change in radius. Range below uses uncorrected corners.":basis==="equal"?"Equal corner weights.":"Area weights."} A = axial, T = outward normal × A. Rotate each facet to the cylinder before averaging. Check the corner range before using signs.</p>}
     <div className="mf-grid">
       <label>Weld field<select aria-label="Weld field" value={field} onChange={e=>paint(e.target.value as Field|"",component)}>
         <option value="">Equivalent stress</option>
         {Object.entries(labels).map(([v,title])=><option value={v} key={v}>{title}</option>)}
       </select></label>
       <label>Local component<select aria-label="Local component" disabled={!field} value={component} onChange={e=>paint(field,+e.target.value)}>
        {(cyl?["AA","TT","AT"]:["xx","yy","xy"]).map((v,i)=><option key={v} value={i}>{v}</option>)}
       </select></label>
     </div>
     {field&&<p>Blue − / red + · ±{Math.max(...s.stations.map(x=>Math.abs(values(x,field)[component]))).toFixed(3)} MPa. Grey outside sampled facets.</p>}
     <label>Station<select aria-label="Weld station" value={index} onChange={e=>select(+e.target.value)}>
       {s.stations.map((v,i)=><option key={v.element} value={i}>{v.side} · {v.angle.toFixed(2)}° · {v.offset}t</option>)}
     </select></label>
     {gradient&&range&&field&&!(component===2&&conflicts.some(c=>c.face===field))&&values(point,field)[component]*range.min[component]<0&&values(point,field)[component]*range.max[component]<0&&
       <p className="mf-alert">Recovered sign differs from all four facet corners. Treat this station as unresolved and inspect the solid reference.</p>}
     {conflicts.map(c=><p key={c.face} className="mf-alert" data-testid="shear-sign-warning">
       <strong>Unresolved {c.face} AT · {c.recoveredMPa.toFixed(3)} MPa</strong><br/>
       Four corners span {c.minCornerMPa.toFixed(3)} to {c.maxCornerMPa.toFixed(3)} MPa.
       Gradient cancellation {(100*c.cancellation).toFixed(2)}%. Check this sign independently.
     </p>)}
     <p>Element {point.element} · node {point.node} · zero based</p>
     <table style={{width:"100%",fontVariantNumeric:"tabular-nums"}}><thead><tr><th>MPa</th>{(cyl?["AA","TT","AT"]:["xx","yy","xy"]).map(v=><th key={v}>{v}</th>)}</tr></thead>
       <tbody>{(Object.keys(labels) as Field[]).map(key=><tr key={key}><td>{labels[key]}</td>
         {values(point,key).map((x,i)=><td key={i} className={i===2&&conflicts.some(c=>c.face===key)?"mf-conflict":undefined}>{x.toFixed(3)}</td>)}</tr>)}</tbody>
     </table>
     {point.gradientIssue&&<p className="mf-alert">{point.gradientIssue}</p>}
     {gradient&&<p>Displacement gradients · µstrain units<br/>
       {(["outerGradient","innerGradient"] as const).map((key,i)=>{
         const g=gradient[key];
         return <span key={key}>{i?"Inner":"Outer"} · ∂T uA {(g[1]*1e6).toFixed(3)} + ∂A uT {(g[2]*1e6).toFixed(3)} = γAT {((g[1]+g[2])*1e6).toFixed(3)}<br/></span>;
       })}
     </p>}
     {range&&<p role="status">Raw · Four corners · {range.min[component].toFixed(3)} to {range.max[component].toFixed(3)} MPa
       {range.min[component]<0&&range.max[component]>0&&<strong className="mf-alert"> · Mixed signs at this station</strong>}</p>}
     {cyl?<p>A · {format(cyl.axial)}<br/>T · {format(cyl.transverse)}<br/>Outward · {format(cyl.normal)}</p>:<p>Facet x · {format(point.axes[0])}<br/>Facet y · {format(point.axes[1])}<br/>Outward · {format(point.axes[2])}</p>}
     <p data-testid="rotation-solve">{s.rotationSolve==="direct"?"Direct Cholesky · iterations not applicable":s.rotationSolve==="pcg"?"Rotation PCG · "+s.iterations+" iterations":"Rotation method unrecorded"} · residual {s.residual.toExponential(2)}. Maximum averaged envelope difference from native VM {s.maxDifferenceMPa.toPrecision(3)} MPa.</p>
     <button onClick={()=>triggerTextDownload("weld-faces.json",JSON.stringify({weldReview:weldDisclosure(level,true),selection:{basis,field,component,side:point.side,angle:point.angle,offset:point.offset},deck,cap,transfer,boreTransfer:r.boreTransfer,...s}),"application/json")}>Export signed faces</button>
   </details>}
 </>;
}
