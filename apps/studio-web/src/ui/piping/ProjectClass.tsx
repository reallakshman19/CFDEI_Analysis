import {useState} from "react";
import {ASME_MATERIALS_DB, evaluateAsmeMaterialAtTemp, type AsmeFlangeClass, type PipingNetworkSpec, type PipeScheduleInfo} from "@g3d/core-contracts";
import {section} from "./modelCommands";
import {evaluateAsmePtRating} from "./pipingSpecCatalog";

type Props = {
  net:PipingNetworkSpec;
  rows:readonly PipeScheduleInfo[];
  commit:(net:PipingNetworkSpec,label:string)=>void;
};

/** The project basis is an explicit starting point. Existing spans keep their own receipts. */
export function ProjectClass({net,rows,commit}:Props){
  const line=net.lineClass;
  const [size,setSize]=useState(line?.nps?line.nps+"/"+line.schedule:"");
  const [grade,setGrade]=useState(line?.grade??"");
  const [temp,setTemp]=useState(line?.tempC?.toString()??"");
  const [ratingClass,setRatingClass]=useState<AsmeFlangeClass>(line?.ratingClass??300);
  const [pressureBar,setPressureBar]=useState(line?.designPressureBar?.toString()??"");
  const [nps,schedule]=size.split("/");
  const selected=section(rows,nps,schedule);
  const matGrade=ASME_MATERIALS_DB.find(m=>m.id===grade);
  const available=Boolean(matGrade);
  const ratedBar=matGrade&&temp.trim()&&Number.isFinite(+temp)
    ? evaluateAsmePtRating(ratingClass,matGrade.family,+temp)
    : undefined;
  const evalMat=matGrade&&temp.trim()&&Number.isFinite(+temp)
    ? evaluateAsmeMaterialAtTemp(grade,+temp)
    : undefined;
  return <details>
    <summary>Project line spec (Pipe, Material, Rating)</summary>
    <label>Pipe Size &amp; Schedule<select aria-label="Starting section" value={size} onChange={e=>setSize(e.target.value)}>
      <option value="">Select NPS and schedule</option>
      {rows.map(row=><optgroup key={row.nps} label={"NPS "+row.nps}>
        {Object.keys(row.wallsMm).map(s=><option key={s} value={row.nps+"/"+s}>{row.nps}" · Sch {s}</option>)}
      </optgroup>)}
    </select></label>
    {size&&!selected&&<p className="mf-alert">Unavailable class row {size}. Choose a listed section.</p>}
    {selected&&<p>{selected.sectionSource} · {selected.outerDiameterMm} × {selected.wallThicknessMm} mm</p>}
    <label>Flange &amp; Valve Class<select aria-label="Flange rating class" value={ratingClass} onChange={e=>setRatingClass(Number(e.target.value) as AsmeFlangeClass)}>
      <option value={150}>ASME Class 150#</option>
      <option value={300}>ASME Class 300#</option>
      <option value={600}>ASME Class 600#</option>
      <option value={900}>ASME Class 900#</option>
    </select></label>
    <label>Material grade<select aria-label="Material grade" value={grade} onChange={e=>setGrade(e.target.value)}>
      <option value="">Choose grade</option>
      {ASME_MATERIALS_DB.map(m=><option key={m.id} value={m.id}>{m.specName}</option>)}
    </select></label>
    <label>Design temperature · °C<input type="number" value={temp} onChange={e=>setTemp(e.target.value)}/></label>
    <label>Design pressure · bar (optional)<input type="number" step="any" min={0} value={pressureBar} onChange={e=>setPressureBar(e.target.value)}/></label>
    {ratedBar!==undefined&&evalMat&&(
      <p className={pressureBar&&+pressureBar>ratedBar?"mf-alert":"mf-note"}>
        ASME B16.5 Cl.{ratingClass}# rated {ratedBar} bar @ {temp}°C · B31.3 S = {(evalMat.b313HotShPa/1e6).toFixed(1)} MPa
      </p>
    )}
    <p>Applies to new runs and catalog suggestions. Existing spans keep their own size receipts.</p>
    <button disabled={!selected||!available||!temp.trim()||!Number.isFinite(+temp)}
      onClick={()=>commit({...net,lineClass:{nps,schedule,grade,tempC:+temp,ratingClass,designPressureBar:pressureBar.trim()&&Number.isFinite(+pressureBar)?+pressureBar:undefined}},"Set project line class")}>Set line spec</button>
  </details>;
}
