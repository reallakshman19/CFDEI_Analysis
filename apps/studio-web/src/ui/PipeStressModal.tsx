import {
  ASME_MATERIALS_DB,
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
import {PipeStressEditor,emptyPipeStress} from "./PipeStressEditor";
import {EngineeringTopology,exportEngineeringJson} from "./EngineeringDraftFields";
import { B313UtilizationChart, ColdVsHotModesSvg } from "./PipeStressCharts";

export interface PipeStressModalProps {
  open: boolean;
  pipeStressPort?: PipeStressPort;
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

export function PipeStressModal({ open, pipeStressPort, savedSpec, unitSystem = "METRIC_BAR", asmeMaterialId = "SA_106_B", couplingLinks, onPersistSpec, onDisplayInViewport, onClose }: PipeStressModalProps) {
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

  const [wasmRes, setWasmRes] = useState<NonlinearPipeStressResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [errText, setErrText] = useState<string | null>(null);

  const activeSpec = useMemo(() => {
    if(customSpec)return customSpec;
    const base = buildPipeStressPreset(preset, deltaTempC, pressureBar, frictionMu, guideGapMm, occForceKn);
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

  const liveRes = useMemo(() => {
    if (!pipeStressPort) return {result:null,error:null};
    try { return {result:pipeStressPort.solvePipeStressFastTs(activeSpec),error:null}; }
    catch(e) { return {result:null,error:String(e)}; }
  }, [pipeStressPort, activeSpec]);

  const shown = wasmRes ?? liveRes.result;
  const heldSourceCount=activeSpec.sourceBasis?.restraints?.filter(r=>r.status==="held").length??0;
  const provisionalSourceCount=activeSpec.sourceBasis?.restraints?.filter(r=>r.status==="provisional").length??0;
  const benchmarkScenario=activeSpec.sourceBasis?.benchmarkScenario;
  const qualificationStatus=heldSourceCount?"PARTIAL_SOURCE_MODEL":benchmarkScenario?"PRIOR_AUDIT_BENCHMARK":provisionalSourceCount?"PROVISIONAL_SOURCE_MODEL":activeSpec.sourceBasis?"REVIEWED_SCREENING_INPUTS":"SCREENING_ONLY";
  const nozzleEval = useMemo(() => {
    if (!shown||customSpec) return null;
    const anc = shown.supportReactions.find((s) => s.opeStatus === "ANCHORED") ?? shown.supportReactions[0];
    if (!anc) return null;
    return evaluateEquipmentNozzleLoad(nozzleStd, nozzleNps, anc.opeReactionN, anc.opeMomentNm ?? [0, 0, 0]);
  }, [shown, nozzleStd, nozzleNps,customSpec]);
  if (!open) return null;

  const handleImportCii = async (files: FileList | null) => {
    if (!files || files.length === 0 || !pipeStressPort) return;
    setErrText(null); setWasmRes(null);
    try {
      const f = files[0];
      const parsed = pipeStressPort.parseCaesarCii(await f.text(), f.name);
      setCustomSpec(parsed); onPersistSpec?.(parsed);
    } catch (err) { setErrText(err instanceof Error ? err.message : String(err)); }
  };

  const handleVerifyWasm = async () => {
    if (!pipeStressPort) return;
    setBusy(true); setErrText(null);
    try { setWasmRes(await pipeStressPort.solvePipeStressWasm(activeSpec)); }
    catch (err) { setErrText(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Vertical 1 V1.3 Nonlinear 3D Pipe Stress and ASME B31.3"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div>
            <span className="font-semibold text-white">Vertical 1 (V1.3): Nonlinear 3D Pipe Stress — ASME B31.3 / B31J</span>
            <span className="ml-2 rounded bg-amber-950 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
              +Y Lift-Off · Gap Guides · Coulomb Friction · CAESAR II .cii
            </span>
          </div>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700">Close</button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12 md:overflow-hidden">
          <div className="min-h-0 space-y-2.5 md:col-span-5 md:overflow-y-auto md:pr-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">Piping Model &amp; Nonlinear Supports</span>
              <button type="button" onClick={() => ciiRef.current?.click()} className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-sky-300 hover:bg-slate-700">
                Import .CII
              </button>
            </div>
            <input ref={ciiRef} type="file" accept=".cii,.txt" className="hidden" onChange={(e) => { void handleImportCii(e.target.files); e.target.value = ""; }} />

            <select aria-label="Pipe stress model preset" disabled={busy} value={customSpec ? "__custom__" : preset}
              onChange={(e) => { if(e.target.value==="__custom__"){setCustomSpec(emptyPipeStress());}else{setCustomSpec(null);setPreset(e.target.value as PipeStressPresetId);}setWasmRes(null);setErrText(null); }}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs">
              <option value="__custom__">{customSpec?customSpec.name??"Custom model":"Custom model from blank"}</option>
              <option value="riser_liftoff">3D L-Riser Thermal +Y Lift-Off &amp; Modal Shift</option>
              <option value="rack_coulomb_slide">Propped Pipe Rack Coulomb Friction Slide</option>
              <option value="expansion_loop_guide">3D Expansion Loop + Bilateral Gap Guides</option>
            </select>

            {customSpec?<PipeStressEditor spec={customSpec} locked={busy} change={v=>{setCustomSpec(v);setWasmRes(null);setErrText(null);}}/>:<fieldset disabled={busy} className="space-y-1">
            <div className="space-y-1">
              <select value={matGradeId} onChange={(e) => { setMatGradeId(e.target.value); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-emerald-300">
                {ASME_MATERIALS_DB.map((g) => <option key={g.id} value={g.id}>{g.specName} (ASME II-D)</option>)}
              </select>
              <div className="font-mono text-[10px] text-slate-400">
                E(T)={fmtModulus(evalAsme.youngsModulusPa, unitSystem, 1)} · S_h(T)={fmtStress(evalAsme.b313HotShPa, unitSystem, 1)} · α={(evalAsme.alphaMeanPerK * 1e6).toFixed(1)}µ
              </div>
            </div>
            {!customSpec && (
              <div className="grid grid-cols-2 gap-1.5">
                <label className="space-y-0.5"><span className="text-slate-400">Thermal ΔT (°C)</span>
                  <input type="number" step={10} value={deltaTempC} onChange={(e) => { setDeltaTempC(Number(e.target.value)); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                <label className="space-y-0.5"><span className="text-slate-400">Pressure (bar)</span>
                  <input type="number" step={5} value={pressureBar} onChange={(e) => { setPressureBar(Number(e.target.value)); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                <label className="space-y-0.5"><span className="text-slate-400">Rack Friction μ</span>
                  <input type="number" step={0.05} value={frictionMu} onChange={(e) => { setFrictionMu(Number(e.target.value)); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                <label className="space-y-0.5"><span className="text-slate-400">Guide Gap ± (mm)</span>
                  <input type="number" step={1} value={guideGapMm} onChange={(e) => { setGuideGapMm(Number(e.target.value)); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                <label className="col-span-2 space-y-0.5"><span className="text-slate-400">Occasional Surge / Pulsation Load (kN)</span>
                  <input type="number" step={2} value={occForceKn} onChange={(e) => { setOccForceKn(Number(e.target.value)); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              </div>
            )}</fieldset>}
            <p className="rounded border border-amber-700 p-2 text-amber-200">Beam/support screening only. ASME B31.3/B31J clause and material/allowable source qualification not established. Manual OCC data only; no envelope load transfer.</p>
            {liveRes.error&&<div role="alert" className="text-amber-200">{liveRes.error}</div>}
            {liveRes.result&&<button type="button" className="w-full rounded bg-slate-700 p-1.5" onClick={()=>exportEngineeringJson({schema:"pipe-stress-screen-v1",authority:"screening only",solver:"TypeScript",qualificationStatus,spec:activeSpec,result:liveRes.result},"pipe-stress-ts-receipt.json")}>Export live TS pipe stress receipt</button>}
            {wasmRes&&<button type="button" className="w-full rounded bg-teal-700 p-1.5" onClick={()=>{exportEngineeringJson({schema:"pipe-stress-screen-v1",authority:"screening only",solver:"Rust WASM",qualificationStatus,spec:activeSpec,result:wasmRes},"pipe-stress-native-receipt.json");onPersistSpec?.(activeSpec);}}>Export native pipe stress receipt</button>}

            {shown && (
              <div className="max-h-40 overflow-y-auto rounded border border-slate-800 bg-slate-950/75 p-2 font-mono text-[10px]">
                <div className="mb-1 font-semibold text-sky-300">Nonlinear Support States (SUS → OPE)</div>
                <table className="w-full text-left">
                  <thead className="text-slate-500"><tr><th>Node</th><th>Type</th><th>OPE State</th><th>Ry (kN)</th><th>Fric</th></tr></thead>
                  <tbody className="text-slate-300">
                    {shown.supportReactions.map((s) => (
                      <tr key={s.supportIndex}>
                        <td>N{s.nodeIndex}</td>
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

            {shown && onDisplayInViewport && (
              <div className="space-y-1">
                <button type="button" onClick={() => onDisplayInViewport(activeSpec, shown, deformScale, true)}
                  className="w-full rounded bg-sky-600 py-1.5 font-semibold text-white hover:bg-sky-500">
                  Render Deformed 3D Pipe in Viewport ({deformScale}×)
                </button>
                <input type="range" min={1} max={100} value={deformScale} onChange={(e) => {
                  const sc = Number(e.target.value); setDeformScale(sc);
                  onDisplayInViewport(activeSpec, shown, sc, false);
                }} className="w-full accent-sky-500" />
              </div>
            )}
            <button type="button" disabled={busy} onClick={() => void handleVerifyWasm()}
              className="w-full rounded bg-amber-600 py-2 font-semibold text-white hover:bg-amber-500 disabled:opacity-40">
              {busy ? "Solving Nonlinear B31.3 in Rust WASM..." : "Verify Full Nonlinear System in Rust WASM"}
            </button>
            {errText && <div className="rounded border border-rose-800 bg-rose-950/60 p-2 font-mono text-[10px] text-rose-200">{errText}</div>}
          </div>

          <div className="min-h-0 space-y-2.5 md:col-span-7 md:overflow-y-auto md:pr-2">
            <EngineeringTopology nodes={activeSpec.nodesM.map((position,i)=>({id:`N${i+1}`,position,kind:activeSpec.supports.filter(s=>s.nodeIndex===i).map(s=>s.kind).join("+")||undefined}))} reaches={[...activeSpec.elements,...(activeSpec.rigidLinks??[]).map(r=>({id:r.id,startNode:r.masterNode,endNode:r.slaveNode,rigid:true}))]}/>
            {shown && (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    Nonlinear beam stress screen ({shown.dofCount} DOFs · Lifted Shoes: {shown.liftedSupportCountOpe} {wasmRes ? "· Rust WASM" : "· Live"})
                  </span>
                  <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${(heldSourceCount||benchmarkScenario||provisionalSourceCount)?"bg-amber-950 text-amber-300":shown.passesB313 ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
                    {heldSourceCount?`PARTIAL MODEL · ${heldSourceCount} SOURCE RESTRAINTS HELD`:benchmarkScenario?"PRIOR AUDIT BENCHMARK · PROVISIONAL":provisionalSourceCount?"PROVISIONAL SOURCE MODEL":shown.passesB313 ? "WITHIN APPROX. SCREEN" : "EXCEEDS SCREEN / NOT CONVERGED"}
                  </span>
                </div>

                {couplingLinks && couplingLinks.filter((l) => l.targetWorkspace === "pipe_stress").slice(0, 2).map((lnk) => (
                  <div key={lnk.id} className="rounded border border-amber-700/60 bg-amber-950/35 px-2.5 py-1.5 font-mono text-[10px] text-amber-200">
                    <strong>Coupled ← {lnk.sourceLabel}:</strong> {lnk.summary}
                  </div>
                ))}
                <div className="grid grid-cols-4 gap-1.5 rounded border border-slate-800 bg-slate-950/80 p-2 font-mono text-[10px]">
                  <div>Max SUS: <span className={shown.maxSusRatio > 1 ? "text-rose-300" : "text-sky-300"}>{(shown.maxSusRatio * 100).toFixed(1)}%</span></div>
                  <div>Max EXP: <span className={shown.maxExpRatio > 1 ? "text-rose-300" : "text-amber-300"}>{(shown.maxExpRatio * 100).toFixed(1)}%</span></div>
                  <div>Max OCC: <span className={shown.maxOccRatio > 1 ? "text-rose-300" : "text-emerald-300"}>{(shown.maxOccRatio * 100).toFixed(1)}%</span></div>
                  <div>Max Disp: <span className="text-slate-200">{shown.maxOpeDispMm.toFixed(1)} mm</span></div>
                </div>

                {shown.massSummary&&<div className="font-mono rounded border border-slate-700 p-2 text-[10px]">Model weight {shown.massSummary.weightN.toFixed(2)} N · dry {shown.massSummary.dryMassKg.toFixed(3)} kg · fluid {shown.massSummary.fluidMassKg.toFixed(3)} kg · insulation {shown.massSummary.insulationMassKg.toFixed(3)} kg</div>}
                <B313UtilizationChart elements={shown.elementStresses} />
                <ColdVsHotModesSvg coldHz={shown.coldModesHz} hotHz={shown.hotOperatingModesHz} />
                {nozzleEval && (
                  <div className={`rounded border p-2 font-mono text-[10px] ${nozzleEval.passes ? "border-emerald-800 bg-emerald-950/30 text-emerald-200" : "border-rose-800 bg-rose-950/40 text-rose-200"}`}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <strong>Illustrative nozzle comparison (unverified anchor): {nozzleEval.passes ? "PASS" : "FAIL"} ({(nozzleEval.utilizationRatio * 100).toFixed(0)}%)</strong>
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
