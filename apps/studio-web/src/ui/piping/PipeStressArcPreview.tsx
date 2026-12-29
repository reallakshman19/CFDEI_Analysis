import { useState } from "react";
import type { SourceArcGeometry, Vec3 } from "@g3d/core-contracts";
const sub=(a:Vec3,b:Vec3)=>a.map((v,i)=>v-b[i]) as Vec3;
const iso=(p:Vec3)=>[(p[0]-p[2])*.866,(p[0]+p[2])*.5-p[1]];
export function PipeStressArcPreview({arcs,onFocus}:{arcs:SourceArcGeometry[];onFocus:(a:SourceArcGeometry)=>void}){
 const [selected,setSelected]=useState(arcs[0]?.componentId??"");
 const a=arcs.find(c=>c.componentId===selected)??arcs[0];if(!a)return null;
 const r0=sub(a.startM,a.centerM),r1=sub(a.endM,a.centerM),cost=Math.cos(a.angleRad),sint=Math.sin(a.angleRad);
 const t=r1.map((v,i)=>(v-cost*r0[i])/sint) as Vec3;
 const points=Array.from({length:33},(_,i)=>{const theta=a.angleRad*i/32;return a.centerM.map((v,j)=>v+Math.cos(theta)*r0[j]+Math.sin(theta)*t[j]) as Vec3;});
 const all=[...points,a.cornerM,a.centerM];const xy=all.map(iso),minX=Math.min(...xy.map(p=>p[0])),maxX=Math.max(...xy.map(p=>p[0])),minY=Math.min(...xy.map(p=>p[1])),maxY=Math.max(...xy.map(p=>p[1]));
 const factor=145/Math.max(maxX-minX,maxY-minY,1e-9);
 const project=(v:Vec3)=>{const [x,y]=iso(v);return [20+(x-minX)*factor,20+(y-minY)*factor] as const;};
 const p1=project(a.startM),cp=project(a.cornerM),p2=project(a.endM),o=project(a.centerM);
 return <div className="space-y-1 rounded border border-slate-700 p-1">
   <label>Arc preview<select aria-label="Source arc preview" className="w-full rounded bg-slate-950" value={a.componentId} onChange={e=>{setSelected(e.target.value);const q=arcs.find(q=>q.componentId===e.target.value);if(q)onFocus(q);}}>
     {arcs.map((q,i)=><option value={q.componentId} key={q.componentId}>Elbow {i+1} · R {(q.radiusM*1000).toFixed(1)}mm</option>)}
   </select></label>
   <svg role="img" aria-label="Reconciled physical tangent arc geometry only" width="100%" viewBox="0 0 190 185">
     <polyline points={[p1,cp,p2].map(p=>p.join(",")).join(" ")} fill="none" stroke="#94a3b8" strokeDasharray="4 3"/>
     <polyline points={[p1,o,p2].map(p=>p.join(",")).join(" ")} fill="none" stroke="#64748b" strokeDasharray="2 3"/>
     <polyline points={points.map(p=>project(p).join(",")).join(" ")} fill="none" stroke="#38bdf8" strokeWidth="3"/>
     {[[p1,"EP1"],[cp,"CP"],[p2,"EP2"],[o,"Centre"]].map(([p,label],i)=>{const [x,y]=p as readonly[number,number];return <g key={i}><circle cx={x} cy={y} r="3" fill="#fbbf24"/><text x={x+4} y={y-5} fill="#e2e8f0" fontSize="8">{label}</text></g>})}
   </svg>
   <div className="text-slate-300">Arc {(a.arcLengthM*1000).toFixed(3)} mm · trim {(a.previousTrimM*1000).toFixed(3)} / {(a.nextTrimM*1000).toFixed(3)} mm</div>
   <button type="button" onClick={()=>onFocus(a)} className="text-sky-300 underline">Focus source route</button>
 </div>;
}
