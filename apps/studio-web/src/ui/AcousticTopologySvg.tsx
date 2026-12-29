import type { AcousticNetworkSpec } from "@g3d/core-contracts";

/** Orthographic schematic of the actual editable coordinates; not a mesh or FE model. */
export function AcousticTopologySvg({spec}:{spec:AcousticNetworkSpec}){
  const w=560,h=184,pad=35;
  const points=spec.nodes.map(n=>{
    const [x,y,z]=n.positionM;
    return [x-.57*z,-y+.33*x+.33*z];
  });
  const valid=points.filter(p=>p.every(Number.isFinite));
  if (!valid.length) return <div className="rounded border border-slate-700 bg-slate-950 p-4 text-slate-400">Network schematic: add nodes and pipes to begin.</div>;
  const xs=valid.map(p=>p[0]),ys=valid.map(p=>p[1]);
  const xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys);
  const scale=Math.min((w-2*pad)/Math.max(xmax-xmin,1e-6),(h-2*pad)/Math.max(ymax-ymin,1e-6));
  const coords=points.map(([x,y])=>[w/2+(x-(xmin+xmax)/2)*scale,h/2+(y-(ymin+ymax)/2)*scale]);
  const isValid=(i:number)=>Number.isInteger(i)&&coords[i]?.every(Number.isFinite);
  const color=(bc:string)=>bc==="open"?"#38bdf8":bc==="closed"?"#fb923c":bc==="anechoic"?"#34d399":"#cbd5e1";
  return <div className="rounded border border-slate-700 bg-slate-950 p-2">
    <div className="flex flex-wrap justify-between text-[10px] text-slate-300"><span className="font-semibold">Editable acoustic topology (isometric schematic)</span><span>+X / +Y / +Z actual coordinates</span></div>
    <svg role="img" aria-label="Acoustic network topology schematic" viewBox={`0 0 ${w} ${h}`} className="w-full">
      {spec.pipes.map((p,i)=>{
        if(!isValid(p.startNode)||!isValid(p.endNode))return null;
        const [x1,y1]=coords[p.startNode],[x2,y2]=coords[p.endNode];
        return <g key={i}><line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#64748b" strokeWidth={3}/><text x={(x1+x2)/2} y={(y1+y2)/2-6} textAnchor="middle" fontSize={10} fill="#cbd5e1">{p.id}</text></g>;
      })}
      {(spec.orifices??[]).map((p,i)=>{
        if(!isValid(p.startNode)||!isValid(p.endNode))return null;
        const [x1,y1]=coords[p.startNode],[x2,y2]=coords[p.endNode];
        return <g key={i}><line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#f59e0b" strokeDasharray="4 4" strokeWidth={1.5}/><text x={(x1+x2)/2} y={(y1+y2)/2+12} textAnchor="middle" fill="#fbbf24" fontSize={10}>{p.id}</text></g>;
      })}
      {spec.nodes.map((n,i)=>{
        if(!isValid(i))return null;const [x,y]=coords[i],source=spec.sources.some(s=>s.nodeIndex===i);
        return <g key={i}><title>{n.id}: {n.bcKind}, [{n.positionM.join(", ")}] m</title>
          {source&&<circle cx={x} cy={y} r={10} fill="none" stroke="#c084fc" strokeWidth={2}/>}
          <circle cx={x} cy={y} r={5} fill={color(n.bcKind)} stroke="#0f172a"/>
          <text x={x} y={y+17} textAnchor="middle" fill="#e2e8f0" fontSize={10}>{n.id}</text>
        </g>;
      })}
    </svg>
    <div className="flex flex-wrap gap-3 text-[10px] text-slate-300"><span className="text-sky-400">● Open</span><span className="text-orange-400">● Closed</span><span className="text-emerald-400">● Matched</span><span>● Internal</span><span className="text-purple-400">○ Source</span><span className="text-amber-400">┄ Orifice</span></div>
  </div>;
}
