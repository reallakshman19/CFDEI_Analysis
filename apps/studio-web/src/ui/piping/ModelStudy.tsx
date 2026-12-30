import {useState} from "react";
import {ASME_MATERIALS_DB,evaluateAsmeMaterialAtTemp,reviewNetworkForPipeStress,
  type PipingNetworkSpec, type PipeStressReviewInput} from "@g3d/core-contracts";
import { PipeStressReviewPanel } from "./PipeStressReviewPanel";

type Props={net:PipingNetworkSpec;transfer:(input:PipeStressReviewInput,grade?:string,temp?:number)=>void;
  pick:(kind:"node"|"segment",id:string)=>void};
const conditions = [
  ["pressurePa","Pressure · Pa"],["fluidDensityKgM3","Contents · kg/m³"],
  ["deltaTempC","ΔT · °C"],["insulationMassKgM","Lagging · kg/m"],
  ["corrosionAllowanceMm","Corrosion · mm"],["cyclicFactorF","Cycle factor"]
] as const;

export function ModelStudy({net,transfer,pick}:Props) {
  const [full,setFull]=useState(!!net.structuralSource);
  const [grade,setGrade]=useState(net.lineClass?.grade??"");
  const [temp,setTemp]=useState(net.lineClass?.tempC?.toString()??"");
  const [fields,setFields]=useState<Record<string,string>>({});
  const [liberal,setLiberal]=useState("");
  const [accept,setAccept]=useState(false);
  const row=ASME_MATERIALS_DB.find(g=>g.id===grade);
  const db=row&&temp.trim()&&Number.isFinite(+temp)?evaluateAsmeMaterialAtTemp(grade,+temp):null;
  if(full)return <><button onClick={()=>setFull(false)}>← Uniform beam study</button>
    <PipeStressReviewPanel network={net} onSelect={pick} onTransfer={v=>transfer(v)}/></>;
  const values=Object.fromEntries(conditions.map(([id])=>[id,fields[id]?.trim()?Number(fields[id]):NaN]));
  const {cyclicFactorF, ...operating}=values;
  const input:PipeStressReviewInput|undefined=db&&row?{
    material:{youngsModulusPa:db.youngsModulusPa,poissonsRatio:row.poissonsRatio,
      metalDensityKgM3:row.densityKgM3,thermalAlphaPerK:db.alphaMeanPerK,
      allowableScPa:db.b313ColdScPa,allowableShPa:db.b313HotShPa,
      cyclicFactorF,useLiberalAllowable:liberal?liberal==="yes":undefined},
    operatingBySegment:Object.fromEntries(net.segments.map(s=>[s.id,operating])) as PipeStressReviewInput["operatingBySegment"],
    supportsByRecord:Object.fromEntries(net.nodes.flatMap((n,nodeIndex)=>(n.supports??[])
      .filter(s=>s.family==="ANCHOR").map(s=>[s.id,{kind:"anchor",nodeIndex} as const])))
  }:undefined;
  const review=reviewNetworkForPipeStress(net,input);
  const different=net.segments.some(s=>s.operatingPressurePa!==values.pressurePa||s.fluidDensityKgM3!==values.fluidDensityKgM3);
  return <section onChangeCapture={e=>{if((e.target as HTMLInputElement).type!=="checkbox")setAccept(false);}}>
    <h3>Beam stress · uniform basis</h3>
    <p>Applies to {net.segments.length} spans and {Object.keys(input?.supportsByRecord??{}).length} explicit anchors.</p>
    <label>Project material · local ASME table
      <select aria-label="Project material" value={grade} onChange={e=>setGrade(e.target.value)}>
        <option value="">Choose grade</option>
        {ASME_MATERIALS_DB.map(g=><option key={g.id} value={g.id}>{g.specName}</option>)}
      </select>
    </label>
    <label>Material temperature · °C<input type="number" value={temp} onChange={e=>setTemp(e.target.value)}/></label>
    {db&&row&&<p className="mf-note">E {+(db.youngsModulusPa/1e9).toFixed(4)} GPa · ν {row.poissonsRatio} · ρ {row.densityKgM3} kg/m³<br/>
      α {(db.alphaMeanPerK*1e6).toFixed(3)} µ/K · Sc / Sh {db.b313ColdScPa/1e6} / {db.b313HotShPa/1e6} MPa</p>}
    {db?.tempWarning&&<p className="mf-alert">{db.tempWarning}</p>}
    <div className="mf-grid">{conditions.map(([id,label])=><label key={id}>{label}
      <input aria-label={label} value={fields[id]??""} type="number" step="any"
        onChange={e=>setFields({...fields,[id]:e.target.value})}/></label>)}</div>
    <label>Liberal allowable<select aria-label="Liberal allowable" value={liberal} onChange={e=>setLiberal(e.target.value)}>
      <option value="">Choose</option><option value="no">No</option><option value="yes">Yes</option></select></label>
    {different&&<p className="mf-alert">Study overrides screening pressure or density. Check the values on each span.</p>}
    {review.issues.slice(0,3).map((v,i)=><p key={i} className="mf-alert">{v.message}</p>)}
    <label><input type="checkbox" checked={accept} onChange={e=>setAccept(e.target.checked)}/> I reviewed the uniform basis and anchor locations</label>
    <button className="mf-primary" disabled={!accept||!review.spec||!liberal||!db||!!db.tempWarning}
      onClick={()=>input&&transfer(input,grade,+temp)}>Transfer to solver</button>
    <button onClick={()=>setFull(true)}>Full source and support review →</button>
  </section>;
}
