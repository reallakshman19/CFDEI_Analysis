import {useState,type MutableRefObject} from "react";
import type {ViewportCanvasHandle} from "../../viewport/ViewportCanvas";
import type {Vec3} from "@g3d/core-contracts";
import type {Tee} from "./toeDistance";
import {triggerTextDownload} from "../eiReportExporter";
const format=(v:Vec3)=>v.map(x=>(Math.abs(x)<.0005?0:x).toFixed(3)).join(" / ");
const labels={outer:"Outer face",inner:"Inner face",membrane:"Membrane",bending:"Outer bending"};
type Field=keyof typeof labels;
export function SignedTee({level,view}:{level:Tee;view:MutableRefObject<ViewportCanvasHandle|null>}){
 const {result:r,deck}=level,{signed:s,appliedCap:cap}=r;
 const [index,select]=useState(0),[field,set]=useState<Field|"">(""),[component,choose]=useState(0);
 const point=s?.stations[index];
 function paint(key:Field|"",k:number){
  set(key);choose(k);
  const band=key?s?.stations.map(x=>({element:x.element,value:x[key][k]})):undefined;
  view.current?.setShellSubmodel({...r,deformScale:0,band});
 }
 return <>
   <p>Local cap · {deck.rightHand?"right hand":"legacy port"} · entered {format(deck.branchMomentNm)} N m</p>
   {cap&&<p>Applied M · {format(cap.momentNm)} N m<br/>Applied F · {format(cap.forceN)} N</p>}
   {r.recoveryIssue&&<p className="mf-alert">Signed recovery unavailable · {r.recoveryIssue}</p>}
   {s&&point&&<details>
     <summary>Signed weld stresses · MPa</summary>
     <p>Facet corner on the toe side of each station. Recovered from native translations by rotational equilibrium. Positive normal stress is tension.</p>
     <div className="mf-grid">
       <label>Weld field<select aria-label="Weld field" value={field} onChange={e=>paint(e.target.value as Field|"",component)}>
         <option value="">Equivalent stress</option>
         {Object.entries(labels).map(([v,title])=><option value={v} key={v}>{title}</option>)}
       </select></label>
       <label>Local component<select aria-label="Local component" disabled={!field} value={component} onChange={e=>paint(field,+e.target.value)}>
        {["xx","yy","xy"].map((v,i)=><option key={v} value={i}>{v}</option>)}
       </select></label>
     </div>
     {field&&<p>Blue − / red + · ±{Math.max(...s.stations.map(x=>Math.abs(x[field][component]))).toFixed(3)} MPa. Grey outside sampled facets.</p>}
     <label>Station<select aria-label="Weld station" value={index} onChange={e=>select(+e.target.value)}>
       {s.stations.map((v,i)=><option key={v.element} value={i}>{v.side} · {v.angle.toFixed(2)}° · {v.offset}t</option>)}
     </select></label>
     <p>Element {point.element} · node {point.node} · zero based</p>
     <table style={{width:"100%",fontVariantNumeric:"tabular-nums"}}><thead><tr><th>MPa</th><th>xx</th><th>yy</th><th>xy</th></tr></thead>
       <tbody>{(Object.keys(labels) as Field[]).map(key=><tr key={key}><td>{labels[key]}</td>
         {point[key].map((x,i)=><td key={i}>{x.toFixed(3)}</td>)}</tr>)}</tbody>
     </table>
     <p>Facet x · {format(point.axes[0])}<br/>Facet y · {format(point.axes[1])}<br/>Outward · {format(point.axes[2])}</p>
     <p>Rotation residual {s.residual.toExponential(2)} · {s.iterations} iterations. Maximum averaged envelope difference from native VM {s.maxDifferenceMPa.toPrecision(3)} MPa.</p>
     <button onClick={()=>triggerTextDownload("weld-faces.json",JSON.stringify({deck,cap,...s}),"application/json")}>Export signed faces</button>
   </details>}
 </>;
}
