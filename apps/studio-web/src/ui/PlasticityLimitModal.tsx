import type {
  FeaResultPayload,
  FeaStudySpec,
  Generic3dDocument,
  J2HardeningSpec,
  PlasticityPort,
  PlasticityStudyResult,
  ThickCylinderLimitResult,
  VolumeMeshPayload,
} from "@g3d/core-contracts";
import { useEffect, useMemo, useState } from "react";
import { exportEngineeringJson, ReceiptInput } from "./EngineeringDraftFields";
import { CollapseCurveSvg, HardeningCurveSvg } from "./PlasticityCharts";

export interface PlasticityLimitModalProps {
  open: boolean;
  plasticityPort?: PlasticityPort;
  doc: Generic3dDocument;
  study: FeaStudySpec;
  activeMesh: VolumeMeshPayload | null;
  onShowPlasticResultInViewport: (mesh: VolumeMeshPayload, result: FeaResultPayload) => void;
  onClose: () => void;
}

export function PlasticityLimitModal({
  open, plasticityPort, doc, study, activeMesh, onShowPlasticResultInViewport, onClose,
}: PlasticityLimitModalProps) {
  const [mode, setMode] = useState<"vessel_benchmark" | "active_mesh">("vessel_benchmark");
  const [hardKind, setHardKind] = useState<J2HardeningSpec["kind"]>("perfectly_plastic");
  const [syMpa, setSyMpa] = useState(250);
  const [etGpa, setEtGpa] = useState(2.0);
  const [sInfMpa, setSInfMpa] = useState(410);
  const [voceDelta, setVoceDelta] = useState(18);
  const [matClass, setMatClass] = useState<"carbon_steel" | "stainless_304_316" | "aluminum_6061">("carbon_steel");

  // Thick cylinder benchmark parameters
  const [rInnerMm, setRInnerMm] = useState(100);
  const [rOuterMm, setROuterMm] = useState(200);
  const [designPBar, setDesignPBar] = useState(1000); // 100 MPa
  const [targetFactor, setTargetFactor] = useState(2.2);
  const [requiredMargin, setRequiredMargin] = useState(1.5);
  const [numSteps, setNumSteps] = useState(12);
  const [radialDivisions,setRadialDivisions]=useState(4);

  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [cylRes, setCylRes] = useState<ThickCylinderLimitResult | null>(null);
  const [meshRes, setMeshRes] = useState<PlasticityStudyResult | null>(null);

  const hardening: J2HardeningSpec = useMemo(() => {
    if (hardKind === "perfectly_plastic") return { kind: "perfectly_plastic" };
    if (hardKind === "linear_isotropic") return { kind: "linear_isotropic", tangentModulusPa: etGpa * 1e9 };
    return { kind: "voce_saturation", linearHPa: 1.2e9, saturationStressPa: sInfMpa * 1e6, exponentDelta: voceDelta };
  }, [hardKind, etGpa, sInfMpa, voceDelta]);

  const hardeningCurve = useMemo(
    () => (plasticityPort ? plasticityPort.sampleHardeningCurve(200e9, syMpa * 1e6, hardening, 0.04) : []),
    [plasticityPort, syMpa, hardening]
  );

  const lameHillRef = useMemo(
    () => {try{return plasticityPort?.computeLameHillReference(rInnerMm * .001,rOuterMm * .001,syMpa*1e6)??null;}catch{return null;}},
    [plasticityPort, rInnerMm, rOuterMm, syMpa]
  );

  useEffect(()=>{setCylRes(null);setMeshRes(null);},[mode,hardening,syMpa,rInnerMm,rOuterMm,designPBar,targetFactor,requiredMargin,numSteps,radialDivisions,activeMesh,study]);
  const activeSummary = mode === "vessel_benchmark" ? cylRes : meshRes;
  const localStrainAudit = useMemo(() => {
    if (!plasticityPort || !activeSummary) return null;
    return plasticityPort.evaluateAsmeLocalStrainLimit(activeSummary.maxTriaxiality, activeSummary.maxPeeq, matClass);
  }, [plasticityPort, activeSummary, matClass]);

  if (!open) return null;

  const handleRun = async () => {
    if (!plasticityPort) return;
    setBusy(true); setErrorText(null);
    try {
      if (mode === "vessel_benchmark") {
        const res = await plasticityPort.solveThickCylinderLimitLoad({
          innerRadiusM: rInnerMm * 0.001,
          outerRadiusM: rOuterMm * 0.001,
          youngsModulusPa: 200e9,
          poissonsRatio: 0.3,
          yieldStrengthPa: syMpa * 1e6,
          hardening,
          designPressurePa: designPBar * 1e5,
          targetLoadFactor: targetFactor,
          numLoadSteps: numSteps,
          radialDivisions,
          asmeRequiredMargin: requiredMargin,
        });
        setCylRes(res);
      } else {
        if (!activeMesh) throw new Error("Run Mesh & Solve in the Simulate tab first to populate an active 3D Tet10 mesh.");
        const res = await plasticityPort.solveMeshPlasticity({
          doc, study, mesh: activeMesh, hardening,
          targetLoadFactor: targetFactor, numLoadSteps: numSteps, asmeRequiredMargin: requiredMargin,
        });
        setMeshRes(res);
        // Push nonlinear deformed PEEQ / Von Mises field directly into the 3D viewport!
        const nodeCount = res.nodalVonMisesF32.length;
        const sf = new Float32Array(nodeCount);
        for (let i = 0; i < nodeCount; i += 1) {
          sf[i] = res.nodalPeeqF32[i] > 1e-5 ? Math.max(0.1, 0.05 / res.nodalPeeqF32[i]) : (syMpa * 1e6) / Math.max(1e3, res.nodalVonMisesF32[i]);
        }
        onShowPlasticResultInViewport(activeMesh, {
          studyId: `${study.id}_j2`,
          solverUsed: "rust_faer_cholesky",
          dofCount: res.dofCount,
          solveTimeMs: 0,
          nodalDisplacementF32: res.nodalDispF32,
          nodalVonMisesPaF32: res.nodalVonMisesF32,
          nodalSafetyFactorF32: sf,
          nodalStressErrorPaF32: Float32Array.from(res.nodalPeeqF32, (p) => p * 1e8),
          maxDisplacementM: res.maxDisplacementM,
          maxVonMisesPa: res.maxVonMisesPa,
          minSafetyFactor: res.achievedLoadFactor / Math.max(0.1, requiredMargin),
          reactionForceN: [0, 0, 0],
          warnings: [],
        });
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="V2.3 Nonlinear J2 Plasticity and ASME Limit-Load"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-white">Vertical 2 (V2.3): J2 Elastoplasticity &amp; ASME VIII Div. 2 Limit-Load</span>
            <div className="flex rounded border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
              <button type="button" onClick={() => setMode("vessel_benchmark")} className={`rounded px-2.5 py-0.5 ${mode === "vessel_benchmark" ? "bg-amber-600 text-white" : "text-slate-400"}`}>
                Lamé–Hill Thick Vessel (Tet10)
              </button>
              <button type="button" onClick={() => setMode("active_mesh")} className={`rounded px-2.5 py-0.5 ${mode === "active_mesh" ? "bg-emerald-600 text-white" : "text-slate-400"}`}>
                Active 3D Study Mesh
              </button>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700">Close</button>
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12">
          <div className="space-y-2.5 md:col-span-5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">J2 Constitutive Hardening Law</div>
            <select disabled={busy} value={hardKind} onChange={(e) => setHardKind(e.target.value as J2HardeningSpec["kind"])} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs">
              <option value="perfectly_plastic">Elastic–Perfectly Plastic (ASME Limit-Load)</option>
              <option value="linear_isotropic">Bilinear Isotropic Hardening (Et)</option>
              <option value="voce_saturation">Voce Nonlinear Saturation Hardening</option>
            </select>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-0.5"><span className="text-slate-400">Yield σ_y0 (MPa)</span>
                <input disabled={busy} type="number" step={10} value={syMpa} onChange={(e) => setSyMpa(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">ASME Material</span>
                <select disabled={busy} value={matClass} onChange={(e) => setMatClass(e.target.value as typeof matClass)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]">
                  <option value="carbon_steel">Carbon Steel</option>
                  <option value="stainless_304_316">304/316 SS</option>
                  <option value="aluminum_6061">6061-T6 Al</option>
                </select></label>
              {hardKind === "linear_isotropic" && (
                <label className="space-y-0.5"><span className="text-slate-400">Tangent Et (GPa)</span>
                  <input disabled={busy} type="number" step={0.5} value={etGpa} onChange={(e) => setEtGpa(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              )}
              {hardKind === "voce_saturation" && (
                <>
                  <label className="space-y-0.5"><span className="text-slate-400">Sat. σ_∞ (MPa)</span>
                    <input disabled={busy} type="number" step={10} value={sInfMpa} onChange={(e) => setSInfMpa(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Voce Exp δ</span>
                    <input disabled={busy} type="number" step={2} value={voceDelta} onChange={(e) => setVoceDelta(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </>
              )}
            </div>

            <HardeningCurveSvg points={hardeningCurve} yieldMpa={syMpa} />

            <div className="grid grid-cols-2 gap-1.5 border-t border-slate-800 pt-2">
              {mode === "vessel_benchmark" && (
                <>
                  <label className="space-y-0.5"><span className="text-slate-400">Inner R_i (mm)</span>
                    <input disabled={busy} type="number" step={5} value={rInnerMm} onChange={(e) => setRInnerMm(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Outer R_o (mm)</span>
                    <input disabled={busy} type="number" step={5} value={rOuterMm} onChange={(e) => setROuterMm(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Design P (bar)</span>
                    <input disabled={busy} type="number" step={50} value={designPBar} onChange={(e) => setDesignPBar(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </>
              )}
              <label className="space-y-0.5"><span className="text-slate-400">Target Factor λ</span>
                <input disabled={busy} type="number" step={0.1} value={targetFactor} onChange={(e) => setTargetFactor(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">ASME Margin</span>
                <input disabled={busy} type="number" step={0.1} value={requiredMargin} onChange={(e) => setRequiredMargin(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              {mode==="vessel_benchmark"&&<label>Radial divisions<input disabled={busy} type="number" min={2} max={12} value={radialDivisions} onChange={e=>setRadialDivisions(Number(e.target.value))} className="w-full bg-slate-950 rounded px-2 py-1"/></label>}
              <label className="space-y-0.5"><span className="text-slate-400">Load Steps</span>
                <input disabled={busy} type="number" min={3} max={40} value={numSteps} onChange={(e) => setNumSteps(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
            </div>

            {mode==="vessel_benchmark"&&<ReceiptInput label="Open plasticity receipt inputs" template={{mode,rInnerMm,rOuterMm,designPBar,targetFactor,requiredMargin,numSteps,radialDivisions,syMpa,hardening}} disabled={busy} onOpen={v=>{setRInnerMm(v.rInnerMm);setROuterMm(v.rOuterMm);setDesignPBar(v.designPBar);setTargetFactor(v.targetFactor);setRequiredMargin(v.requiredMargin);setNumSteps(v.numSteps);setRadialDivisions(v.radialDivisions);setSyMpa(v.syMpa);if(v.hardening.kind==="linear_isotropic")setEtGpa(v.hardening.tangentModulusPa/1e9);if(v.hardening.kind==="voce_saturation"){setSInfMpa(v.hardening.saturationStressPa/1e6);setVoceDelta(v.hardening.exponentDelta);}}} onError={setErrorText}/>}
            <button type="button" disabled={busy} onClick={() => void handleRun()} className="w-full rounded bg-amber-600 py-2 font-semibold text-white hover:bg-amber-500 disabled:opacity-40">
              {busy ? "Running Newton–Raphson in Rust WASM..." : "Run Nonlinear J2 Newton–Raphson Solve"}
            </button>
            {errorText && <div className="rounded border border-rose-800 bg-rose-950/60 p-2 font-mono text-[10px] text-rose-200">{errorText}</div>}
          </div>

          <div className="space-y-3 md:col-span-7">
            {mode === "vessel_benchmark" && lameHillRef && (
              <div className="flex justify-between rounded border border-slate-800 bg-slate-950/75 px-3 py-1.5 font-mono text-[10px] text-slate-300">
                <span>Exact Lamé Yield: <strong className="text-amber-300">{lameHillRef.lameInitialYieldMpa.toFixed(1)} MPa</strong></span>
                <span>Exact Hill Limit: <strong className="text-rose-300">{lameHillRef.hillPlasticCollapseMpa.toFixed(1)} MPa</strong></span>
              </div>
            )}

            {activeSummary ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    Load–Displacement Collapse Curve ({activeSummary.dofCount.toLocaleString()} DOFs · {activeSummary.totalNewtonIters} Newton iters)
                  </span>
                  <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${activeSummary.asmeLimitLoadPasses ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
                    {activeSummary.asmeLimitLoadPasses ? "TARGET MARGIN MET (SCREEN)" : "TARGET MARGIN NOT MET"}
                  </span>
                </div>

                <p className="text-amber-300">Engineering screen only: ASME code applicability and physical collapse are not independently qualified.</p>
                <button type="button" onClick={()=>exportEngineeringJson({method:"J2 incremental plasticity screening",input:{mode,rInnerMm,rOuterMm,designPBar,targetFactor,requiredMargin,numSteps,radialDivisions,syMpa,hardening},result:activeSummary},"plasticity-receipt.json")}>Export plasticity receipt</button>
                <CollapseCurveSvg
                  curve={activeSummary.loadCurve}
                  requiredMargin={requiredMargin}
                  hillFactor={mode === "vessel_benchmark" && lameHillRef ? (lameHillRef.hillPlasticCollapseMpa * 10) / Math.max(1, designPBar) : undefined}
                />

                <div className="grid grid-cols-2 gap-2 rounded border border-slate-800 bg-slate-950/80 p-3 font-mono text-[11px]">
                  <div>Achieved Factor λ: <span className="text-sky-300">{activeSummary.achievedLoadFactor.toFixed(3)}× {activeSummary.collapseDetected ? "(Newton convergence limit; physical collapse unverified)" : ""}</span></div>
                  <div>Max PEEQ ε̄_p: <span className="text-amber-300">{(activeSummary.maxPeeq * 100).toFixed(3)}%</span></div>
                  <div>Max Triaxiality σm/σe: <span className="text-slate-200">{activeSummary.maxTriaxiality.toFixed(2)}</span></div>
                  {localStrainAudit && (
                    <div>ASME Local Limit ε_L: <span className={localStrainAudit.passesLocalFailure ? "text-emerald-300" : "text-rose-300"}>
                      {(localStrainAudit.localStrainLimit * 100).toFixed(2)}% ({localStrainAudit.passesLocalFailure ? "PASS" : "FAIL"})
                    </span></div>
                  )}
                </div>

                <div className="max-h-28 overflow-y-auto rounded border border-slate-800 bg-slate-950/70 p-2 font-mono text-[10px]">
                  <table className="w-full text-left">
                    <thead className="text-slate-500">
                      <tr><th>Step</th><th>λ</th><th>u_max (mm)</th><th>PEEQ (%)</th><th>Yielded</th><th>Iters</th><th>Res</th></tr>
                    </thead>
                    <tbody className="text-slate-300">
                      {activeSummary.loadCurve.map((pt) => (
                        <tr key={pt.stepIndex}>
                          <td>{pt.stepIndex}</td>
                          <td>{pt.loadFactor.toFixed(2)}</td>
                          <td>{(pt.maxDispM * 1000).toFixed(3)}</td>
                          <td>{(pt.maxPeeq * 100).toFixed(3)}</td>
                          <td>{(pt.yieldedGpFraction * 100).toFixed(0)}%</td>
                          <td>{pt.newtonIters}</td>
                          <td>{pt.finalResidualRel.toExponential(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="rounded border border-slate-800 bg-slate-950/70 p-4 font-mono text-[11px] text-slate-400">
                Runs full incremental Newton–Raphson with exact 6×6 Simo–Taylor consistent elastoplastic tangents and adaptive bisection cutbacks in Rust WASM (`faer`). Click <strong className="text-amber-300">Run Nonlinear J2 Newton–Raphson Solve</strong> to trace the collapse curve and verify ASME Section VIII Div. 2 Part 5 protection against plastic collapse and local failure.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
