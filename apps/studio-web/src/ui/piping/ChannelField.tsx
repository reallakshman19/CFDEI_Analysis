import {useEffect,useRef,useState} from "react";
import type {LbmSliceFrame} from "@g3d/core-contracts";

export function ChannelField({frames}:{frames:LbmSliceFrame[]}){
  const [i,index]=useState(frames.length-1),[playing,play]=useState(false);
  const [pressure,setPressure]=useState(false),[clip,setClip]=useState(100);
  const [cell,probe]=useState(Math.floor(frames[0].height/2)*frames[0].width+Math.floor(frames[0].width/2));
  const canvas=useRef<HTMLCanvasElement>(null),f=frames[i];
  const values=pressure?f.pressureCoeff:f.speedMs;
  const shown=values.filter((_,j)=>!f.solidMask[j]);
  const lo=Math.min(...shown),hi=Math.max(...shown);
  useEffect(()=>{
    if(!playing)return;
    const handle=setInterval(()=>index(x=>(x+1)%frames.length),350);
    return ()=>clearInterval(handle);
  },[playing,frames]);
  useEffect(()=>{
    const c=canvas.current?.getContext("2d");
    if(!c)return;
    for(let j=0;j<values.length;j++){
      const x=j%f.width,y=f.height-1-Math.floor(j/f.width);
      const level=(values[j]-lo)/(hi-lo||1);
      c.fillStyle=x>=f.width*clip/100?"#101c2b":f.solidMask[j]?"#526478":"hsl("+(220-level*205)+" 80% 55%)";
      c.fillRect(x*12,y*12,12,12);
      if(j===cell){c.strokeStyle="white";c.strokeRect(x*12+1,y*12+1,10,10);}
    }
  },[values,f,cell,clip,lo,hi]);
  return <>
    <h3>Channel · Z midplane</h3>
    <p>Step {f.step} · {f.physicalTimeS.toPrecision(5)} s · {f.backend}</p>
    <div className="mf-grid"><button aria-pressed={!pressure} onClick={()=>setPressure(false)}>Speed · m/s</button>
      <button aria-pressed={pressure} onClick={()=>setPressure(true)}>Pressure · Cp</button></div>
    <canvas ref={canvas} aria-label="Midplane field" width={12*f.width} height={12*f.height} style={{width:"100%",cursor:"crosshair"}}
      onClick={e=>{
        const b=e.currentTarget.getBoundingClientRect(),x=Math.floor(f.width*(e.clientX-b.left)/b.width);
        if(x<f.width*clip/100)probe(x+(f.height-1-Math.floor(f.height*(e.clientY-b.top)/b.height))*f.width);
      }}/>
    <div className="mf-scale"/><div className="mf-line"><span>{lo.toPrecision(4)}</span><span>{hi.toPrecision(4)}</span></div>
    <p className="mf-note">Cell ({cell%f.width}, {Math.floor(cell/f.width)}) · {cell%f.width>=f.width*clip/100?"clipped":
      f.solidMask[cell]?"wall":values[cell].toPrecision(6)+(pressure?" Cp (dimensionless)":" m/s")}</p>
    <label>Frame<input type="range" min="0" max={frames.length-1} value={i} onChange={e=>{play(false);index(+e.target.value);}}/></label>
    <button onClick={()=>play(!playing)}>{playing?"Pause":"Play history"}</button>
    <label>Clip X · {clip}%<input type="range" min="1" max="100" value={clip} onChange={e=>setClip(+e.target.value)}/></label>
    <p>Mean {f.channelMeanVelocityMs?.toPrecision(6)} m/s · profile RMS {f.channelProfileRmsPct?.toPrecision(4)}% · mass drift {f.massDriftPct.toPrecision(3)}%</p>
    <p>Uniform body forcing. Cp is local lattice pressure coefficient. Void fraction unavailable in this single-phase solve.</p>
  </>;
}
