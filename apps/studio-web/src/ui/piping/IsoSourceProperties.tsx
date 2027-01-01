import type { PipingNetworkSpec,PipingNodeSpec,PipingSegmentSpec } from "@g3d/core-contracts";
import type { PipingPickHit } from "@g3d/viewport-gpu";
import { hasUnresolvedPtsScreening } from "@g3d/core-contracts";

const shown=(value:unknown,unit="")=>typeof value==="number"&&Number.isFinite(value)?`${value}${unit?" "+unit:""}`:typeof value==="string"&&value.trim()?value:"Not supplied";
interface Props{net:PipingNetworkSpec;node?:PipingNodeSpec;seg?:PipingSegmentSpec;lengthM:number|null;onSelect:(hit:PipingPickHit)=>void;}
/** Read-only source inspection, never reuse authorship catalogue defaults as imported evidence. */
export function IsoSourceProperties({net,node,seg,lengthM,onSelect}:Props){
  const source=net.structuralSource!,binding=seg?.sourceBinding;
  const evidence=binding?source.operatingEvidence[binding.componentId]:undefined;
  const graphic=seg?.componentGraphic;
  const adjacent=node?net.segments.filter(s=>s.startNodeId===node.id||s.endNodeId===node.id):[];
  const raw=binding?source.components.find(c=>c.id===binding.componentId):undefined;
  const meta=raw?.meta&&typeof raw.meta==="object"?raw.meta as Record<string,unknown>:undefined;
  return <div className="iso-waterfall" data-iso-waterfall data-iso-source-inspector>
    <section className="iso-wf-tier"><div className="iso-wf-head"><span className="iso-wf-step">Source selection</span><span className="iso-pill">Source review</span></div>
      <strong>{seg?`${seg.label} · ${seg.componentClass??"Span"}`:node?`${node.label} · ${node.kind}`:"Select source geometry"}</strong>
      <p>Original source retained. Displayed geometry is not catalogue qualification.</p>
      {hasUnresolvedPtsScreening(net)&&<p>Source inputs unresolved or dry; EI screening not evaluated.</p>}
      {node&&<><div>Position (m, Y up): {node.positionM.map(v=>shown(v)).join(", ")}</div>
        {adjacent.map(s=><button key={s.id} type="button" className="iso-mini-btn" onClick={()=>onSelect({kind:"segment",id:s.id})}>Inspect {s.label}</button>)}</>}
    </section>
    {seg&&<section className="iso-wf-tier"><div className="iso-wf-head"><span className="iso-wf-step">Source section &amp; process</span></div>
      <div>OD / wall: {shown(evidence?.outerDiameterMm??seg.outerDiameterMm,"mm")} / {shown(evidence?.wallThicknessMm??seg.wallThicknessMm,"mm")}</div>
      <div>Displayed span length: {shown(lengthM,"m")}</div><div>Material: {shown(evidence?.materialId)}</div>
      <div>Schedule: {shown(seg.schedule==="Custom"?undefined:seg.schedule)}</div>
      <div>Section basis: {shown(meta?.sectionBasis??seg.sectionSource)}</div>
      <div>Source pressure: {shown(evidence?.pressure1Pa,"Pa")} · {shown(evidence?.pressureBasis)}</div>
      <div>Source operating temperature: {shown(evidence?.temperature1C,"°C")}</div>
      <div>Source fluid density: {shown(evidence?.fluidDensityKgM3,"kg/m³")}</div>
      {graphic&&<><div>Fitting: {shown(graphic.subtype)}</div>{seg.componentClass==="FLANGE"&&<div>Mating face: {shown(graphic.flangeMatingFace)} · Facing: {shown(meta?.facing)}</div>}
        {seg.componentClass==="REDUCER"&&<div>Outlet OD / wall: {shown(graphic.smallOdMm,"mm")} / {shown(graphic.smallWallMm,"mm")}</div>}</>}
    </section>}
    {node&&<section className="iso-wf-tier"><div className="iso-wf-head"><span className="iso-wf-step">Source restraints</span></div>
      {node.supports?.length?node.supports.map(s=><div key={s.id}><strong>{s.id} · {s.family}</strong><div>Direction: {s.sourceAttrs?.nativeLawUnresolved===true?"Direction unresolved":s.axis?`${s.sign??""}${s.axis}`:"Not supplied"} · Gap: {shown(s.gapMm,"mm")}</div>
        {s.sourceAttrs?.nativeLawUnresolved===true&&<div className="text-amber-300" role="status">Source law unresolved: {shown(s.sourceAttrs.nativeLawReviewMessage)}
          <details><summary>Original source restraint records</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify({support:source.supports.find(r=>r.id===s.id),anchor:source.anchors.find(r=>r.id===s.sourceAttrs?.sourceSupportAnchorId)},null,2)}</pre></details>
        </div>}
        {s.sourceAttrs?.nativeIdealAxis===true&&<div>Explicit ideal restraint axis; no finite stiffness supplied.</div>}
        {s.sourceAttrs?.nativeSpringRateNPerMm!==undefined&&<div>Spring stiffness: {shown(s.sourceAttrs.nativeSpringRateNPerMm,"N/mm")}</div>}
        {s.sourceAttrs&&<div>Normal stiffness: {shown(s.sourceAttrs.normalStiffnessNPerMm,"N/mm")} · Tangential stiffness: {shown(s.sourceAttrs.tangentialStiffnessNPerMm,"N/mm")} · Friction: {shown(s.sourceAttrs.frictionCoefficient)}</div>}</div>):<div>No source restraint assigned.</div>}
    </section>}
  </div>;
}
