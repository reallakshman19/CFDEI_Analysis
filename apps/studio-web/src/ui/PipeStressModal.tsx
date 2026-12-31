import {PipeStressReferenceReceipt} from "./PipeStressReferenceReceipt";
import {PipeStressExactContactHistory} from "./PipeStressExactContactHistory";
import {
  ASME_MATERIALS_DB, beamChordLength,
  inspectCaesarNeutralCii,type CaesarNeutralReview,
  evaluateAsmeMaterialAtTemp,
  evaluateEquipmentNozzleLoad,
  type EquipmentNozzleStandard,
  fmtModulus,
  fmtStress,
  type EngineeringUnitSystem,
  type NonlinearPipeStressResult,
  NonlinearPipeStressSpec,
  PhysicsCouplingLink,
  PipeStressPort,
} from "@g3d/core-contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import { PipeStressCaseTable } from "./PipeStressCaseTable";
import {ReviewedPointForcePsdPanel} from "./ReviewedPointForcePsdPanel";
import { StraightPipeHarmonicPanel } from "./StraightPipeHarmonicPanel";
import { CoherentSurgePanel } from "./CoherentSurgePanel";
import { B313UtilizationChart, ColdVsHotModesSvg } from "./PipeStressCharts";

export interface PipeStressModalProps {
  open: boolean;
  pipeStressPort?: PipeStressPort;
  modelLength?: number;
  revision?: number;
  savedSpec?: NonlinearPipeStressSpec;
  unitSystem?: EngineeringUnitSystem;
  asmeMaterialId?: string;
  couplingLinks?: readonly PhysicsCouplingLink[];
  onPersistSpec?: (spec: NonlinearPipeStressSpec) => void;
  onDisplayInViewport?: (spec: NonlinearPipeStressSpec | null, res: NonlinearPipeStressResult | null, deformScale?: number, fit?: boolean) => void;
  onClose: () => void;
}

type PipeStressPresetId = "riser_liftoff" | "rack_coulomb_slide" | "expansion_loop_guide";

function buildPipeStressPreset(
  id: PipeStressPresetId,
  deltaTempC: number,
  pressureBar: number,
  frictionMu: number,
  guideGapMm: number,
  occForceKn: number
): NonlinearPipeStressSpec {
  if (id === "rack_coulomb_slide") {
    return {
      name: "8\" Propped Rack Run (Coulomb Friction Drag)",
      nodesM: [[0, 0, 0], [4, 0, 0], [8, 0, 0]],
      elements: [
        { id: "RUN_1", startNode: 0, endNode: 1, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "straight", pressurePa: pressureBar * 1e5, deltaTempC, fluidDensityKgM3: 1000, insulationMassKgM: 4 },
        { id: "RUN_2", startNode: 1, endNode: 2, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "straight", pressurePa: pressureBar * 1e5, deltaTempC, fluidDensityKgM3: 1000, insulationMassKgM: 4 },
      ],
      supports: [
        { kind: "anchor", nodeIndex: 0 },
        { kind: "rest_y", nodeIndex: 1, gapM: 0, frictionMu },
        { kind: "rest_y", nodeIndex: 2, gapM: 0, frictionMu },
      ],
      occasionalForces: [{ nodeIndex: 2, forceN: [0, 0, occForceKn * 1000] }],
      youngsModulusPa: 200e9, poissonsRatio: 0.3, metalDensityKgM3: 7850, thermalAlphaPerK: 12e-6,
      allowableScPa: 138e6, allowableShPa: 138e6, cyclicFactorF: 1.0, useLiberalAllowable: true, numModes: 4,
    };
  }

  if (id === "expansion_loop_guide") {
    return {
      name: "3D Pipe Rack Expansion Loop + Gap Guides",
      nodesM: [[0, 0, 0], [5, 0, 0], [5, 0, 3], [9, 0, 3], [9, 0, 0], [14, 0, 0]],
      elements: [
        { id: "LEG_IN", startNode: 0, endNode: 1, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "welding_elbow", bendRadiusM: 0.305, pressurePa: pressureBar * 1e5, deltaTempC, fluidDensityKgM3: 850, insulationMassKgM: 5 },
        { id: "LOOP_1", startNode: 1, endNode: 2, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "welding_elbow", bendRadiusM: 0.305, pressurePa: pressureBar * 1e5, deltaTempC, fluidDensityKgM3: 850, insulationMassKgM: 5 },
        { id: "LOOP_TOP", startNode: 2, endNode: 3, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "welding_elbow", bendRadiusM: 0.305, pressurePa: pressureBar * 1e5, deltaTempC, fluidDensityKgM3: 850, insulationMassKgM: 5 },
        { id: "LOOP_2", startNode: 3, endNode: 4, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "welding_elbow", bendRadiusM: 0.305, pressurePa: pressureBar * 1e5, deltaTempC, fluidDensityKgM3: 850, insulationMassKgM: 5 },
        { id: "LEG_OUT", startNode: 4, endNode: 5, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "unreinforced_tee", pressurePa: pressureBar * 1e5, deltaTempC, fluidDensityKgM3: 850, insulationMassKgM: 5 },
      ],
      supports: [
        { kind: "anchor", nodeIndex: 0 },
        { kind: "rest_y", nodeIndex: 1, gapM: 0, frictionMu },
        { kind: "guide_gap", nodeIndex: 1, direction: [0, 0, 1], gapM: guideGapMm * 0.001 },
        { kind: "rest_y", nodeIndex: 4, gapM: 0, frictionMu },
        { kind: "guide_gap", nodeIndex: 4, direction: [0, 0, 1], gapM: guideGapMm * 0.001 },
        { kind: "anchor", nodeIndex: 5 },
      ],
      occasionalForces: [{ nodeIndex: 2, forceN: [0, 0, occForceKn * 1000] }],
      youngsModulusPa: 200e9, poissonsRatio: 0.3, metalDensityKgM3: 7850, thermalAlphaPerK: 12e-6,
      allowableScPa: 138e6, allowableShPa: 138e6, cyclicFactorF: 1.0, useLiberalAllowable: true, numModes: 4,
    };
  }

  // riser_liftoff
  return {
    name: "3D L-Riser Thermal Lift-Off & Modal Frequency Shift",
    nodesM: [[0, 0, 0], [4, 0, 0], [8, 0, 0], [8, -3, 0]],
    elements: [
      { id: "HORIZ_1", startNode: 0, endNode: 1, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "straight", pressurePa: pressureBar * 1e5, deltaTempC, fluidDensityKgM3: 800, insulationMassKgM: 4 },
      { id: "ELBOW_TOP", startNode: 1, endNode: 2, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "welding_elbow", bendRadiusM: 0.305, pressurePa: pressureBar * 1e5, deltaTempC, fluidDensityKgM3: 800, insulationMassKgM: 4 },
      { id: "RISER_LEG", startNode: 2, endNode: 3, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "straight", pressurePa: pressureBar * 1e5, deltaTempC, fluidDensityKgM3: 800, insulationMassKgM: 4 },
    ],
    supports: [
      { kind: "anchor", nodeIndex: 0 },
      { kind: "rest_y", nodeIndex: 1, gapM: 0, frictionMu },
      { kind: "guide_gap", nodeIndex: 1, direction: [0, 0, 1], gapM: guideGapMm * 0.001 },
      { kind: "anchor", nodeIndex: 3 },
    ],
    occasionalForces: [{ nodeIndex: 2, forceN: [0, 0, occForceKn * 1000] }],
    youngsModulusPa: 200e9, poissonsRatio: 0.3, metalDensityKgM3: 7850, thermalAlphaPerK: 12e-6,
    allowableScPa: 138e6, allowableShPa: 138e6, cyclicFactorF: 1.0, useLiberalAllowable: true, numModes: 4,
  };
}

export function PipeStressModal({ open, modelLength, revision, pipeStressPort, savedSpec, unitSystem = "METRIC_BAR", asmeMaterialId = "SA_106_B", couplingLinks, onPersistSpec, onDisplayInViewport, onClose }: PipeStressModalProps) {
  const ciiRef = useRef<HTMLInputElement | null>(null);
  const [preset, setPreset] = useState<PipeStressPresetId>("riser_liftoff");
  const [customSpec, setCustomSpec] = useState<NonlinearPipeStressSpec | null>(savedSpec ?? null);
  const [deformScale, setDeformScale] = useState(25);
  useEffect(() => { if (savedSpec) { setCustomSpec(savedSpec); setWasmRes(null); } }, [savedSpec]);
  const [deltaTempC, setDeltaTempC] = useState(180);
  const [pressureBar, setPressureBar] = useState(25);
  const [frictionMu, setFrictionMu] = useState(0.30);
  const [guideGapMm, setGuideGapMm] = useState(3.0);
  const [occForceKn, setOccForceKn] = useState(12);
  const [matGradeId, setMatGradeId] = useState(asmeMaterialId);
  const [nozzleStd, setNozzleStd] = useState<EquipmentNozzleStandard>("API_610");
  const [nozzleNps, setNozzleNps] = useState("8");
  useEffect(() => { setMatGradeId(asmeMaterialId); }, [asmeMaterialId]);
  const evalAsme = useMemo(() => evaluateAsmeMaterialAtTemp(matGradeId, 20 + deltaTempC), [matGradeId, deltaTempC]);

  const [wasmRes, setWasmRes] = useState<{ specKey: string; result: NonlinearPipeStressResult } | null>(null);
  const [runtime,setRuntime]=useState<number>();
  const [busy, setBusy] = useState(false);
  const [errText, setErrText] = useState<string | null>(null);
  const [neutralReview,setNeutralReview]=useState<CaesarNeutralReview|null>(null);

  const activeSpec = useMemo(() => {
    const base = customSpec ?? buildPipeStressPreset(preset, deltaTempC, pressureBar, frictionMu, guideGapMm, occForceKn);
    if (base.reviewedSource||base.mechanicalReferenceMaterialByElement) return base;
    return {
      ...base,
      youngsModulusPa: evalAsme.youngsModulusPa,
      poissonsRatio: evalAsme.grade.poissonsRatio,
      metalDensityKgM3: evalAsme.grade.densityKgM3,
      thermalAlphaPerK: evalAsme.alphaMeanPerK,
      allowableScPa: evalAsme.b313ColdScPa,
      allowableShPa: evalAsme.b313HotShPa,
    };
  }, [customSpec, preset, deltaTempC, pressureBar, frictionMu, guideGapMm, occForceKn, evalAsme]);

  const specKey = JSON.stringify(activeSpec);
  // Invalidate late callbacks even on A → B → A transitions and canceled imports.
  const request = useRef(0);
  useEffect(() => {
    setBusy(false);
    setErrText(null);
    setWasmRes(null);
    return () => { request.current++; pipeStressPort?.cancelPipeStressWasm?.(); };
  }, [pipeStressPort, specKey, neutralReview]);
  const live = useMemo(() => {
    if (!pipeStressPort||neutralReview) return { result: null, error: null };
    if(activeSpec.referenceCase?.precisionMethod==="DOUBLE_DOUBLE_SPARSE_REFERENCE")return {result:null,error:null};
    try { return { result: pipeStressPort.solvePipeStressFastTs(activeSpec), error: null }; }
    catch (e) { return { result: null, error: e instanceof Error ? e.message : String(e) }; }
  }, [pipeStressPort, activeSpec,neutralReview]);
  const validWasm = wasmRes?.specKey === specKey ? wasmRes.result : null;
  const currentResult = neutralReview?null:validWasm ?? live.result;
  const shown = currentResult?.susConverged && currentResult.opeConverged && currentResult.occConverged ? currentResult : null;
  const nozzleEval = useMemo(() => {
    if (!shown) return null;
    const anc = shown.supportReactions.find((s) => s.opeStatus === "ANCHORED") ?? shown.supportReactions[0];
    if (!anc) return null;
    return evaluateEquipmentNozzleLoad(nozzleStd, nozzleNps, anc.opeReactionN, anc.opeMomentNm ?? [0, 0, 0]);
  }, [shown, nozzleStd, nozzleNps]);
  if (!open) return null;

  const handleImportCii = async (files: FileList | null) => {
    if (!files || files.length === 0 || !pipeStressPort) return;
    setErrText(null); setWasmRes(null);
    try {
      const f = files[0];
      const source=await f.text();
      const review=inspectCaesarNeutralCii(source,f.name);
      setNeutralReview(review);
      if(review){pipeStressPort.cancelPipeStressWasm?.();return;}
      const parsed = pipeStressPort.parseCaesarCii(source, f.name);
      setCustomSpec(parsed); onPersistSpec?.(parsed);
    } catch (err) { setErrText(err instanceof Error ? err.message : String(err)); }
  };

  const handleVerifyWasm = async () => {
    if (!pipeStressPort||neutralReview) return;
    setBusy(true); setErrText(null);
    const ticket=++request.current;
    const started=performance.now();
    try {
      const result=await pipeStressPort.solvePipeStressWasm(activeSpec);
      if(ticket!==request.current)return;
      setRuntime(performance.now()-started);
      setWasmRes({specKey,result});
    }
    catch (err) { if(ticket===request.current)setErrText(err instanceof Error ? err.message : String(err)); }
    finally { if(ticket===request.current)setBusy(false); }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Vertical 1 V1.3 Nonlinear 3D Pipe Stress and ASME B31.3"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div>
            <span className="font-semibold text-white">Pipe stress · ASME B31.3 / B31J</span>
            <span className="ml-2 text-teal-200">{activeSpec.reviewedSource?"Reviewed source":"Separate study"} · {activeSpec.elements.length} members
            {activeSpec===savedSpec && modelLength!==undefined &&
              <span> · Rev {revision} · Model {modelLength.toFixed(3)} m / beam chords {beamChordLength(activeSpec).toFixed(3)} m</span>}
            {validWasm&&runtime!==undefined?" · "+runtime.toFixed(1)+" ms":""}</span>
            <span className="ml-2 rounded bg-amber-950 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
              +Y Lift-Off · Gap Guides · Coulomb Friction · CAESAR II .cii
            </span>
          </div>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700">Close</button>
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12">
          <div className="space-y-2.5 md:col-span-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">Piping Model &amp; Nonlinear Supports</span>
              <button type="button" onClick={() => ciiRef.current?.click()} className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-sky-300 hover:bg-slate-700">
                Import .CII
              </button>
            </div>
            <input ref={ciiRef} type="file" accept=".cii,.txt" className="hidden" onChange={(e) => { void handleImportCii(e.target.files); e.target.value = ""; }} />
            {neutralReview&&<section aria-label="Neutral CII source review" className="rounded border border-amber-700 p-2 space-y-1 text-amber-200">
              <strong>HOLD — {neutralReview.name} (raw source review only)</strong>
              <p>CONTROL count {neutralReview.declaredElements??"unknown"}; {neutralReview.completeElementBlocks} framed element blocks; {neutralReview.restraintSlots} restraint slots (not applied supports).</p>
              <ul>{neutralReview.issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul>
              <details><summary>Original section rows</summary><div className="max-h-52 overflow-auto">{neutralReview.sections.map((sec,i)=><details key={i}><summary>{sec.name} · {sec.rows.length} records</summary><pre className="whitespace-pre-wrap">{sec.rows.slice(0,200).map(r=>r.line+": "+r.raw).join("\n")}{sec.rows.length>200?"\nPreview limited to 200 rows; complete records preserved in memory.":""}</pre></details>)}</div></details>
              <button type="button" className="rounded bg-slate-800 px-2 py-1" onClick={()=>setNeutralReview(null)}>Return to previous model (not the imported CII)</button>
            </section>}


            <select value={customSpec ? "__custom__" : preset}
              onChange={(e) => { setCustomSpec(null); setPreset(e.target.value as PipeStressPresetId); setWasmRes(null); }}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs">
              {customSpec && <option value="__custom__">Imported: {customSpec.name}</option>}
              <option value="riser_liftoff">3D L-Riser Thermal +Y Lift-Off &amp; Modal Shift</option>
              <option value="rack_coulomb_slide">Propped Pipe Rack Coulomb Friction Slide</option>
              <option value="expansion_loop_guide">3D Expansion Loop + Bilateral Gap Guides</option>
            </select>

            {customSpec?.mechanicalReferenceMaterialByElement ? <div className="rounded border border-sky-700 p-2 text-sky-200">Reviewed source mechanical properties locked: {Object.keys(customSpec.mechanicalReferenceMaterialByElement).length} exact member property sets. α, Sc and Sh not supplied or evaluated. No material substitution.</div>:customSpec?.reviewedSource ? <div className="rounded border border-sky-700 p-2 text-sky-200">Reviewed source material locked: {activeSpec.materialByElement?Object.keys(activeSpec.materialByElement).length+" per-member property sets; uniform fallback is not used. ":""}E={fmtModulus(activeSpec.youngsModulusPa, unitSystem, 1)} · Sc={activeSpec.allowableScPa===undefined?"Not evaluated":fmtStress(activeSpec.allowableScPa, unitSystem, 1)} · Sh={activeSpec.allowableShPa===undefined?"Not evaluated":fmtStress(activeSpec.allowableShPa, unitSystem, 1)} · α={activeSpec.thermalAlphaPerK===undefined?"Not evaluated":(activeSpec.thermalAlphaPerK*1e6).toFixed(2)}µ. Return to source review to change.</div> : <div className="space-y-1">
              <select value={matGradeId} onChange={(e) => { setMatGradeId(e.target.value); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-emerald-300">
                {ASME_MATERIALS_DB.map((g) => <option key={g.id} value={g.id}>{g.specName} (ASME II-D)</option>)}
              </select>
              <div className="font-mono text-[10px] text-slate-400">
                E(T)={fmtModulus(evalAsme.youngsModulusPa, unitSystem, 1)} · S_h(T)={fmtStress(evalAsme.b313HotShPa, unitSystem, 1)} · α={(evalAsme.alphaMeanPerK * 1e6).toFixed(1)}µ
              </div>
            </div>}
            {!customSpec && (
              <div className="grid grid-cols-2 gap-1.5">
                <label className="space-y-0.5"><span className="text-slate-400">Thermal ΔT (°C)</span>
                  <input type="number" step={10} value={deltaTempC} onChange={(e) => { setDeltaTempC(Number(e.target.value)); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                <label className="space-y-0.5"><span className="text-slate-400">Pressure (bar)</span>
                  <input type="number" step={5} value={pressureBar} onChange={(e) => { setPressureBar(Math.max(0, Number(e.target.value))); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                <label className="space-y-0.5"><span className="text-slate-400">Rack Friction μ</span>
                  <input type="number" step={0.05} value={frictionMu} onChange={(e) => { setFrictionMu(Math.max(0, Number(e.target.value))); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                <label className="space-y-0.5"><span className="text-slate-400">Guide Gap ± (mm)</span>
                  <input type="number" step={1} value={guideGapMm} onChange={(e) => { setGuideGapMm(Math.max(0, Number(e.target.value))); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                <label className="col-span-2 space-y-0.5"><span className="text-slate-400">Occasional Surge / Pulsation Load (kN)</span>
                  <input type="number" step={2} value={occForceKn} onChange={(e) => { setOccForceKn(Number(e.target.value)); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              </div>
            )}

            {shown && (
              <div className="max-h-40 overflow-y-auto rounded border border-slate-800 bg-slate-950/75 p-2 font-mono text-[10px]">
                <div className="mb-1 font-semibold text-sky-300">Nonlinear Support States (SUS → OPE)</div>
                <table className="w-full text-left">
                  <thead className="text-slate-500"><tr><th>Node</th><th>Type</th><th>OPE State</th><th>Ry (kN)</th><th>Fric</th></tr></thead>
                  <tbody className="text-slate-300">
                    {shown.supportReactions.map((s) => (
                      <tr key={s.supportIndex}>
                        <td>{activeSpec.reviewedSource?.nodeIds[s.nodeIndex] ?? `N${s.nodeIndex}`}</td>
                        <td className="truncate">{s.kind.split(" ")[0]}</td>
                        <td className={s.opeStatus === "LIFT_OFF" ? "font-bold text-rose-400" : s.opeStatus === "SLIDING" ? "text-amber-300" : "text-emerald-300"}>{s.opeStatus}</td>
                        <td>{(s.opeReactionN[1] / 1000).toFixed(1)}</td>
                        <td>{(s.opeFrictionN / 1000).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {shown && activeSpec.elements.some(e=>e.physicalArc) && <p className="text-amber-200">Physical arcs: exact cold centerline and accepted hot endpoint translations only; interior deformed arc shape not evaluated.</p>}
            {shown && onDisplayInViewport && (
              <div className="space-y-1">
                <button type="button" onClick={() => onDisplayInViewport(activeSpec, shown, deformScale, true)}
                  className="w-full rounded bg-sky-600 py-1.5 font-semibold text-white hover:bg-sky-500">
                  Render Deformed 3D Pipe in Viewport ({deformScale}×){shown.referenceCase?" · neutral reference colors":""}
                </button>
                <input type="range" min={1} max={100} value={deformScale} onChange={(e) => {
                  const sc = Number(e.target.value); setDeformScale(sc);
                  onDisplayInViewport(activeSpec, shown, sc, false);
                }} className="w-full accent-sky-500" />
              </div>
            )}
            <button type="button" disabled={busy||!!neutralReview} onClick={() => void handleVerifyWasm()}
              className="w-full rounded bg-amber-600 py-2 font-semibold text-white hover:bg-amber-500 disabled:opacity-40">
              {busy ? "Solving Nonlinear B31.3 in Rust WASM..." : "Verify Full Nonlinear System in Rust WASM"}
            </button>
            {activeSpec.referenceCase?.precisionMethod==="DOUBLE_DOUBLE_SPARSE_REFERENCE"&&!validWasm&&<p role="status">High precision reference is ready. Explicitly run the Rust WASM worker; no lower-precision fallback.</p>}
            {live.error && !validWasm && <div role="alert" className="rounded border border-rose-800 bg-rose-950 p-2">{live.error}</div>}
            {currentResult && !shown && <div role="alert" className="rounded border border-rose-800 bg-rose-950 p-2">HOLD: one or more cases did not converge. Physical results withheld.</div>}
            {errText && <div className="rounded border border-rose-800 bg-rose-950/60 p-2 font-mono text-[10px] text-rose-200">{errText}</div>}
          </div>

          <div className="space-y-2.5 md:col-span-7">
            {shown && (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    {shown.referenceCase?"Named mechanical reference":"ASME B31.3 Code Check"} ({shown.dofCount} DOFs · Lifted Shoes: {shown.liftedSupportCountOpe} {validWasm ? "· Rust WASM" : "· Live"})
                  </span>
                  <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${shown.passesB313===null?"bg-amber-950 text-amber-200":shown.passesB313 ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
                    {shown.passesB313===null?"NOT EVALUATED · reference only":shown.passesB313 ? "Candidate ratios within limits" : "Candidate ratio exceeds limit"}
                  </span>
                </div>

                {activeSpec.supportStabilityProfile==="ACTIVE_RIGID_MODE_RANK"&&<div role="status" className="rounded border border-sky-700 p-2 text-sky-200">Explicit active-restraint stability profile: accepted rigid-mode check; equilibrated stiffness solution; no artificial anchor. Modal qualification held.</div>}
                {shown.referenceCase&&validWasm&&<PipeStressReferenceReceipt spec={activeSpec} result={shown}/>}
                {shown.referenceCase&&<div role="status" className="rounded border border-amber-700 p-2 text-amber-200">{shown.referenceCase.id} · {shown.referenceCase.formula} · {shown.referenceCase.authority} · {shown.referenceCase.evidenceRef}{shown.referenceCase.beamTheory?" · Euler–Bernoulli source reference; nominal extreme-fiber stress (not code)":""}{shown.referenceCase.precisionMethod?" · double-double sparse reference":""}. Original source values retained; pressure, thermal, seismic and occasional not evaluated.</div>}
                {!!activeSpec.junctions?.length&&<div role="status" className="rounded border border-amber-700 p-2 text-amber-200">HOLD: {activeSpec.junctions.length} explicit six-DOF junctions report local actions and relative motion. Junction stress/code evaluation, pressure and dynamic qualification not evaluated.</div>}
                {!!activeSpec.rigidBodies?.length&&<div role="status" className="rounded border border-amber-700 p-2 text-amber-200">HOLD: {activeSpec.rigidBodies.length} reviewed rigid bodies contribute exact kinematics and COG mass only. Rigid-body port stress, pressure, modal and inertia qualification not evaluated. Displayed ratios apply only to flexible members.</div>}
                {couplingLinks && couplingLinks.filter((l) => l.targetWorkspace === "pipe_stress").slice(0, 2).map((lnk) => (
                  <div key={lnk.id} className="rounded border border-amber-700/60 bg-amber-950/35 px-2.5 py-1.5 font-mono text-[10px] text-amber-200">
                    <strong>Coupled ← {lnk.sourceLabel}:</strong> {lnk.summary}
                  </div>
                ))}
                <div className="grid grid-cols-4 gap-1.5 rounded border border-slate-800 bg-slate-950/80 p-2 font-mono text-[10px]">
                  {!shown.referenceCase&&<><div>Max SUS: <span className={(shown.maxSusRatio??0) > 1 ? "text-rose-300" : "text-sky-300"}>{shown.maxSusRatio===null?"Not evaluated":(shown.maxSusRatio * 100).toFixed(1)}%</span></div>
                  <div>Max EXP: <span className={(shown.maxExpRatio??0) > 1 ? "text-rose-300" : "text-amber-300"}>{shown.maxExpRatio===null?"Not evaluated":(shown.maxExpRatio * 100).toFixed(1)}%</span></div>
                  <div>Max OCC: <span className={(shown.maxOccRatio??0) > 1 ? "text-rose-300" : "text-emerald-300"}>{shown.maxOccRatio===null?"Not evaluated":(shown.maxOccRatio * 100).toFixed(1)}%</span></div></>}
                  <div>Max Disp: <span className="text-slate-200">{shown.maxOpeDispMm.toFixed(1)} mm</span></div>
                </div>

                {shown.caseHistory && <details className="rounded border border-slate-700 p-2"><summary>Accepted load history · {shown.caseHistory.filter(x=>x.accepted).length} accepted / {shown.caseHistory.filter(x=>!x.accepted).length} rejected</summary>
                  <div className="max-h-40 overflow-auto"><table className="w-full text-left font-mono"><thead><tr><th>Case</th><th>Fraction</th><th>Status</th><th>Residual</th><th>Iterations</th></tr></thead><tbody>{shown.caseHistory.map((h,i)=><tr key={i}><td>{h.caseId}</td><td>{h.fraction.toFixed(4)}</td><td>{h.accepted?"Accepted":"Rejected"}</td><td>{h.residual==null?"—":h.residual.toExponential(2)}</td><td>{h.iterations}</td></tr>)}</tbody></table></div>
                </details>}
                {shown.caseHistory&&<PipeStressExactContactHistory spec={activeSpec} history={shown.caseHistory}/>}
                {shown.caseResults?.length ? <PipeStressCaseTable spec={activeSpec} cases={shown.caseResults} stresses={shown.elementStresses}/> : null}
                {!shown.referenceCase&&<B313UtilizationChart elements={shown.elementStresses} />}
                {shown.modalStatus?<div role="status" className="text-amber-200">{shown.modalStatus}</div>:<ColdVsHotModesSvg coldHz={shown.coldModesHz} hotHz={shown.hotOperatingModesHz} />}
                {activeSpec.reviewedSource&&<><StraightPipeHarmonicPanel spec={activeSpec} port={pipeStressPort}/><ReviewedPointForcePsdPanel spec={activeSpec} port={pipeStressPort}/><CoherentSurgePanel spec={activeSpec} port={pipeStressPort}/></>}
                {!shown.referenceCase&&nozzleEval && (
                  <div className={`rounded border p-2 font-mono text-[10px] ${nozzleEval.passes ? "border-emerald-800 bg-emerald-950/30 text-emerald-200" : "border-rose-800 bg-rose-950/40 text-rose-200"}`}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <strong>Illustrative nozzle check (first anchor): {nozzleEval.passes ? "Within candidate limit" : "Exceeds candidate limit"} ({(nozzleEval.utilizationRatio * 100).toFixed(0)}%)</strong>
                      <div className="flex gap-1">
                        <select value={nozzleStd} onChange={(e) => setNozzleStd(e.target.value as EquipmentNozzleStandard)} className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[10px] text-slate-200">
                          <option value="API_610">API 610 Pump</option>
                          <option value="API_617">API 617 Comp</option>
                          <option value="NEMA_SM23">NEMA SM23</option>
                        </select>
                        <select value={nozzleNps} onChange={(e) => setNozzleNps(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[10px] text-slate-200">
                          {["2","3","4","6","8","10","12","14","16"].map((s) => <option key={s} value={s}>{s}"</option>)}
                        </select>
                      </div>
                    </div>
                    <div>F_R={(nozzleEval.resultantForceN / 1000).toFixed(2)} kN · M_R={(nozzleEval.resultantMomentNm / 1000).toFixed(2)} kN·m · {nozzleEval.clauseNote}</div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
