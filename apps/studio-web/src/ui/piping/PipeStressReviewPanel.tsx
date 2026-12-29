import { useState } from "react";
import { reviewNetworkForPipeStress, projectReviewedVisualMarkers, type PipeStressReviewInput, type PipingNetworkSpec, type NonlinearPipeSupportSpec, type Vec3 } from "@g3d/core-contracts";
type Props = { network: PipingNetworkSpec; onTransfer: (r: PipeStressReviewInput) => void; onSelect: (kind: "node" | "segment", id: string) => void };
const materialFields = [
  ["youngsModulusPa", "Young's modulus (Pa)"], ["poissonsRatio", "Poisson ratio"],
  ["metalDensityKgM3", "Metal density (kg/m³)"], ["thermalAlphaPerK", "Thermal expansion (1/K)"],
  ["allowableScPa", "Sc (Pa)"], ["allowableShPa", "Sh (Pa)"], ["cyclicFactorF", "Cyclic factor"]
] as const;
const operatingFields = [
  ["pressurePa", "Gauge pressure (Pa)"], ["deltaTempC", "ΔT (°C)"], ["fluidDensityKgM3", "Fluid density (kg/m³)"],
  ["insulationMassKgM", "Insulation (kg/m)"], ["corrosionAllowanceMm", "Corrosion (mm)"]
] as const;
export function PipeStressReviewPanel({ network, onTransfer, onSelect }: Props) {
  const [fields, setFields] = useState<Record<string, string>>({});
  const [liberal, setLiberal] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [selected,setSelected]=useState<string[]>([]),[preview,setPreview]=useState<string[]|null>(null),[applied,setApplied]=useState<string[]>([]);
  const topology=projectReviewedVisualMarkers(network);
  const previewed=preview ? projectReviewedVisualMarkers(network,preview) : null;
  const val = (key: string) => fields[key]?.trim() ? Number(fields[key]) : NaN;
  const input = (key: string, label: string, placeholder?: string) => <label key={key} className="block text-slate-300">{label}<input aria-label={label + " " + key} type="number" step="any" value={fields[key] ?? ""} placeholder={placeholder} onChange={e => { setAccepted(false); setFields(f => ({ ...f, [key]: e.target.value })); }} className="block w-full border border-slate-600 rounded bg-slate-950 p-1" /></label>;
  const material = Object.fromEntries(materialFields.map(([k]) => [k, val("m:" + k)])) as unknown as PipeStressReviewInput["material"];
  material.useLiberalAllowable = liberal === "yes";
  const operatingBySegment = Object.fromEntries(network.segments.map(seg => [seg.id, Object.fromEntries(operatingFields.map(([k]) => [k, val(seg.id + ":" + k)]))])) as PipeStressReviewInput["operatingBySegment"];
  const supportsByRecord: Record<string, NonlinearPipeSupportSpec> = {};
  const records = network.nodes.flatMap((n, nodeIndex) => (n.supports ?? []).map(s => ({ n, nodeIndex, s })));
  for (const { s, nodeIndex } of records) {
    const f = s.family.toUpperCase().replace(/[_ -]/g, ""), k = s.id;
    const gapM = val(k + ":gap") / 1000, stiffnessNm = val(k + ":stiff"), direction = ["x", "y", "z"].map(a => val(k + ":" + a)) as Vec3;
    if (f === "ANCHOR") supportsByRecord[k] = { kind: "anchor", nodeIndex };
    else if (f === "REST") supportsByRecord[k] = { kind: "rest_y", nodeIndex, gapM, stiffnessNm, frictionMu: val(k + ":mu") };
    else if (f === "GUIDE") supportsByRecord[k] = { kind: "guide_gap", nodeIndex, gapM, direction, stiffnessNm };
    else if (f === "LINESTOP" || f === "LIMITSTOP") supportsByRecord[k] = { kind: "limit_stop", nodeIndex, posGapM: gapM, negGapM: fields[k + ":negative"]?.trim() ? val(k + ":negative") / 1000 : undefined, direction, stiffnessNm };
    else if (["SPRING", "SPRINGCAN", "SPRINGHANGER"].includes(f)) supportsByRecord[k] = { kind: "spring_hanger", nodeIndex, coldLoadN: val(k + ":cold"), springRateNm: val(k + ":rate") };
  }
  const review = { material, operatingBySegment, supportsByRecord, excludedVisualMarkerProposalIds:applied };
  const result = reviewNetworkForPipeStress(network, review);
  return <section aria-label="Pipe stress source review" className="space-y-2 rounded border border-amber-700 p-2">
    <h3 className="font-semibold text-amber-200">B31.3 candidate · Review source model</h3>
    <p>No inferred restraints or case defaults. Only bounded straight beam mechanics are currently eligible; complex fittings remain HOLD.</p>
    <div role="status">{result.issues.length ? `HOLD · ${result.issues.length} issues` : "INPUT READY · candidate only"}</div>
    {topology.proposals.length>0 && <details open className="rounded border border-slate-700 p-1"><summary>TopoFix · {topology.proposals.length} source-backed visual markers</summary>
      <p>These markers have exact restraint-anchor and host-station evidence. Preview and apply only to structural projection; the original drawing is unchanged.</p>
      <div className="max-h-36 overflow-auto">{topology.proposals.map(p=><label key={p.id} className="block"><input type="checkbox" checked={selected.includes(p.id)} onChange={e=>{setSelected(v=>e.target.checked?[...v,p.id]:v.filter(x=>x!==p.id));setPreview(null);setAccepted(false);}}/> {p.markerLabel} → {p.hostNodeId} ({p.restraintIds.join(", ")})</label>)}</div>
      <div className="flex gap-1"><button type="button" onClick={()=>{setSelected(topology.proposals.map(p=>p.id));setPreview(null);setAccepted(false);}}>Select eligible</button><button type="button" disabled={!selected.length} onClick={()=>setPreview([...selected])}>Preview selected</button></div>
      {previewed && <div role="status">Preview: {network.nodes.length} → {previewed.network.nodes.length} structural nodes; {network.segments.length} members and all support records retained. <button type="button" disabled={previewed.rejectedIds.length!==0} onClick={()=>{setApplied(preview!);setPreview(null);setAccepted(false);}}>Apply projection</button></div>}
      {applied.length>0 && <div role="status">Applied {applied.length} visual marker exclusions to structural preview, no source mutation. <button type="button" onClick={()=>{setApplied([]);setPreview(null);setAccepted(false);}}>Undo projection</button></div>}
    </details>}
    <details open><summary>Topology / source issues</summary><ul className="max-h-48 overflow-auto">
      {result.issues.map((issue, i) => {
        const focus = issue.entity === "node" || issue.entity === "segment" ? { kind: issue.entity, id: issue.id } :
          (() => { const n = network.nodes.find(n => n.supports?.some(s => s.id === issue.id) || n.sourceAnchorIds?.includes(issue.id)); return n ? { kind: "node" as const, id: n.id } : null; })();
        return <li key={i} className="border-b border-slate-700 py-1">
          {focus ? <button type="button" className="text-sky-300 underline" onClick={() => onSelect(focus.kind as "node" | "segment", focus.id)}>{issue.id}</button> : <span>{issue.id}</span>} · {issue.message}
        </li>;
      })}
    </ul></details>
    <details><summary>Reviewed material / allowable basis</summary>{materialFields.map(([k, label]) => input("m:" + k, label))}
      <label>Liberal allowable <select value={liberal} onChange={e => { setAccepted(false); setLiberal(e.target.value); }}><option value="">Select explicitly</option><option value="no">No</option><option value="yes">Yes</option></select></label>
    </details>
    <details><summary>Reviewed operating conditions ({network.segments.length})</summary>{network.segments.map(seg => <details key={seg.id}><summary>{seg.label}</summary>{operatingFields.map(([k, label]) => input(seg.id + ":" + k, label, k === "pressurePa" ? String(seg.operatingPressurePa) : k === "fluidDensityKgM3" ? String(seg.fluidDensityKgM3) : undefined))}</details>)}</details>
    <details><summary>Review explicit restraint records ({records.length})</summary>{records.map(({ s, n }, i) => <details key={i}><summary>{s.id} · {s.family} · {n.label}</summary>
      <p>Source: {s.axis ?? "direction not supplied"} · {s.gapMm === undefined ? "gap not supplied" : s.gapMm + " mm"}</p>
      {s.family.toUpperCase() !== "ANCHOR" && <>
        {/SPRING/i.test(s.family) ? <>{input(s.id + ":cold", "Cold load (N)")}{input(s.id + ":rate", "Spring rate (N/m)")}</> :
          <>{input(s.id + ":gap", "Gap (mm)")}{input(s.id + ":stiff", "Stiffness (N/m)")}{/REST/i.test(s.family) ? input(s.id + ":mu", "Friction μ") : <>{["x", "y", "z"].map(a => input(s.id + ":" + a, "Direction " + a))}{/STOP/i.test(s.family) && input(s.id + ":negative", "Opposite gap (mm, blank for one-way)")}</>}</>}
      </>}
    </details>)}</details>
    <label className="block"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} /> I reviewed all entered properties against source and accept this bounded candidate calculation.</label>
    <button type="button" disabled={!result.spec || !accepted || !liberal} onClick={() => onTransfer(review)} className="w-full rounded bg-orange-700 p-1 disabled:opacity-40">Transfer reviewed model to solver</button>
  </section>;
}
