import type {
  BoltedFlangeSubmodelResult,
  BoltedFlangeSubmodelSpec,
  ContactMpcPort,
  PipeShoeContactResult,
  PipeShoeContactSpec,
} from "@g3d/core-contracts";
import { useEffect, useMemo, useState } from "react";
import { exportEngineeringJson, ReceiptInput } from "./EngineeringDraftFields";
import { CoulombConeSvg, GasketPressureProfileSvg } from "./ContactMpcCharts";

export interface ContactMpcModalProps {
  open: boolean;
  contactPort?: ContactMpcPort;
  savedFlangeSpec?: BoltedFlangeSubmodelSpec;
  onClose: () => void;
}

export function ContactMpcModal({ open, contactPort, savedFlangeSpec, onClose }: ContactMpcModalProps) {
  const [tab, setTab] = useState<"flange" | "shoe">("flange");

  // Tab 1: Bolted Flange 2-Step Pretension + Unilateral Gasket Contact
  const [flangeSpec, setFlangeSpec] = useState<BoltedFlangeSubmodelSpec>({
    innerRadiusM: 0.10,
    outerRadiusM: 0.18,
    gasketOuterRadiusM: 0.135,
    boltCircleRadiusM: 0.155,
    flangeThicknessM: 0.035,
    numBolts: 12,
    boltPreloadN: 90_000,
    boltStiffnessNm: 2.5e8,
    gasketStiffnessNm3: 2.0e10,
    internalPressurePa: 6.0e6, // 60 bar
    externalAxialTensionN: 0,
    minGasketSeatingMpa: 12.0,
  });

  // Tab 2: Pipe-Shoe Unilateral Lift-Off & Coulomb Friction
  const [shoeSpec, setShoeSpec] = useState<PipeShoeContactSpec>({
    shoeLengthM: 0.30,
    shoeWidthM: 0.20,
    shoeHeightM: 0.08,
    frictionMu: 0.30,
    verticalLoadN: -100_000, // 100 kN downward pipe weight
    lateralLoadN: 45_000,    // 45 kN lateral thermal expansion (> 30 kN breakaway -> SLIDING)
    pipeLateralStiffnessNm: 1.0e6,
  });

  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [flangeRes, setFlangeRes] = useState<BoltedFlangeSubmodelResult | null>(null);
  useEffect(() => { if (savedFlangeSpec) { setFlangeSpec(savedFlangeSpec); setFlangeRes(null); setTab("flange"); } }, [savedFlangeSpec]);
  const [shoeRes, setShoeRes] = useState<PipeShoeContactResult | null>(null);
  useEffect(()=>setFlangeRes(null),[flangeSpec]);
  useEffect(()=>setShoeRes(null),[shoeSpec]);

  const pcc1Est = useMemo(
    () => (contactPort ? contactPort.evaluateAsmePcc1Estimate(flangeSpec, 20.0) : null),
    [contactPort, flangeSpec]
  );
  const shoeEst = useMemo(
    () => (contactPort ? contactPort.evaluateShoeBreakawayEstimate(shoeSpec) : null),
    [contactPort, shoeSpec]
  );

  if (!open) return null;

  const handleSolveFlange = async () => {
    if (!contactPort) return;
    setBusy(true); setErrorText(null); setFlangeRes(null);
    try {
      setFlangeRes(await contactPort.solveBoltedFlangeSubmodel(flangeSpec));
    } catch (err) { setErrorText(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  const handleSolveShoe = async () => {
    if (!contactPort) return;
    setBusy(true); setErrorText(null); setShoeRes(null);
    try {
      setShoeRes(await contactPort.solvePipeShoeSubmodel(shoeSpec));
    } catch (err) { setErrorText(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="V2.4 Augmented-Lagrangian Contact, Bolt Pretension and MPCs"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-white">Vertical 2 (V2.4): AL Contact, Bolt Pretension &amp; Shell-Solid MPCs</span>
            <div className="flex rounded border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
              <button type="button" onClick={() => setTab("flange")} className={`rounded px-2.5 py-0.5 ${tab === "flange" ? "bg-emerald-600 text-white" : "text-slate-400"}`}>
                Bolted Flange Seating &amp; Prying
              </button>
              <button type="button" onClick={() => setTab("shoe")} className={`rounded px-2.5 py-0.5 ${tab === "shoe" ? "bg-sky-600 text-white" : "text-slate-400"}`}>
                Pipe-Shoe Lift-Off &amp; Coulomb Friction
              </button>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700">Close</button>
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12">
          {tab === "flange" ? (
            <>
              <div className="space-y-2 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">2-Step ASME PCC-1 Bolted Flange (Tet10)</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {([["Bolt stiffness (N/m)","boltStiffnessNm"],["Gasket stiffness (N/m³)","gasketStiffnessNm3"]] as const).map(([label,key])=><label key={key}>{label}<input disabled={busy} type="number" step="any" value={flangeSpec[key]} onChange={e=>setFlangeSpec({...flangeSpec,[key]:Number(e.target.value)})} className="w-full bg-slate-950 rounded px-2 py-1"/></label>)}
                  <label className="space-y-0.5"><span className="text-slate-400">Bore R_i (mm)</span>
                    <input disabled={busy} type="number" step={5} value={flangeSpec.innerRadiusM * 1000} onChange={(e) => setFlangeSpec({ ...flangeSpec, innerRadiusM: Number(e.target.value) * 0.001 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Flange R_o (mm)</span>
                    <input disabled={busy} type="number" step={5} value={flangeSpec.outerRadiusM * 1000} onChange={(e) => setFlangeSpec({ ...flangeSpec, outerRadiusM: Number(e.target.value) * 0.001 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Gasket R_g (mm)</span>
                    <input disabled={busy} type="number" step={5} value={flangeSpec.gasketOuterRadiusM * 1000} onChange={(e) => setFlangeSpec({ ...flangeSpec, gasketOuterRadiusM: Number(e.target.value) * 0.001 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Bolt Circle R_b (mm)</span>
                    <input disabled={busy} type="number" step={5} value={flangeSpec.boltCircleRadiusM * 1000} onChange={(e) => setFlangeSpec({ ...flangeSpec, boltCircleRadiusM: Number(e.target.value) * 0.001 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Flange t (mm)</span>
                    <input disabled={busy} type="number" step={2} value={flangeSpec.flangeThicknessM * 1000} onChange={(e) => setFlangeSpec({ ...flangeSpec, flangeThicknessM: Number(e.target.value) * 0.001 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Bolt Count</span>
                    <input disabled={busy} type="number" min={4} max={36} value={flangeSpec.numBolts} onChange={(e) => setFlangeSpec({ ...flangeSpec, numBolts: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Preload / Bolt (kN)</span>
                    <input disabled={busy} type="number" step={5} value={flangeSpec.boltPreloadN / 1000} onChange={(e) => setFlangeSpec({ ...flangeSpec, boltPreloadN: Number(e.target.value) * 1000 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Pressure (bar)</span>
                    <input disabled={busy} type="number" step={5} value={flangeSpec.internalPressurePa / 1e5} onChange={(e) => setFlangeSpec({ ...flangeSpec, internalPressurePa: Number(e.target.value) * 1e5 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Ext. Tension (kN)</span>
                    <input disabled={busy} type="number" step={20} value={flangeSpec.externalAxialTensionN / 1000} onChange={(e) => setFlangeSpec({ ...flangeSpec, externalAxialTensionN: Number(e.target.value) * 1000 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Min Gasket (MPa)</span>
                    <input disabled={busy} type="number" step={2} value={flangeSpec.minGasketSeatingMpa} onChange={(e) => setFlangeSpec({ ...flangeSpec, minGasketSeatingMpa: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>

                <ReceiptInput label="Open flange receipt inputs" template={flangeSpec} disabled={busy} onOpen={setFlangeSpec} onError={setErrorText}/>
                {pcc1Est && (
                  <div className="rounded border border-slate-800 bg-slate-950/75 p-2 font-mono text-[10px] text-slate-300">
                    <div>PCC-1 Pre-Check: Hydrostatic Thrust = {pcc1Est.hydrostaticEndForceKn} kN · Joint Factor C = {pcc1Est.jointStiffnessFactorC}</div>
                    <div>Est. Operating Bolt = {pcc1Est.estimatedOperatingBoltKn} kN ({pcc1Est.boltTensileStressMpa} MPa)</div>
                  </div>
                )}

                <button type="button" disabled={busy} onClick={() => void handleSolveFlange()} className="w-full rounded bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-500 disabled:opacity-40">
                  {busy ? "Solving 2-Step Contact in Rust WASM..." : "Run 3D Tet10 2-Step Flange Contact & Prying"}
                </button>
                {errorText && <div className="rounded border border-rose-800 bg-rose-950/60 p-2 font-mono text-[10px] text-rose-200">{errorText}</div>}
              </div>

              <div className="space-y-3 md:col-span-7">
                {flangeRes ? (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">3D Unilateral Gasket Contact &amp; Bolt Prying ({flangeRes.dofCount.toLocaleString()} DOFs)</span>
                      <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${flangeRes.passesLeakTightness ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
                        {flangeRes.passesLeakTightness ? "SEATING SCREEN MET" : "SEATING SCREEN NOT MET"}
                      </span>
                    </div>
                    <p role="status" className="text-amber-300">Leakage and code compliance not qualified. {flangeRes.maxFlangeVmMpa>250?"HELD: elastic stress exceeds model yield strength (250 MPa).":"Elastic stress screen only."}</p>
                    <button type="button" onClick={()=>exportEngineeringJson({method:"3D Tet10 unilateral gasket; elastic seating screen only",input:flangeSpec,result:flangeRes},"flange-contact-receipt.json")}>Export flange receipt</button>
                    <GasketPressureProfileSvg profile={flangeRes.radialProfile} minSeatingMpa={flangeSpec.minGasketSeatingMpa} />
                    <div className="grid grid-cols-2 gap-2 rounded border border-slate-800 bg-slate-950/80 p-3 font-mono text-[11px]">
                      <div>Step-1 Bolt Preload: <span className="text-slate-200">{flangeRes.boltPreloadKn.toFixed(1)} kN</span></div>
                      <div>Step-2 Operating Bolt: <span className="text-amber-300">{flangeRes.boltOperatingKn.toFixed(1)} kN (+{flangeRes.pryingIncreasePct.toFixed(1)}%)</span></div>
                      <div>Gasket Avg / Min: <span className="text-emerald-300">{flangeRes.gasketAvgPressureMpa.toFixed(1)} / {flangeRes.gasketMinPressureMpa.toFixed(1)} MPa</span></div>
                      <div>Gasket Lift-Off: <span className={flangeRes.gasketLiftoffFraction > 0.01 ? "text-rose-300" : "text-emerald-300"}>{(flangeRes.gasketLiftoffFraction * 100).toFixed(1)}%</span></div>
                      <div>Flange Max VM: <span className="text-sky-300">{flangeRes.maxFlangeVmMpa.toFixed(1)} MPa</span></div>
                      <div>Convergence: <span className="text-slate-300">{flangeRes.converged ? "CONVERGED" : "MAX ITERS"}</span></div>
                    </div>
                  </>
                ) : (
                  <div className="rounded border border-slate-800 bg-slate-950/70 p-4 font-mono text-[11px] text-slate-400">
                    Runs a real 3D curved <strong className="text-emerald-300">Tet10 bolted flange sector</strong> in Rust WASM: Step 1 seats the unilateral compression-only raised-face gasket under bolt pretension; Step 2 locks the bolt nut and applies operating hydrostatic thrust + external tension to capture flange rotation, gasket unloading, and bolt prying.
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">Pipe-Shoe Rack Contact (Uzawa AL + Coulomb)</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {([["Shoe length (mm)","shoeLengthM"],["Shoe width (mm)","shoeWidthM"],["Shoe height (mm)","shoeHeightM"]] as const).map(([label,key])=><label key={key}>{label}<input disabled={busy} type="number" step="any" value={shoeSpec[key]*1000} onChange={e=>setShoeSpec({...shoeSpec,[key]:Number(e.target.value)/1000})} className="w-full bg-slate-950 rounded px-2 py-1"/></label>)}
                  <label className="space-y-0.5"><span className="text-slate-400">Friction μ</span>
                    <input disabled={busy} type="number" step={0.05} value={shoeSpec.frictionMu} onChange={(e) => setShoeSpec({ ...shoeSpec, frictionMu: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Vertical Fy (kN)</span>
                    <input disabled={busy} type="number" step={10} value={shoeSpec.verticalLoadN / 1000} onChange={(e) => setShoeSpec({ ...shoeSpec, verticalLoadN: Number(e.target.value) * 1000 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Lateral Fx (kN)</span>
                    <input disabled={busy} type="number" step={5} value={shoeSpec.lateralLoadN / 1000} onChange={(e) => setShoeSpec({ ...shoeSpec, lateralLoadN: Number(e.target.value) * 1000 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Pipe K_lat (kN/m)</span>
                    <input disabled={busy} type="number" step={100} value={shoeSpec.pipeLateralStiffnessNm / 1000} onChange={(e) => setShoeSpec({ ...shoeSpec, pipeLateralStiffnessNm: Number(e.target.value) * 1000 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>

                <ReceiptInput label="Open shoe receipt inputs" template={shoeSpec} disabled={busy} onOpen={setShoeSpec} onError={setErrorText}/>
                {shoeEst && (
                  <div className="rounded border border-slate-800 bg-slate-950/75 p-2 font-mono text-[10px] text-slate-300">
                    <div>Analytical Breakaway μN = {shoeEst.breakawayForceKn} kN · Expected: <strong className="text-sky-300">{shoeEst.predictedState}</strong></div>
                  </div>
                )}

                <button type="button" disabled={busy} onClick={() => void handleSolveShoe()} className="w-full rounded bg-sky-600 py-2 font-semibold text-white hover:bg-sky-500 disabled:opacity-40">
                  {busy ? "Solving Uzawa AL Contact in Rust WASM..." : "Run 3D Tet10 Pipe-Shoe Lift-Off & Stick-Slip"}
                </button>
                {errorText && <div className="rounded border border-rose-800 bg-rose-950/60 p-2 font-mono text-[10px] text-rose-200">{errorText}</div>}
              </div>

              <div className="space-y-3 md:col-span-7">
                {shoeRes ? (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">Augmented-Lagrangian Contact State ({shoeRes.dofCount} DOFs)</span>
                      <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                        shoeRes.stateLabel === "LIFT_OFF" ? "bg-rose-950 text-rose-300" :
                        shoeRes.stateLabel === "SLIDING" ? "bg-amber-950 text-amber-300" : "bg-emerald-950 text-emerald-300"
                      }`}>
                        {shoeRes.stateLabel}
                      </span>
                    </div>
                    <CoulombConeSvg
                      normalKn={shoeRes.normalReactionKn}
                      frictionKn={shoeRes.frictionResultantMagnitudeKn??shoeRes.frictionReactionKn}
                      breakawayKn={shoeRes.coulombBreakawayKn}
                      stateLabel={shoeRes.stateLabel}
                    />
                    <div className="grid grid-cols-2 gap-2 rounded border border-slate-800 bg-slate-950/80 p-3 font-mono text-[11px]">
                      <div>Normal Reaction N: <span className="text-sky-300">{shoeRes.normalReactionKn.toFixed(2)} kN</span></div>
                      <button type="button" onClick={()=>exportEngineeringJson({method:"Tet10 unilateral Coulomb contact",input:shoeSpec,result:shoeRes},"shoe-contact-receipt.json")}>Export shoe receipt</button>
                      <div>Signed contact X/Z: {shoeRes.frictionResultantKn?.[0].toFixed(3)} / {shoeRes.frictionResultantKn?.[2].toFixed(3)} kN (Z side restraint is active)</div><div>Net friction vector magnitude: {shoeRes.frictionResultantMagnitudeKn?.toFixed(3)} kN</div><div>Gross nodal friction (not reaction): {shoeRes.grossNodalFrictionKn?.toFixed(2)??"not checked"} kN</div>
                      <div>Lateral X friction magnitude: <span className="text-amber-300">{shoeRes.frictionReactionKn.toFixed(2)} kN</span></div>
                      <div>Lateral Slip u_x: <span className="text-slate-200">{shoeRes.maxLateralDispMm.toFixed(3)} mm</span></div>
                      <div>Lift-Off Gap / Pen: <span className="text-emerald-300">{shoeRes.maxLiftoffGapMm.toFixed(3)} / {shoeRes.maxPenetrationMm.toFixed(4)} mm</span></div>
                    </div>
                  </>
                ) : (
                  <div className="rounded border border-slate-800 bg-slate-950/70 p-4 font-mono text-[11px] text-slate-400">
                    Use negative Fy for downward pipe weight and positive Fy for upward surge/thermal uplift. Set lateral Fx below or above μN to verify exact <strong className="text-sky-300">STICK</strong>, <strong className="text-amber-300">SLIDING</strong>, and <strong className="text-rose-300">LIFT_OFF</strong> transitions with zero artificial penetration.
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
