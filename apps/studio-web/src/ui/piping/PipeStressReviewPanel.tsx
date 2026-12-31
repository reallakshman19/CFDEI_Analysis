import {beamBenchmarkReview,matchBeamBenchmark} from "./pipeStressBenchmarkCatalog";
import { SourceProcessLedger } from "./SourceProcessLedger";
import { useState, useEffect, useMemo } from "react";
import { PipeStressPriorEvidencePanel } from "./PipeStressPriorEvidencePanel";
import { PipeStressMaterialPackReview } from "./PipeStressMaterialPackReview";
import { PipeStressArcPreview } from "./PipeStressArcPreview";
import { reviewNetworkForPipeStress, projectReviewedVisualMarkers, reviewSourceArcs, reviewSourceFittings, reviewTwoPortFittings, projectReviewedArcs,projectReviewedTees,projectReviewedOutlets,validPipeStressReferenceCase,reviewCiiSupportProposals,projectCiiIdentities,type ReviewedMaterialReceipt,type PipeStressReferenceCase, type PipeStressReviewInput, type PipingNetworkSpec, type NonlinearPipeSupportSpec,type PriorColdMechanicalProjection,type PriorColdScheduleReceipt, type Vec3 } from "@g3d/core-contracts";
type Props = { network: PipingNetworkSpec; onTransfer: (r: PipeStressReviewInput) => void; onPriorTransfer?:(p:PriorColdMechanicalProjection,s:PriorColdScheduleReceipt)=>void; onSelect: (kind: "node" | "segment", id: string) => void };
const materialFields = [
  ["youngsModulusPa", "Young's modulus (Pa)"], ["poissonsRatio", "Poisson ratio"],
  ["metalDensityKgM3", "Metal density (kg/m³)"], ["thermalAlphaPerK", "Thermal expansion (1/K)"],
  ["allowableScPa", "Sc (Pa)"], ["allowableShPa", "Sh (Pa)"], ["cyclicFactorF", "Cyclic factor"]
] as const;
const operatingFields = [
  ["pressurePa", "Gauge pressure (Pa)"], ["deltaTempC", "ΔT (°C)"], ["fluidDensityKgM3", "Fluid density (kg/m³)"],
  ["insulationMassKgM", "Insulation (kg/m)"], ["corrosionAllowanceMm", "Corrosion (mm)"]
] as const;
export function PipeStressReviewPanel({ network, onTransfer, onPriorTransfer, onSelect }: Props) {
  const [fields, setFields] = useState<Record<string, string>>({});
  const [liberal, setLiberal] = useState("");
  const [perMemberMaterial,setPerMemberMaterial]=useState(false);
  const [materialReceipts,setMaterialReceipts]=useState<Record<string,ReviewedMaterialReceipt>>({});
  const [rankProfile,setRankProfile]=useState(false);
  const [exactNormalProfile,setExactNormalProfile]=useState(false);
  const [identitySelected,setIdentitySelected]=useState<string[]>([]),[identityPreview,setIdentityPreview]=useState<string[]|null>(null),[identityApplied,setIdentityApplied]=useState<string[]>([]);
  const [selectedCiiSupports,setSelectedCiiSupports]=useState<string[]>([]),[reviewZeroCiiGap,setReviewZeroCiiGap]=useState(false);
  const [refFormula,setRefFormula]=useState(""),[refAuthority,setRefAuthority]=useState(""),[refId,setRefId]=useState(""),[refEvidence,setRefEvidence]=useState(""),[refVerified,setRefVerified]=useState(false),[refFractions,setRefFractions]=useState(""),[sourceBeam,setSourceBeam]=useState(false),[sourcePrecision,setSourcePrecision]=useState(false);
  const [selectedTwoPorts,setSelectedTwoPorts]=useState<string[]>([]),[zeroStrainReviewed,setZeroStrainReviewed]=useState<string[]>([]);
  const [accepted, setAccepted] = useState(false);
  const [arcSelected,setArcSelected]=useState<string[]>([]),[arcPreview,setArcPreview]=useState<string[]|null>(null),[arcApplied,setArcApplied]=useState<string[]>([]);
  const [outletSelected,setOutletSelected]=useState<string[]>([]),[outletPreview,setOutletPreview]=useState<string[]|null>(null),[outletApplied,setOutletApplied]=useState<string[]>([]),[offsetReviewed,setOffsetReviewed]=useState<string[]>([]),[neckReviewed,setNeckReviewed]=useState<string[]>([]);
  const [teeSelected,setTeeSelected]=useState<string[]>([]),[teePreview,setTeePreview]=useState<string[]|null>(null),[teeApplied,setTeeApplied]=useState<string[]>([]);
  const [selected,setSelected]=useState<string[]>([]),[preview,setPreview]=useState<string[]|null>(null),[applied,setApplied]=useState<string[]>([]);
  useEffect(()=>{setFields({});setLiberal("");setAccepted(false);setPerMemberMaterial(false);setMaterialReceipts({});setRankProfile(false);setExactNormalProfile(false);setSelectedCiiSupports([]);setReviewZeroCiiGap(false);setIdentitySelected([]);setIdentityPreview(null);setIdentityApplied([]);setRefFormula("");setRefAuthority("");setRefId("");setRefEvidence("");setRefVerified(false);setRefFractions("");setSelectedTwoPorts([]);setZeroStrainReviewed([]);setSelected([]);setPreview(null);setApplied([]);setArcSelected([]);setArcPreview(null);setArcApplied([]);setTeeSelected([]);setTeePreview(null);setTeeApplied([]);setOutletSelected([]);setOutletPreview(null);setOutletApplied([]);setOffsetReviewed([]);setNeckReviewed([]);},[network]);
  const identityOptions=useMemo(()=>projectCiiIdentities(network),[network]);
  const identityWorking=useMemo(()=>projectCiiIdentities(network,identityApplied),[network,identityApplied]);
  const identityPreviewed=identityPreview?projectCiiIdentities(network,identityPreview):null;
  const topology=useMemo(()=>projectReviewedVisualMarkers(identityWorking.network),[identityWorking.network]);
  const markerWorking=useMemo(()=>projectReviewedVisualMarkers(identityWorking.network,applied).network,[identityWorking.network,applied]);
  const arcOptions=useMemo(()=>projectReviewedArcs(markerWorking),[markerWorking]);
  const previewArc=arcPreview?projectReviewedArcs(markerWorking,arcPreview):null;
  const arcWorking=useMemo(()=>projectReviewedArcs(markerWorking,arcApplied),[markerWorking,arcApplied]);
  const teeOptions=useMemo(()=>projectReviewedTees(arcWorking.network),[arcWorking.network]);
  const teeWorking=useMemo(()=>projectReviewedTees(arcWorking.network,teeApplied),[arcWorking.network,teeApplied]);
  const teePreviewed=teePreview?projectReviewedTees(arcWorking.network,teePreview):null;
  const outletOptions=useMemo(()=>projectReviewedOutlets(teeWorking.network),[teeWorking.network]);
  const outletWorking=useMemo(()=>projectReviewedOutlets(teeWorking.network,outletApplied),[teeWorking.network,outletApplied]);
  const outletPreviewed=outletPreview?projectReviewedOutlets(teeWorking.network,outletPreview):null;
  const arcFactorKeys=["inPlaneFlexibility","outOfPlaneFlexibility","torsionFlexibility","sifInPlane","sifOutOfPlane"] as const;
  const arcReview=useMemo(()=>network.structuralSource?reviewSourceArcs(network.structuralSource):null,[network]);
  const fittings=useMemo(()=>network.structuralSource?reviewSourceFittings(network.structuralSource):[],[network]);
  const previewed=preview ? projectReviewedVisualMarkers(identityWorking.network,preview) : null;
  const val = (key: string) => fields[key]?.trim() ? Number(fields[key]) : NaN;
  const input = (key: string, label: string, placeholder?: string) => <label key={key} className="block text-slate-300">{label}<input aria-label={label + " " + key} type="number" step="any" value={fields[key] ?? ""} placeholder={placeholder} onChange={e => { setAccepted(false); setFields(f => ({ ...f, [key]: e.target.value })); }} className="block w-full border border-slate-600 rounded bg-slate-950 p-1" /></label>;
  const material = Object.fromEntries(materialFields.map(([k]) => [k, val("m:" + k)])) as unknown as PipeStressReviewInput["material"];
  material.useLiberalAllowable = liberal === "" ? undefined : liberal === "yes";
  const operatingBySegment = Object.fromEntries(arcWorking.network.segments.map(seg => [seg.id, Object.fromEntries(operatingFields.map(([k]) => [k, val(seg.id + ":" + k)]))])) as PipeStressReviewInput["operatingBySegment"];
  const ciiProposals=useMemo(()=>reviewCiiSupportProposals(outletWorking.network),[outletWorking.network]);
  const ciiById=new Map(ciiProposals.map(p=>[p.id,p]));
  const supportsByRecord: Record<string, NonlinearPipeSupportSpec> = {};
  const records = network.nodes.flatMap((n, nodeIndex) => (n.supports ?? []).map(s => ({ n, nodeIndex, s })));
  for (const { s, nodeIndex } of records) {
    const f = s.family.toUpperCase().replace(/[_ -]/g, ""), k = s.id;
    const gapM = val(k + ":gap") / 1000, stiffnessNm = val(k + ":stiff"), direction = ["x", "y", "z"].map(a => val(k + ":" + a)) as Vec3;
    const cii=ciiById.get(k),kind=cii?.kind??(f==="ANCHOR"?"anchor":f==="NORMALCONSTRAINT"?"normal_constraint":f==="FIXEDDOF"?"fixed_dof":f==="REST"?"rest_y":f==="GUIDE"?"guide_gap":f==="LINESTOP"||f==="LIMITSTOP"?"limit_stop":["SPRING","SPRINGCAN","SPRINGHANGER"].includes(f)?"spring_hanger":null);
    if(cii?.reason)continue;
    if (kind === "anchor") supportsByRecord[k] = { kind:"anchor",nodeIndex };
    else if(kind==="normal_constraint"&&exactNormalProfile){const raw=s.sourceAttrs??{};supportsByRecord[k]={kind:"normal_constraint",nodeIndex,direction,gapM,bilateral:raw.bilateral===true,frictionMu:val(k+":mu"),stiffnessNm:fields[k+":stiff"]?.trim()?stiffnessNm:undefined,...(raw.bilinearYieldForceN!==undefined?{bilinear:{yieldForceN:val(k+":yield"),postYieldStiffnessNm:val(k+":post"),basis:"MONOTONIC_ELASTIC_BRANCH" as const}}:{})};}
    else if(kind==="fixed_dof"&&exactNormalProfile)supportsByRecord[k]={kind:"fixed_dof",nodeIndex,dof:val(k+":dof")};
    else if (kind === "rest_y") supportsByRecord[k] = {kind:"rest_y",nodeIndex,gapM,stiffnessNm,frictionMu:val(k+":mu")};
    else if (kind === "guide_gap") supportsByRecord[k] = {kind:"guide_gap",nodeIndex,gapM,direction,stiffnessNm};
    else if (kind === "limit_stop") supportsByRecord[k] = {kind:"limit_stop",nodeIndex,posGapM:gapM,negGapM:fields[k+":negative"]?.trim()?val(k+":negative")/1000:undefined,direction,stiffnessNm};
    else if (kind === "spring_hanger") supportsByRecord[k] = {kind:"spring_hanger",nodeIndex,coldLoadN:val(k+":cold"),springRateNm:val(k+":rate")};
  }
  const arcFactorsByComponent=Object.fromEntries(arcWorking.applied.map(p=>[p.geometry.componentId,Object.fromEntries(arcFactorKeys.map(k=>[k,val(p.id+":"+k)]))])) as PipeStressReviewInput["arcFactorsByComponent"];
  const referenceCase=refFormula?{id:refId,formula:refFormula,authority:refAuthority,evidenceRef:refEvidence,verified:refVerified,...(sourceBeam?{beamTheory:"EULER_BERNOULLI_SOURCE_REFERENCE" as const}:{}),...(sourceBeam&&exactNormalProfile&&sourcePrecision?{precisionMethod:"DOUBLE_DOUBLE_SPARSE_REFERENCE" as const}:{}),...(refFractions.trim()?{loadFractions:refFractions.split(",").map(x=>x.trim()?Number(x):NaN)}:{})} as PipeStressReferenceCase:undefined;
  const coldReference=validPipeStressReferenceCase(referenceCase);
  const twoPorts=useMemo(()=>reviewTwoPortFittings(outletWorking.network,coldReference),[outletWorking.network,coldReference]);
  const ciiRigidOptions=twoPorts.filter(p=>p.geometryEligible&&p.ciiRigid);
  const activeTwo=twoPorts.filter(p=>p.geometryEligible&&selectedTwoPorts.includes(p.segmentId));
  const rigidIds=new Set(activeTwo.filter(p=>p.kind==="rigid").map(p=>p.segmentId));
  const rigidBySegment=Object.fromEntries(activeTwo.filter(p=>p.kind==="rigid").map(p=>{const k=p.segmentId;return [k,{massKg:val(k+":bodyMass"),cogM:["x","y","z"].map(axis=>val(k+":cog:"+axis)) as Vec3,zeroThermalStrainReviewed:zeroStrainReviewed.includes(k),evidenceRef:fields[k+":bodyEvidence"]??""}];})) as PipeStressReviewInput["rigidBySegment"];
  const taperBySegment=Object.fromEntries(activeTwo.filter(p=>p.kind==="taper").map(p=>[p.segmentId,{sifInPlane:val(p.segmentId+":taperIi"),sifOutOfPlane:val(p.segmentId+":taperIo"),reviewed:true}])) as PipeStressReviewInput["taperBySegment"];
  const materialKeys=materialFields.filter(([k])=>k!=="cyclicFactorF");
  const materialBySegment=perMemberMaterial?Object.fromEntries(outletWorking.network.segments.filter(seg=>!rigidIds.has(seg.id)).map(seg=>[seg.id,Object.fromEntries(materialKeys.map(([k])=>[k,val("mat:"+seg.id+":"+k)]))])) as unknown as PipeStressReviewInput["materialBySegment"]:undefined;
  const teeByProjection=Object.fromEntries(teeWorking.applied.map(p=>[p.id,{evidenceRef:fields[p.id+":evidence"]??"",stiffness:Array.from({length:6},(_,i)=>Array.from({length:6},(_,j)=>val(p.id+":K"+Math.min(i,j)+":"+Math.max(i,j))))}]));
  const outletByProjection=Object.fromEntries(outletWorking.applied.map(p=>[p.id,{evidenceRef:fields[p.id+":evidence"]??"",stiffness:Array.from({length:6},(_,i)=>Array.from({length:6},(_,j)=>val(p.id+":K"+Math.min(i,j)+":"+Math.max(i,j)))),masslessOffsetReviewed:offsetReviewed.includes(p.id),neckAnnulusReviewed:neckReviewed.includes(p.id)}])) as PipeStressReviewInput["outletByProjection"];
  const review = { referenceCase,supportStabilityProfile:exactNormalProfile?"EXACT_NORMAL_REFERENCE" as const:rankProfile?"ACTIVE_RIGID_MODE_RANK" as const:undefined, material, materialBySegment,reviewedMaterialBySegment:materialReceipts,rigidBySegment,taperBySegment, operatingBySegment, supportsByRecord, excludedVisualMarkerProposalIds:applied,selectedCiiIdentityProjectionIds:identityApplied,selectedArcProjectionIds:arcApplied,arcFactorsByComponent,selectedTeeProjectionIds:teeApplied,teeByProjection,selectedOutletProjectionIds:outletApplied,outletByProjection };
  const result = reviewNetworkForPipeStress(network, review);
  const benchmark=matchBeamBenchmark(network);
  return <section aria-label="Pipe stress source review" className="space-y-2 rounded border border-amber-700 p-2">
    <h3 className="font-semibold text-amber-200">B31.3 candidate · Review source model</h3>
    <PipeStressPriorEvidencePanel onTransfer={onPriorTransfer}/>
    {benchmark&&<section aria-label="Benchmark validation record" className="rounded border border-sky-700 p-2"><strong>{benchmark.id} · {benchmark.title}</strong><p>Beam FEA vs hand calculation: {benchmark.formula} = {benchmark.referenceMpa.toFixed(6)} MPa. {benchmark.referenceHz!==null?`Fundamental bending analytical reference ${benchmark.referenceHz.toFixed(6)} Hz (two transverse modes). `:""}Prior actual blank UI Rust control verified. Recalculate after review; this loaded model has not solved yet.</p><p>Material E=200 GPa, ν=.3, ρ=7850 kg/m³; explicit fluid density {benchmark.fluidDensity} kg/m³; zero pressure, thermal, corrosion and insulation. Test allowable {(benchmark.allowablePa/1e6).toFixed(0)} MPa.</p><button type="button" onClick={()=>{const b=beamBenchmarkReview(network);if(!b)return;setFields(f=>({...f,...Object.fromEntries(Object.entries(b.material).filter(([,v])=>typeof v==="number").map(([k,v])=>["m:"+k,String(v)])),...Object.fromEntries(Object.entries(b.operatingBySegment["beam-control"]).map(([k,v])=>["beam-control:"+k,String(v)]))}));setLiberal("no");setAccepted(false);}}>Stage exact benchmark review inputs</button></section>}
    <label className="block"><input type="checkbox" checked={rankProfile} onChange={e=>{setRankProfile(e.target.checked);setExactNormalProfile(false);setAccepted(false);}}/> Explicit active-restraint stability review (permit components without anchors only if all six rigid modes are constrained; no artificial anchor; equilibrated stiffness solve)</label>
    <label className="block"><input type="checkbox" checked={exactNormalProfile} onChange={e=>{setExactNormalProfile(e.target.checked);setRankProfile(false);setAccepted(false);}}/> Exact normal cold reference profile (explicit ideal/finite normal, ideal friction and zero-DOF laws)</label>
    <details><summary>Named mechanical reference case (optional)</summary>
      <p>Default remains existing SUS/OPE/OCC workflow. A reviewed W or W+H reference deliberately omits pressure, thermal, occasional and seismic actions, retains original entered source P/ΔT, and is not a code check. W excludes H preload; W+H includes reviewed hanger preload.</p>
      <label>Reference formula <select aria-label="Reference formula" value={refFormula} onChange={e=>{setRefFormula(e.target.value);setRefVerified(false);setAccepted(false);}}><option value="">Existing cases (unchanged)</option><option value="W">W</option><option value="W+H">W+H</option></select></label>
      {!!refFormula&&<>
        <label className="block"><input type="checkbox" aria-label="Source Euler-Bernoulli reference" checked={sourceBeam} onChange={e=>{setSourceBeam(e.target.checked);setRefVerified(false);setAccepted(false);}}/> Source Euler–Bernoulli cold beam reference (nominal stress only; reviewed chord mesh required for bends)</label>
        {sourceBeam&&exactNormalProfile&&<label className="block"><input type="checkbox" aria-label="Source high precision Rust reference" checked={sourcePrecision} onChange={e=>{setSourcePrecision(e.target.checked);setRefVerified(false);setAccepted(false);}}/> Explicit source double-double sparse reference (Rust worker only; no lower-precision fallback)</label>}
        <label>Case identifier<input className="block bg-slate-950 border border-slate-600 p-1" aria-label="Reference case identifier" value={refId} onChange={e=>{setRefId(e.target.value);setRefVerified(false);setAccepted(false);}} /></label>
        <label>Authority <select aria-label="Reference authority" value={refAuthority} onChange={e=>{setRefAuthority(e.target.value);setRefVerified(false);setAccepted(false);}}><option value="">Select explicitly</option><option value="OWNER_BENCHMARK_REFERENCE">Owner-defined benchmark reference</option><option value="CAESAR_REPORTED_CASE">Verified CAESAR case report</option></select></label>
        <label>Source reference<input className="block bg-slate-950 border border-slate-600 p-1" aria-label="Reference case evidence" value={refEvidence} onChange={e=>{setRefEvidence(e.target.value);setRefVerified(false);setAccepted(false);}} /></label>
        {exactNormalProfile&&<label className="block">Reviewed prior load fractions (comma-separated, blank uses candidate Auto)<input aria-label="Reviewed reference load fractions" className="block bg-slate-950 border border-slate-600 p-1" value={refFractions} onChange={e=>{setRefFractions(e.target.value);setRefVerified(false);setAccepted(false);}}/></label>}
        <label className="block"><input type="checkbox" checked={refVerified} onChange={e=>{setRefVerified(e.target.checked);setAccepted(false);}}/> Verified this exact formula and original source case authority</label>
      </>}
    </details>
    {network.structuralSource && <details><summary>Original source engineering inventory ({network.structuralSource.components.length} components)</summary>
      <p>Source SHA256: {network.structuralSource.originalSha256??"not captured"}; source records retained separately from graphical topology.</p>
      <ul className="max-h-40 overflow-auto">{Object.values(network.structuralSource.operatingEvidence).filter(q=>q.componentKind!=="PIPE"&&q.componentKind!=="SUPPORT").map(q=><li key={q.componentId}>{q.componentKind} · {q.componentId} · {q.geometryStatus??"geometry review"} {q.bendRadiusMm!==undefined?`R=${q.bendRadiusMm}mm`:""}</li>)}</ul>
    </details>}
    {network.structuralSource&&<SourceProcessLedger source={network.structuralSource}/>}
    {!!(identityOptions.proposals.length||identityOptions.sectionProposals.length||identityOptions.held.length)&&<details><summary>TopoFix · CII source station identity ({identityOptions.proposals.length} nodes / {identityOptions.sectionProposals.length} sections / {identityOptions.held.length} held)</summary>
      <p>Exact original CII station IDs and reciprocal ports only. Restore exact raw coordinates from display rounding without moving original drawing. Distinct coordinates, reused station numbers or unproven joins remain HOLD.</p>
      <button type="button" onClick={()=>{setIdentitySelected([...identityOptions.proposals,...identityOptions.sectionProposals].map(p=>p.id));setIdentityPreview(null);}}>Select eligible CII identities</button>
      <div className="max-h-48 overflow-auto">{identityOptions.proposals.map(p=><label className="block" key={p.id}><input type="checkbox" checked={identitySelected.includes(p.id)} onChange={e=>{setIdentitySelected(v=>e.target.checked?[...v,p.id]:v.filter(x=>x!==p.id));setIdentityPreview(null);setAccepted(false);}}/> {p.nodeId} · CII {p.stationIds.join(",")||"reciprocal ports"} · correction {p.maxCorrectionMm.toFixed(5)} mm <button type="button" onClick={()=>onSelect("node",p.nodeId)}>Focus</button></label>)}</div>
      <div className="max-h-36 overflow-auto">{identityOptions.sectionProposals.map(p=><label className="block" key={p.id}><input type="checkbox" checked={identitySelected.includes(p.id)} onChange={e=>{setIdentitySelected(v=>e.target.checked?[...v,p.id]:v.filter(x=>x!==p.id));setIdentityPreview(null);setAccepted(false);}}/> {p.segmentId}: display {p.displayOdMm}×{p.displayWallMm} → exact {p.outerDiameterMm}×{p.wallThicknessMm} mm</label>)}</div>
      <button type="button" disabled={!identitySelected.length} onClick={()=>setIdentityPreview([...identitySelected])}>Preview selected CII identities</button>
      {identityPreviewed&&<div role="status">CII preview: {identityPreviewed.applied.length} exact source nodes, {identityPreviewed.appliedSections.length} annuli, max correction {Math.max(0,...identityPreviewed.applied.map(p=>p.maxCorrectionMm)).toFixed(5)} mm. <button type="button" disabled={identityPreviewed.rejectedIds.length>0} onClick={()=>{setIdentityApplied(identityPreview!);setIdentityPreview(null);setAccepted(false);}}>Apply CII identity projection</button></div>}
      {identityApplied.length>0&&<div>Applied {identityWorking.applied.length} exact CII identity projections and {identityWorking.appliedSections.length} annuli. <button type="button" onClick={()=>{setIdentityApplied([]);setAccepted(false);}}>Undo CII identity projection</button></div>}
      <div className="max-h-36 overflow-auto">{identityOptions.held.map(h=><div key={h.nodeId+":"+h.reason} className="text-amber-200"><button type="button" onClick={()=>onSelect("node",h.nodeId)}>{h.nodeId}</button>: {h.reason}</div>)}</div>
    </details>}
    {arcReview&&<details><summary>Source elbow geometry · {arcReview.arcs.length} reconciled / {arcReview.issues.length} held</summary>
      <p>Geometry-only: tangent anchors and adjacent named source pipes checked; no curved stiffness inferred.</p>
      <PipeStressArcPreview arcs={arcReview.arcs} onFocus={a=>{const s=network.segments.find(s=>s.sourceBinding?.componentId===a.previousComponentId);if(s)onSelect("segment",s.id);}}/>
      <ul className="max-h-36 overflow-auto">{arcReview.arcs.map(a=><li key={a.componentId}>R {(a.radiusM*1000).toFixed(3)} mm · arc {(a.arcLengthM*1000).toFixed(3)} mm · trims {(a.previousTrimM*1000).toFixed(3)} / {(a.nextTrimM*1000).toFixed(3)} mm · {a.componentId}</li>)}
      {arcReview.issues.map((a,i)=><li key={i} className="text-rose-300">{a.componentId}: {a.reason}</li>)}</ul>
    </details>}
    {arcOptions.proposals.length>0&&<details><summary>TopoFix · physical arc projection ({arcOptions.proposals.length} eligible)</summary>
      <p>Replace each selected visual corner in the structural copy with its exact source tangent arc; original model remains unchanged.</p>
      {arcOptions.proposals.map(p=><label key={p.id} className="block"><input type="checkbox" checked={arcSelected.includes(p.id)} onChange={e=>{setArcSelected(a=>e.target.checked?[...a,p.id]:a.filter(x=>x!==p.id));setArcPreview(null);setAccepted(false);}}/> {p.geometry.componentId}</label>)}
      <button type="button" onClick={()=>{setArcSelected(arcOptions.proposals.map(p=>p.id));setArcPreview(null);}}>Select eligible arcs</button> <button type="button" disabled={!arcSelected.length} onClick={()=>setArcPreview([...arcSelected])}>Preview selected arcs</button>
      {previewArc&&<div role="status">Arc preview: {previewArc.network.nodes.length} structural nodes; {previewArc.network.segments.length} members. <button type="button" disabled={!!previewArc.rejectedIds.length} onClick={()=>{setArcApplied(arcPreview!);setArcPreview(null);setAccepted(false);}}>Apply arc projection</button></div>}
      {arcApplied.length>0&&<div>Applied {arcApplied.length} exact arc projections. <button type="button" onClick={()=>{setArcApplied([]);setAccepted(false);}}>Undo arc projection</button></div>}
      {arcWorking.applied.map(p=><details key={p.id}><summary>Review physical factors · {p.geometry.componentId}</summary>{arcFactorKeys.map(k=>input(p.id+":"+k,k))}</details>)}
    </details>}
    {fittings.length>0&&<details><summary>Source physical fitting evidence ({fittings.length} · mechanics HOLD)</summary><div className="max-h-48 overflow-auto">{fittings.map(q=><div key={q.componentId} className="border-b border-slate-700 p-1">
      <strong>{q.componentKind} · {q.componentId}</strong><div>{q.lengthsMm?.map(x=>x.toFixed(3)).join(" / ")} mm {q.dryMassKg!==undefined?`· dry mass ${q.dryMassKg} kg`:""}</div><div>{q.startOdMm!==undefined?`Inlet ${q.startOdMm}×${q.startWallMm}`:""} {q.endOdMm!==undefined?`→ outlet ${q.endOdMm}×${q.endWallMm}`:""} {q.branchOdMm!==undefined?`branch ${q.branchOdMm}×${q.branchWallMm}`:""}</div>
      {q.geometryEvidence.map((x,i)=><div key={i} className="text-sky-300">{x}</div>)}{q.geometryIssues.map((x,i)=><div key={i} className="text-amber-200">{x}</div>)}</div>)}</div></details>}
    {teeOptions.proposals.length>0&&<details><summary>TopoFix · exact physical tee branches ({teeOptions.proposals.length} eligible)</summary>
      <p>Source EP1/EP2/CP/BP and reciprocal ports matched. Preview creates a coincident branch-side center and corrects each leg to its actual run/branch annulus. No original source geometry changes.</p>
      {teeOptions.proposals.map(p=><label key={p.id} className="block"><input type="checkbox" checked={teeSelected.includes(p.id)} onChange={e=>{setTeeSelected(v=>e.target.checked?[...v,p.id]:v.filter(x=>x!==p.id));setTeePreview(null);setAccepted(false);}}/> {p.componentId} · run {p.runOdMm}×{p.runWallMm} → branch {p.branchOdMm}×{p.branchWallMm} mm</label>)}
      <button type="button" onClick={()=>{setTeeSelected(teeOptions.proposals.map(p=>p.id));setTeePreview(null);}}>Select eligible tees</button> <button type="button" disabled={!teeSelected.length} onClick={()=>setTeePreview([...teeSelected])}>Preview selected tees</button>
      {teePreviewed&&<div role="status">Tee preview: {teePreviewed.network.nodes.length} structural nodes; {teePreviewed.network.segments.length} members. <button type="button" disabled={teePreviewed.rejectedIds.length>0} onClick={()=>{setTeeApplied(teePreview!);setTeePreview(null);setAccepted(false);}}>Apply tee projection</button></div>}
      {teeApplied.length>0&&<div>Applied {teeApplied.length} exact tee projections. <button type="button" onClick={()=>{setTeeApplied([]);setAccepted(false);}}>Undo tee projection</button></div>}
      {teeWorking.applied.map(p=><details key={p.id}><summary>Review joint law · {p.componentId}</summary>
        {p.sourcePressurePa!==undefined&&p.sourcePressurePa!==0&&<p className="text-amber-200">Original pressure {p.sourcePressurePa} Pa; {coldReference?"excluded by named reference only.":"pressure ownership HOLD."}</p>}
        <p>Local branch axis [{p.axis.join(", ")}]; normal [{p.planeNormal.join(", ")}]. Explicit symmetric six-DOF upper triangle, translational N/m and rotational Nm/rad; coupling N (or N/rad). Enter zero only for explicitly released/uncoupled directions.</p>
        <label>Joint stiffness evidence<input aria-label={"Joint evidence "+p.id} value={fields[p.id+":evidence"]??""} onChange={e=>{setFields(f=>({...f,[p.id+":evidence"]:e.target.value}));setAccepted(false);}} className="block w-full rounded border border-slate-600 bg-slate-950 p-1"/></label>
        {Array.from({length:6},(_,i)=><div key={i} className="grid grid-cols-3 gap-1">{Array.from({length:6-i},(_,j)=>input(p.id+":K"+i+":"+(i+j),"K "+(i+1)+","+(i+j+1)))}</div>)}
      </details>)}
    </details>}
    {outletOptions.proposals.length>0&&<details><summary>TopoFix · explicit OLET host stations ({outletOptions.proposals.length} eligible)</summary>
      <p>Geometry only: exact source host station and radial shell root; source-based correction of display-rounded port coordinates on the structural copy. No proximity join or guessed mass. Source drawing stays unchanged.</p>
      {outletOptions.proposals.map(p=><label key={p.id} className="block"><input type="checkbox" checked={outletSelected.includes(p.id)} onChange={e=>{setOutletSelected(v=>e.target.checked?[...v,p.id]:v.filter(x=>x!==p.id));setOutletPreview(null);setAccepted(false);}}/> {p.componentId} · station {p.stationMm.toFixed(3)} mm · offset {(p.shellRadiusM*1000).toFixed(3)} mm · neck {(p.neckLengthM*1000).toFixed(3)} mm</label>)}
      <button type="button" onClick={()=>{setOutletSelected(outletOptions.proposals.map(p=>p.id));setOutletPreview(null);}}>Select eligible OLETs</button> <button type="button" disabled={!outletSelected.length} onClick={()=>setOutletPreview([...outletSelected])}>Preview selected OLETs</button>
      {outletPreviewed&&<div role="status">OLET preview: {outletPreviewed.network.nodes.length} structural nodes; {outletPreviewed.network.segments.length} members. <button type="button" disabled={outletPreviewed.rejectedIds.length>0} onClick={()=>{setOutletApplied(outletPreview!);setOutletPreview(null);setAccepted(false);}}>Apply OLET projection</button></div>}
      {outletApplied.length>0&&<div>Applied {outletApplied.length} exact OLET projections. <button type="button" onClick={()=>{setOutletApplied([]);setAccepted(false);}}>Undo OLET projection</button></div>}
      {outletWorking.applied.map(p=><details key={p.id}><summary>Review shell/neck law · {p.componentId}</summary>
        {p.sourcePressurePa!==undefined&&p.sourcePressurePa!==0&&<p className="text-amber-200">Original source pressure {p.sourcePressurePa} Pa; {coldReference?"excluded by named reference only.":"outlet pressure ownership HOLD."}</p>}
        <label className="block"><input type="checkbox" checked={offsetReviewed.includes(p.id)} onChange={e=>{setOffsetReviewed(v=>e.target.checked?[...v,p.id]:v.filter(x=>x!==p.id));setAccepted(false);}}/> Reviewed massless kinematic shell-center offset (not a physical body)</label>
        <label className="block"><input type="checkbox" checked={neckReviewed.includes(p.id)} onChange={e=>{setNeckReviewed(v=>e.target.checked?[...v,p.id]:v.filter(x=>x!==p.id));setAccepted(false);}}/> Reviewed effective neck annulus {p.neckOdMm}×{p.neckWallMm.toFixed(3)} mm and uniform neck mass basis</label>
        <p>Local radial axis [{p.axis.join(", ")}], normal [{p.planeNormal.join(", ")}]. Explicit six-DOF upper triangle; no WRC/B31J stiffness inferred.</p>
        <label>Shell/neck stiffness and mass evidence<input aria-label={"Outlet evidence "+p.id} value={fields[p.id+":evidence"]??""} onChange={e=>{setFields(f=>({...f,[p.id+":evidence"]:e.target.value}));setAccepted(false);}} className="block w-full rounded border border-slate-600 bg-slate-950 p-1"/></label>
        {Array.from({length:6},(_,i)=><div key={i} className="grid grid-cols-3 gap-1">{Array.from({length:6-i},(_,j)=>input(p.id+":K"+i+":"+(i+j),"K "+(i+1)+","+(i+j+1)))}</div>)}
      </details>)}
    </details>}
    {twoPorts.length>0&&<details><summary>Review physical two-port fittings ({twoPorts.length})</summary>
      <p>Exact ports only. Original pressure, topology and section conflicts remain HOLD; no automatic repairs. Geometry selection does not infer mass, COG or stiffness.</p>
      {ciiRigidOptions.length>0&&<div className="border border-slate-600 rounded p-2">
        <p>Original CII rigid source: {ciiRigidOptions.length} eligible bodies. Source N converted using 9.80665 N/kg. Missing fluid volume and insulation OD are not physical zeros; explicit reviewed cold benchmark known-weight basis only, not full operating mass.</p>
        <button type="button" onClick={()=>{setSelectedTwoPorts(v=>[...new Set([...v,...ciiRigidOptions.map(p=>p.segmentId)])]);setAccepted(false);}}>Select eligible CII rigid bodies</button>
        {coldReference&&refAuthority==="OWNER_BENCHMARK_REFERENCE"&&<button type="button" disabled={!ciiRigidOptions.some(p=>selectedTwoPorts.includes(p.segmentId))} onClick={()=>{
          const picked=ciiRigidOptions.filter(p=>selectedTwoPorts.includes(p.segmentId));setFields(old=>{const next={...old};for(const p of picked){const v=p.ciiRigid!,k=p.segmentId;next[k+":bodyMass"]=String(v.massKg);const cog=p.sourceCogM??v.midpointM;for(const [i,a] of ["x","y","z"].entries())next[k+":cog:"+a]=String(cog[i]);next[k+":bodyEvidence"]="Owner cold reference; original "+v.sourceComponentId+" CII-RIGID-WEIGHT-N="+v.weightN+"; "+(p.sourceCogM?"explicit original COG":"reviewed centerline midpoint (source reference convention)")+"; known source weight only, unreported additional fluid/insulation excluded; reviewed zero thermal strain."; }return next;});setZeroStrainReviewed(v=>[...new Set([...v,...picked.map(p=>p.segmentId)])]);setAccepted(false);
        }}>Explicitly stage selected known CII weights and reviewed COG / zero strain (cold reference)</button>}
      </div>}
      {twoPorts.map(p=><details key={p.segmentId}><summary>{p.label} · {p.kind==="rigid"?"rigid body":"concentric reducer"} · {p.geometryEligible?"eligible for review":"HOLD"}</summary>
        {p.reasons.map((r,i)=><p key={i} className="text-amber-200">{r}</p>)}
        {p.ciiRigid&&<p>Original CII rigid type {p.ciiRigid.typeCode} ({p.ciiRigid.typeName}) · length {p.ciiRigid.lengthMm} mm · weight {p.ciiRigid.weightN} N</p>}
        {p.sourceDryMassKg!==undefined&&<p>Original dry mass: {p.sourceDryMassKg} kg (not an assumed total mass).</p>}
        {p.geometryEligible&&<><label className="block"><input type="checkbox" checked={selectedTwoPorts.includes(p.segmentId)} onChange={e=>{setSelectedTwoPorts(v=>e.target.checked?[...v,p.segmentId]:v.filter(x=>x!==p.segmentId));setAccepted(false);}}/> Review {p.label} for bounded zero-pressure static mechanics</label>
          {selectedTwoPorts.includes(p.segmentId)&&(p.kind==="rigid"?<>
            {input(p.segmentId+":bodyMass","Total operating mass (kg)",p.sourceDryMassKg===undefined?undefined:String(p.sourceDryMassKg))}
            {["x","y","z"].map((a,i)=>input(p.segmentId+":cog:"+a,"Global COG "+a+" (m)",p.sourceCogM?String(p.sourceCogM[i]):undefined))}
            <label>Mass/COG/rigid law evidence reference<input type="text" aria-label={"Body evidence "+p.segmentId} value={fields[p.segmentId+":bodyEvidence"]??""} onChange={e=>{setFields(f=>({...f,[p.segmentId+":bodyEvidence"]:e.target.value}));setAccepted(false);}} className="block w-full bg-slate-950 border border-slate-600 p-1"/></label>
            <label className="block"><input type="checkbox" checked={zeroStrainReviewed.includes(p.segmentId)} onChange={e=>{setZeroStrainReviewed(v=>e.target.checked?[...v,p.segmentId]:v.filter(x=>x!==p.segmentId));setAccepted(false);}}/> Explicitly reviewed zero rigid-body thermal strain assumption</label>
          </>:<><p>Exact source annuli {p.inletOdMm}×{p.inletWallMm} → {p.outletOdMm}×{p.outletWallMm} mm</p>{input(p.segmentId+":taperIi","Reviewed in-plane SIF")}{input(p.segmentId+":taperIo","Reviewed out-of-plane SIF")}</>)}
        </>}
      </details>)}
    </details>}
    <p>No inferred restraints or case defaults. Bounded straight beams, reviewed physical arcs and explicitly eligible two-port fittings and reviewed tee junctions only. Unsupported source fittings remain HOLD.</p>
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
    <PipeStressMaterialPackReview network={outletWorking.network} rigidIds={rigidIds} enabled={coldReference} staged={Object.keys(materialReceipts).length} onStage={rows=>{setMaterialReceipts(rows);setPerMemberMaterial(true);setAccepted(false);setFields(old=>{const next={...old};for(const id of Object.keys(materialReceipts))for(const [k] of materialKeys)delete next["mat:"+id+":"+k];for(const [id,r] of Object.entries(rows))for(const [k,v] of Object.entries(r.properties))next["mat:"+id+":"+k]=String(v);const first=Object.values(rows)[0];if(first)for(const [k,v] of Object.entries(first.properties))next["m:"+k]=String(v);return next;});}} onClear={()=>{setFields(old=>{const next={...old};for(const id of Object.keys(materialReceipts))for(const [k] of materialKeys)delete next["mat:"+id+":"+k];return next;});setMaterialReceipts({});setAccepted(false);}}/>
    <details><summary>Reviewed material / allowable basis</summary>{materialFields.map(([k, label]) => input("m:" + k, label))}
      <label>Liberal allowable <select value={liberal} onChange={e => { setAccepted(false); setLiberal(e.target.value); }}><option value="">Select explicitly</option><option value="no">No</option><option value="yes">Yes</option></select></label>
      <label className="block"><input type="checkbox" checked={perMemberMaterial} onChange={e=>{setPerMemberMaterial(e.target.checked);setAccepted(false);}}/> Review material / allowable per member (required for mixed source grades or temperatures)</label>
      {perMemberMaterial&&outletWorking.network.segments.filter(seg=>!rigidIds.has(seg.id)).map(seg=><details key={seg.id}><summary>{seg.label} · {network.structuralSource?.operatingEvidence[seg.sourceBinding?.componentId??""]?.materialId??network.structuralSource?.operatingEvidence[seg.sourceBinding?.componentId??""]?.materialNumber??"explicit review"}</summary>
        <button type="button" onClick={()=>{setAccepted(false);setFields(f=>({...f,...Object.fromEntries(materialKeys.map(([k])=>["mat:"+seg.id+":"+k,fields["m:"+k]??""]))}));}}>Copy reviewed uniform properties to this member</button>
        {materialKeys.map(([k,label])=>input("mat:"+seg.id+":"+k,label))}
      </details>)}
    </details>
    <details><summary>Reviewed operating conditions ({outletWorking.network.segments.length})</summary>{outletWorking.network.segments.map(seg => {
      const e=network.structuralSource?.operatingEvidence[seg.sourceBinding?.componentId??""];
      const sourceValues=e?{pressurePa:e.pressureBasis==="ABSOLUTE_DECLARED"?undefined:e.pressure1Pa,deltaTempC:e.temperature1C!==undefined&&e.installationTempC!==undefined?e.temperature1C-e.installationTempC:undefined,fluidDensityKgM3:e.fluidDensityKgM3,insulationMassKgM:e.insulationMassKgM,corrosionAllowanceMm:e.corrosionAllowanceMm}:undefined;
      return <details key={seg.id}><summary>{seg.label}</summary>
        {e&&<div className="text-sky-200">Source {e.materialId??e.materialNumber??"material unknown"} · OD {e.outerDiameterMm??"?"} mm · wall {e.wallThicknessMm??"?"} mm · installation {e.installationTempC??"?"} °C · OPE1 {e.temperature1C??"?"} °C · pressure basis {e.pressureBasis??"unknown"}{e.pressureBasis==="ABSOLUTE_DECLARED"&&" — enter reviewed differential pressure explicitly"}
          <button type="button" onClick={()=>{setAccepted(false);setFields(f=>({...f,...Object.fromEntries(Object.entries(sourceValues??{}).filter(([,v])=>v!==undefined).map(([k,v])=>[seg.id+":"+k,String(v)]))}));}}>Use explicit source values for review</button></div>}
        {operatingFields.filter(([k])=>!rigidIds.has(seg.id)||k==="pressurePa"||k==="deltaTempC").map(([k,label])=>input(seg.id+":"+k,label,sourceValues?.[k]!==undefined?String(sourceValues[k]):k==="pressurePa"?(e?.pressureBasis==="ABSOLUTE_DECLARED"?undefined:String(seg.operatingPressurePa)):k==="fluidDensityKgM3"?String(seg.fluidDensityKgM3):undefined))}
      </details>;
    })}</details>
    {ciiProposals.length>0&&<details><summary>CII restraint source review ({ciiProposals.length} exact source rows)</summary>
      <p>Review original CII restraint codes, exact source directions and stiffness N/cm→N/m. Staging fills only selected review inputs; no model mutation or calculation. Unspecified directional gaps remain blank unless explicitly reviewed as zero.</p>
      <button type="button" onClick={()=>setSelectedCiiSupports(ciiProposals.filter(p=>!p.reason&&p.kind!=="anchor").map(p=>p.id))}>Select eligible CII rows</button>
      <div className="max-h-56 overflow-auto">{ciiProposals.map(p=><label className="block" key={p.id}><input type="checkbox" disabled={!!p.reason||p.kind==="anchor"} checked={selectedCiiSupports.includes(p.id)} onChange={e=>setSelectedCiiSupports(v=>e.target.checked?[...v,p.id]:v.filter(x=>x!==p.id))}/> {p.id} · CII {p.sourceCode} · {p.kind} {p.direction?"["+p.direction.map(x=>x.toFixed(3)).join(", ")+"]":""} {p.stiffnessNm!==undefined?p.stiffnessNm+" N/m":""} · {p.gapUnspecified?"gap unspecified":p.gapMm===undefined?"no gap field":p.gapMm+" mm"} {p.reason&&<span className="text-amber-200">HOLD: {p.reason}</span>}</label>)}</div>
      <label className="block"><input type="checkbox" checked={reviewZeroCiiGap} onChange={e=>setReviewZeroCiiGap(e.target.checked)}/> Explicitly review selected unspecified CII gaps as 0 mm for this reference (not inferred from source)</label>
      <button type="button" disabled={!selectedCiiSupports.length} onClick={()=>{const updates:Record<string,string>={};for(const p of ciiProposals.filter(p=>selectedCiiSupports.includes(p.id)&&!p.reason)){
        if(p.stiffnessNm!==undefined)updates[p.id+":stiff"]=String(p.stiffnessNm);
        if(p.frictionMu!==undefined)updates[p.id+":mu"]=String(p.frictionMu);
        if(p.direction)p.direction.forEach((v,i)=>updates[p.id+":"+["x","y","z"][i]]=String(v));
        const gap=p.gapMm??(reviewZeroCiiGap?0:undefined);if(gap!==undefined){updates[p.id+":gap"]=String(gap);if(p.kind==="limit_stop"&&p.bilateral)updates[p.id+":negative"]=String(gap);}
      }setFields(f=>({...f,...updates}));setAccepted(false);}}>Stage selected CII review values</button>
    </details>}
    <details><summary>Review explicit restraint records ({records.length})</summary>{records.map(({ s, n }, i) => {const p=ciiById.get(s.id),kind=p?.kind;return <details key={i}><summary>{s.id} · {s.family} · {n.label}</summary>
      <p>Source: {s.axis ?? "direction not supplied"} · {s.gapMm === undefined ? "gap not supplied" : s.gapMm + " mm"}</p>
      {s.family.toUpperCase() !== "ANCHOR" && <>
        {/^FIXEDDOF$/i.test(s.family) ? <>{input(s.id+":dof","Exact source zero DOF (0=x, 1=y, 2=z, 3=rx, 4=ry, 5=rz)",String(s.sourceAttrs?.dof??""))}</> : /^NORMALCONSTRAINT$/i.test(s.family) ? <><p>Explicit source {s.sourceAttrs?.bilateral===true?"bilateral":"unilateral"} normal; blank stiffness only if source declares ideal.</p>{input(s.id+":gap","Gap (mm)")}{input(s.id+":stiff","Source finite stiffness (N/m; blank ideal)")}{input(s.id+":mu","Friction μ (positive only on ideal normal)")}{s.sourceAttrs?.bilinearYieldForceN!==undefined&&<>{input(s.id+":yield","Original yield (N)")}{input(s.id+":post","Original post-yield stiffness (N/m; elastic branch only)")}</>}{["x","y","z"].map(a=>input(s.id+":"+a,"Direction "+a))}</> : /SPRING/i.test(s.family) ? <>{input(s.id + ":cold", "Cold load (N)")}{input(s.id + ":rate", "Spring rate (N/m)")}</> :
          <>{input(s.id + ":gap", "Gap (mm)")}{input(s.id + ":stiff", "Stiffness (N/m)")}{(kind==="rest_y"||!kind&&/REST/i.test(s.family)) ? input(s.id + ":mu", "Friction μ") : <>{["x", "y", "z"].map(a => input(s.id + ":" + a, "Direction " + a))}{(kind==="limit_stop"||!kind&&/STOP/i.test(s.family)) && input(s.id + ":negative", "Opposite gap (mm, blank for one-way)")}</>}</>}
      </>}
    </details>;})}</details>
    <label className="block"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} /> I reviewed all entered properties against source and accept this bounded candidate calculation.</label>
    <button type="button" disabled={!result.spec || !accepted || !liberal} onClick={() => onTransfer(review)} className="w-full rounded bg-orange-700 p-1 disabled:opacity-40">Transfer reviewed model to solver</button>
  </section>;
}
