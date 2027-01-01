import type {PipingNetworkSpec,PipingNodeSpec,PipingSupportRecordSpec} from "@g3d/core-contracts";
import {CommittedNumInput} from "./CommittedNumInput";
import type {RestraintPatch} from "./isoRestraintEdit";
import type {IsoSupportFamily} from "./isoDrawOpsExtra";
import {useState} from "react";

const families:IsoSupportFamily[]=["ANCHOR","GUIDE","REST","LINE_STOP","SPRING_CAN"];
type Props={net:PipingNetworkSpec;node:PipingNodeSpec;editAllowed:boolean;
  onAssign:(family:IsoSupportFamily)=>void;onEdit:(id:string,patch:RestraintPatch)=>void};
function OptionalNumber({label,value,change}:{label:string;value:unknown;change:(value:number)=>void}){
  return <label>{label}<input type="number" min="0" step="any" key={String(value)} defaultValue={typeof value==="number"?value:""}
    onBlur={e=>{const raw=e.currentTarget.value;if(raw.trim()&&Number.isFinite(+raw)&&+raw>=0&&+raw!==value)change(+raw);}}/></label>;
}
function Restraint({law,hosts,edit}:{law:PipingSupportRecordSpec;hosts:PipingNetworkSpec["segments"];edit:(patch:RestraintPatch)=>void}){
  const paired=!!law.localGuide||Array.isArray(law.sourceAttrs?.direction);
  const direction=law.sourceAttrs?.direction;
  return <div className="iso-placement-facts">
    <strong>{law.family} · {law.tag??law.id}</strong><small>{law.id}</small>
    {paired?<small>Local direction: {Array.isArray(direction)?direction.join(", "):"Unresolved"} · Host {law.hostSegmentId??"not supplied"}</small>:
      <div className="iso-form-grid">
        <label>Direction<select value={law.axis??""} onChange={e=>edit({axis:e.target.value||undefined})}>
          <option value="">Unspecified</option>{["X","Y","Z"].map(x=><option key={x}>{x}</option>)}</select></label>
        <label>Sign<select value={law.sign??""} onChange={e=>edit({sign:e.target.value||undefined})}>
          <option value="">Unspecified</option><option>+</option><option>-</option></select></label>
        <label>Host span<select value={law.hostSegmentId??""} onChange={e=>edit({hostSegmentId:e.target.value||undefined})}>
          <option value="">Unspecified</option>{hosts.map(s=><option value={s.id} key={s.id}>{s.label}</option>)}</select></label>
      </div>}
    <div className="iso-form-grid">
      <OptionalNumber label={"Gap (mm) — "+law.family} value={law.gapMm} change={gapMm=>edit({gapMm})}/>
      {law.localGuide&&<label>Guide stiffness (N/mm)<CommittedNumInput className="" syncKey={law.id} value={law.localGuide.stiffnessNmm} min={0.000001} onCommit={stiffnessNmm=>edit({stiffnessNmm})}/></label>}
      {law.family==="SPRING_CAN"&&<>
        <OptionalNumber label="Spring rate (N/mm)" value={law.sourceAttrs?.springRateNPerMm} change={springRateNPerMm=>edit({springRateNPerMm})}/>
        <OptionalNumber label="Cold load (N)" value={law.sourceAttrs?.coldLoadN} change={coldLoadN=>edit({coldLoadN})}/>
        {!law.springResolved&&<small>Spring properties unresolved; review direction, rate and cold load.</small>}
      </>}
    </div>
  </div>;
}
export function IsoRestraintEditor({net,node,editAllowed,onAssign,onEdit}:Props){
  const [family,setFamily]=useState<IsoSupportFamily|"">("");
  const hosts=net.segments.filter(s=>s.startNodeId===node.id||s.endNodeId===node.id);
  return <section>
    <div className="iso-manual-row"><label>Add restraint ({node.label})<select aria-label="Node support restraint" disabled={!editAllowed}
      value={family} onChange={e=>setFamily(e.target.value as IsoSupportFamily)}>
      <option value="">Choose restraint</option>{families.map(f=><option value={f} key={f}>{f.replace("_"," ")}</option>)}
      <option value="FREE">Clear all restraints</option></select></label>
      <button type="button" className="iso-apply-btn" disabled={!editAllowed||!family} onClick={()=>{if(family){onAssign(family);setFamily("");}}}>Apply restraint</button></div>
    {node.supports?.map(law=><Restraint key={law.id} law={law} hosts={hosts} edit={patch=>onEdit(law.id,patch)}/>)}
  </section>;
}
