import { sectionViewer, type SectionScene, type SectionPoint } from "@g3d/viewport-gpu";
import { useEffect, useRef, useState } from "react";
const views:Record<string,SectionPoint>={Iso:[1,0.65,1.8],Plan:[0,1,0],Elevation:[0,0,1],End:[1,0,0]};
export default function Empirical3dCanvas({network}:{network:SectionScene}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const viewer=useRef<ReturnType<typeof sectionViewer>>();
  const [error,setError]=useState(false);
  useEffect(()=>{
    try{viewer.current=sectionViewer(canvas.current!);}
    catch{setError(true);}
    return ()=>{viewer.current?.dispose();viewer.current=undefined;};
  },[]);
  useEffect(()=>viewer.current?.draw(network),[network]);
  return <div className="relative h-full w-full overflow-hidden rounded border border-slate-800">
    <canvas aria-label="Parametric 3D geometry" ref={canvas} className="block h-full w-full"/>
    {error&&<div className="absolute left-3 top-16 text-amber-300">WebGL unavailable. Use the 2D drawing.</div>}
    <div className="absolute bottom-3 left-3 flex gap-1">
      {Object.entries(views).map(([name,v])=><button key={name} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs"
        onClick={()=>viewer.current?.view(v)}>{name}</button>)}
    </div>
  </div>;
}
