import {useState} from "react";
import {ASME_MATERIALS_DB, type PipingNetworkSpec, type PipeScheduleInfo} from "@g3d/core-contracts";
import {section} from "./modelCommands";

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
  const [nps,schedule]=size.split("/");
  const selected=section(rows,nps,schedule);
  const available=ASME_MATERIALS_DB.some(m=>m.id===grade);
  return <details>
    <summary>Project line class</summary>
    <label>Starting section<select aria-label="Starting section" value={size} onChange={e=>setSize(e.target.value)}>
      <option value="">Select NPS and schedule</option>
      {rows.map(row=><optgroup key={row.nps} label={"NPS "+row.nps}>
        {Object.keys(row.wallsMm).map(s=><option key={s} value={row.nps+"/"+s}>{row.nps}" · Sch {s}</option>)}
      </optgroup>)}
    </select></label>
    {size&&!selected&&<p className="mf-alert">Unavailable class row {size}. Choose a listed section.</p>}
    {selected&&<p>{selected.sectionSource} · {selected.outerDiameterMm} × {selected.wallThicknessMm} mm</p>}
    <label>Material grade<select aria-label="Material grade" value={grade} onChange={e=>setGrade(e.target.value)}>
      <option value="">Choose grade</option>
      {ASME_MATERIALS_DB.map(m=><option key={m.id} value={m.id}>{m.specName}</option>)}
    </select></label>
    <label>Class temperature · °C<input type="number" value={temp} onChange={e=>setTemp(e.target.value)}/></label>
    <p>Used for new routes without a host. Existing sections stay unchanged. Confirm stress loads in Analysis.</p>
    <button disabled={!selected||!available||!temp.trim()||!Number.isFinite(+temp)}
      onClick={()=>commit({...net,lineClass:{nps,schedule,grade,tempC:+temp}},"Set project line class")}>Set line class</button>
  </details>;
}
