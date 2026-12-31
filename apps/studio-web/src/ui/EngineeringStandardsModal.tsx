import {
  ASME_B165_FLANGES,
  ASME_MATERIALS_DB,
  buildBoltedFlangeSpecFromAsmeB165,
  evaluateAsmeMaterialAtTemp,
  evaluateAsmePcc1BoltAssembly,
  fmtForce,
  fmtLengthSmall,
  fmtModulus,
  fmtMoment,
  fmtPressure,
  fmtStress,
  fmtTemp,
  getUnitLabels,
  lookupAsmeB165Flange,
  type AsmeFlangeClass,
  type BoltedFlangeSubmodelSpec,
  type DossierMetadata,
  type EngineeringUnitSystem,
  type FeaResultPayload,
  type Generic3dDocument,
  type NonlinearPipeStressResult,
  type PipingScreeningReport,
} from "@g3d/core-contracts";
import { useMemo, useState } from "react";
import {
  buildComplianceMatrix,
  buildSignOffCalculationDossierHtml,
  computeDossierFingerprint,
} from "./calculationDossierExporter";
import { triggerTextDownload } from "./eiReportExporter";
import { AsmeTempDeratingSvg } from "./EngineeringStandardsCharts";

export interface EngineeringStandardsModalProps {
  open: boolean;
  doc: Generic3dDocument;
  unitSystem: EngineeringUnitSystem;
  asmeMaterialId: string;
  designTempC: number;
  dossierMeta: DossierMetadata;
  pipingReport?: PipingScreeningReport | null;
  pipeStressResult?: NonlinearPipeStressResult | null;
  staticFeaResult?: FeaResultPayload | null;
  onCaptureViewport?: () => string | null;
  onChangeUnitSystem: (next: EngineeringUnitSystem) => void;
  onApplyAsmeMaterial: (gradeId: string, designTempC: number) => void;
  onLaunchFlangeFromB165: (spec: BoltedFlangeSubmodelSpec, label: string) => void;
  onUpdateDossierMeta: (next: DossierMetadata) => void;
  onClose: () => void;
}

const FLANGE_SIZES = ["4", "6", "8", "10", "12", "16", "20", "24"];
const FLANGE_CLASSES: AsmeFlangeClass[] = [150, 300, 600, 900];

export function EngineeringStandardsModal({
  open, doc, unitSystem, asmeMaterialId, designTempC, dossierMeta,
  pipingReport, pipeStressResult, staticFeaResult, onCaptureViewport,
  onChangeUnitSystem, onApplyAsmeMaterial, onLaunchFlangeFromB165, onUpdateDossierMeta, onClose,
}: EngineeringStandardsModalProps) {
  const [tab, setTab] = useState<"materials" | "flanges" | "dossier">("materials");
  const [selGrade, setSelGrade] = useState(asmeMaterialId);
  const [tempC, setTempC] = useState(designTempC);

  // Tab 2: ASME B16.5 Flange & PCC-1 Bolt Selector
  const [flangeNps, setFlangeNps] = useState("8");
  const [flangeClass, setFlangeClass] = useState<AsmeFlangeClass>(300);
  const [flangeOpBar, setFlangeOpBar] = useState(40);
  const [targetBoltMpa, setTargetBoltMpa] = useState(345);
  const [nutFactorK, setNutFactorK] = useState(0.17);

  // Tab 3: Dossier Metadata
  const [meta, setMeta] = useState<DossierMetadata>(dossierMeta);

  const evalMat = useMemo(() => evaluateAsmeMaterialAtTemp(selGrade, tempC), [selGrade, tempC]);
  const flangeEntry = useMemo(
    () => lookupAsmeB165Flange(flangeNps, flangeClass) ?? ASME_B165_FLANGES[0],
    [flangeNps, flangeClass]
  );
  const pcc1 = useMemo(
    () => evaluateAsmePcc1BoltAssembly(flangeEntry, targetBoltMpa, nutFactorK),
    [flangeEntry, targetBoltMpa, nutFactorK]
  );

  const dossierInput = useMemo(
    () => ({
      doc, unitSystem, asmeMaterialId: selGrade, designTempC: tempC, meta,
      pipingReport, pipeStressResult, staticFeaResult,
    }),
    [doc, unitSystem, selGrade, tempC, meta, pipingReport, pipeStressResult, staticFeaResult]
  );
  const complianceRows = useMemo(() => buildComplianceMatrix(dossierInput), [dossierInput]);
  const fingerprint = useMemo(() => computeDossierFingerprint(dossierInput), [dossierInput]);

  if (!open) return null;
  const labels = getUnitLabels(unitSystem);

  const handleExportDossier = (openForPrint: boolean) => {
    onUpdateDossierMeta(meta);
    const shot = onCaptureViewport?.() ?? null;
    const html = buildSignOffCalculationDossierHtml({ ...dossierInput, viewportScreenshotDataUrl: shot });
    if (openForPrint) {
      const win = window.open("", "_blank");
      if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        setTimeout(() => win.print(), 350);
        return;
      }
    }
    const cleanTag = (meta.lineOrTagNumber || doc.name).replace(/[^A-Za-z0-9_-]/g, "_");
    triggerTextDownload(`${cleanTag}_SignOff_Dossier_Rev${meta.revisionCode}.html`, html, "text/html;charset=utf-8");
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Milestone P4 ASME Standards, Global Units and Sign-Off Dossier"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-white">ASME Databases, Global Units &amp; Sign-Off Dossier (P4)</span>
            <div className="flex rounded border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
              <button type="button" onClick={() => setTab("materials")} className={`rounded px-2.5 py-0.5 ${tab === "materials" ? "bg-sky-600 text-white" : "text-slate-400"}`}>
                ASME II-D &amp; Units
              </button>
              <button type="button" onClick={() => setTab("flanges")} className={`rounded px-2.5 py-0.5 ${tab === "flanges" ? "bg-emerald-600 text-white" : "text-slate-400"}`}>
                ASME B16.5 / PCC-1
              </button>
              <button type="button" onClick={() => setTab("dossier")} className={`rounded px-2.5 py-0.5 ${tab === "dossier" ? "bg-amber-600 text-white" : "text-slate-400"}`}>
                Sign-Off Dossier
              </button>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700">Close</button>
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12">
          {tab === "materials" && (
            <>
              <div className="space-y-2.5 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">Global Engineering Unit System</div>
                <select value={unitSystem} onChange={(e) => onChangeUnitSystem(e.target.value as EngineeringUnitSystem)}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-sky-300">
                  <option value="SI_MPA">SI Engineering (mm, MPa, GPa, °C, kN)</option>
                  <option value="METRIC_BAR">Process Metric (mm, bar, MPa, °C, kN)</option>
                  <option value="US_CUSTOMARY">US Customary (in, psi, ksi, °F, lbf)</option>
                </select>

                <div className="space-y-1.5 border-t border-slate-800 pt-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">ASME Section II Part D Grade</div>
                  <select value={selGrade} onChange={(e) => setSelGrade(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs">
                    {ASME_MATERIALS_DB.map((g) => (
                      <option key={g.id} value={g.id}>{g.specName} — {g.commonName}</option>
                    ))}
                  </select>

                  <label className="block space-y-1">
                    <span className="flex justify-between text-slate-300">
                      <span>Operating Design Temp</span>
                      <span className="font-mono text-amber-300">{fmtTemp(tempC, unitSystem, 0)} ({tempC}°C)</span>
                    </span>
                    <input type="range" min={-50} max={650} step={5} value={tempC} onChange={(e) => setTempC(Number(e.target.value))} className="w-full accent-amber-500" />
                  </label>
                </div>

                {evalMat.tempWarning && (
                  <div className="rounded border border-amber-700 bg-amber-950/50 p-2 font-mono text-[10px] text-amber-200">
                    {evalMat.tempWarning}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => onApplyAsmeMaterial(selGrade, tempC)}
                  className="w-full rounded bg-sky-600 py-2 font-semibold text-white hover:bg-sky-500"
                >
                  Apply ASME II-D Material @ {fmtTemp(tempC, unitSystem, 0)} to Project
                </button>
              </div>

              <div className="space-y-2.5 md:col-span-7">
                <AsmeTempDeratingSvg grade={evalMat.grade} evalTempC={tempC} unitSystem={unitSystem} />
                <div className="grid grid-cols-2 gap-2 rounded border border-slate-800 bg-slate-950/80 p-3 font-mono text-[11px]">
                  <div>UNS / P-Number: <span className="text-slate-200">{evalMat.grade.uns} ({evalMat.grade.pNumber})</span></div>
                  <div>Code Limit T_max: <span className="text-amber-300">{fmtTemp(evalMat.grade.maxCodeTempC, unitSystem, 0)}</span></div>
                  <div>Modulus E(T): <span className="text-sky-300">{fmtModulus(evalMat.youngsModulusPa, unitSystem, 1)}</span></div>
                  <div>Mean α(T): <span className="text-sky-300">{(evalMat.alphaMeanPerK * 1e6).toFixed(2)} µm/m·°C</span></div>
                  <div>Yield S_y(T): <span className="text-emerald-300">{fmtStress(evalMat.yieldStrengthPa, unitSystem, 1)}</span></div>
                  <div>Tensile S_u(T): <span className="text-slate-200">{fmtStress(evalMat.tensileStrengthPa, unitSystem, 1)}</span></div>
                  <div>B31.3 Cold S_c: <span className="text-slate-300">{fmtStress(evalMat.b313ColdScPa, unitSystem, 1)}</span></div>
                  <div>B31.3 Hot S_h(T): <span className="text-emerald-300">{fmtStress(evalMat.b313HotShPa, unitSystem, 1)}</span></div>
                </div>
              </div>
            </>
          )}

          {tab === "flanges" && (
            <>
              <div className="space-y-2.5 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">ASME B16.5 RFWN Flange &amp; SA-193 B7 Studs</div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5"><span className="text-slate-400">Nominal Size (NPS)</span>
                    <select value={flangeNps} onChange={(e) => setFlangeNps(e.target.value)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono">
                      {FLANGE_SIZES.map((s) => <option key={s} value={s}>{s}"</option>)}
                    </select></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Rating Class</span>
                    <select value={flangeClass} onChange={(e) => setFlangeClass(Number(e.target.value) as AsmeFlangeClass)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono">
                      {FLANGE_CLASSES.map((c) => <option key={c} value={c}>Class {c}#</option>)}
                    </select></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Operating P (bar)</span>
                    <input type="number" step={5} value={flangeOpBar} onChange={(e) => setFlangeOpBar(Math.max(0, Number(e.target.value)))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Target Bolt (MPa)</span>
                    <input type="number" step={15} value={targetBoltMpa} onChange={(e) => setTargetBoltMpa(Math.max(50, Number(e.target.value)))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="col-span-2 space-y-0.5"><span className="text-slate-400">Nut Factor K (0.17 MoS2 / 0.20 dry)</span>
                    <input type="number" step={0.01} value={nutFactorK} onChange={(e) => setNutFactorK(Math.max(0.1, Number(e.target.value)))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>

                {flangeOpBar > flangeEntry.coldRatingBar && (
                  <div className="rounded border border-rose-700 bg-rose-950/50 p-2 font-mono text-[10px] text-rose-200">
                    Operating pressure ({flangeOpBar} bar) exceeds Class {flangeEntry.ratingClass}# cold rating ({flangeEntry.coldRatingBar} bar)!
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const spec = buildBoltedFlangeSpecFromAsmeB165(flangeEntry, flangeOpBar * 1e5, targetBoltMpa);
                    onLaunchFlangeFromB165(spec, `ASME B16.5 ${flangeEntry.nps}" Class ${flangeEntry.ratingClass}# RFWN`);
                  }}
                  className="w-full rounded bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-500"
                >
                  Load into V2.4 3D Flange Contact Solver →
                </button>
              </div>

              <div className="space-y-2.5 md:col-span-7">
                <div className="rounded border border-slate-800 bg-slate-950/80 p-3 font-mono text-[11px]">
                  <div className="mb-2 font-semibold text-emerald-300">
                    ASME B16.5 {flangeEntry.nps}" Class {flangeEntry.ratingClass}# Raised-Face Weld-Neck ({labels.lengthSmall} / {labels.force})
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-slate-300">
                    <div>Flange OD: <span className="text-white">{fmtLengthSmall(flangeEntry.flangeOdMm * 0.001, unitSystem, 1)}</span></div>
                    <div>Bore ID: <span className="text-white">{fmtLengthSmall(flangeEntry.boreIdMm * 0.001, unitSystem, 1)}</span></div>
                    <div>Raised-Face OD: <span className="text-sky-300">{fmtLengthSmall(flangeEntry.raisedFaceOdMm * 0.001, unitSystem, 1)}</span></div>
                    <div>Bolt Circle BCD: <span className="text-sky-300">{fmtLengthSmall(flangeEntry.boltCircleMm * 0.001, unitSystem, 1)}</span></div>
                    <div>Flange Thickness t_f: <span className="text-white">{fmtLengthSmall(flangeEntry.flangeThicknessMm * 0.001, unitSystem, 1)}</span></div>
                    <div>Cold Rating: <span className="text-amber-300">{fmtPressure(flangeEntry.coldRatingBar * 1e5, unitSystem, 1)}</span></div>
                    <div>Studs: <span className="text-white">{flangeEntry.numBolts} × Ø{fmtLengthSmall(flangeEntry.studNomDiamMm * 0.001, unitSystem, 2)} ({flangeEntry.studTensileAreaMm2} mm²)</span></div>
                    <div>Bolt Stiffness k_b: <span className="text-slate-200">{pcc1.boltAxialStiffnessMnM} MN/m</span></div>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-slate-800 pt-2">
                    <div>PCC-1 Preload / Stud: <span className="text-emerald-300">{fmtForce(pcc1.preloadPerBoltKn * 1000, unitSystem, 1)}</span></div>
                    <div>Assembly Torque (K={nutFactorK}): <span className="text-amber-300">{fmtMoment(pcc1.recommendedTorqueNm, unitSystem, 2)}</span></div>
                    <div>Total Clamping Load: <span className="text-sky-300">{fmtForce(pcc1.totalBoltLoadKn * 1000, unitSystem, 1)}</span></div>
                    <div>Initial Gasket Stress: <span className="text-emerald-300">{fmtStress(pcc1.initialGasketStressMpa * 1e6, unitSystem, 1)}</span></div>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === "dossier" && (
            <>
              <div className="space-y-2 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">Sign-Off Title Block Metadata</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="space-y-0.5"><span className="text-slate-400">Project No.</span>
                    <input value={meta.projectNumber} onChange={(e) => setMeta({ ...meta, projectNumber: e.target.value })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Line / Tag No.</span>
                    <input value={meta.lineOrTagNumber} onChange={(e) => setMeta({ ...meta, lineOrTagNumber: e.target.value })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Client</span>
                    <input value={meta.clientName} onChange={(e) => setMeta({ ...meta, clientName: e.target.value })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Revision</span>
                    <input value={meta.revisionCode} onChange={(e) => setMeta({ ...meta, revisionCode: e.target.value })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Prepared By</span>
                    <input value={meta.preparedBy} onChange={(e) => setMeta({ ...meta, preparedBy: e.target.value })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Checked By</span>
                    <input value={meta.checkedBy} onChange={(e) => setMeta({ ...meta, checkedBy: e.target.value })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>
                <label className="block space-y-0.5"><span className="text-slate-400">Sign-Off Notes</span>
                  <textarea rows={2} value={meta.notes ?? ""} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]" /></label>

                <div className="flex gap-1.5 pt-1">
                  <button type="button" onClick={() => handleExportDossier(false)} className="flex-1 rounded bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-500">
                    Export Dossier (.HTML)
                  </button>
                  <button type="button" onClick={() => handleExportDossier(true)} className="rounded bg-amber-600 px-3 py-2 font-semibold text-white hover:bg-amber-500">
                    Print / Save PDF
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 md:col-span-7">
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="font-semibold text-slate-200">Live Compliance Matrix ({labels.systemName})</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-sky-300">Audit ID: {fingerprint}</span>
                </div>
                <div className="overflow-hidden rounded border border-slate-800 bg-slate-950/80">
                  <table className="w-full text-left font-mono text-[10px]">
                    <thead className="bg-slate-900 text-slate-400">
                      <tr><th className="p-2">Module</th><th className="p-2">Standard</th><th className="p-2">Governing</th><th className="p-2">Status</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 text-slate-200">
                      {complianceRows.map((r) => (
                        <tr key={r.module}>
                          <td className="p-2">{r.module}</td>
                          <td className="p-2 text-slate-400">{r.standard}</td>
                          <td className="p-2">{r.governingMetric}</td>
                          <td className="p-2">
                            <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                              r.status === "PASS" ? "bg-emerald-950 text-emerald-300" :
                              r.status === "FAIL" ? "bg-rose-950 text-rose-300" :
                              r.status === "REVIEW" ? "bg-amber-950 text-amber-300" : "bg-slate-800 text-slate-400"
                            }`}>{r.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="rounded border border-slate-800 bg-slate-950/70 p-2 font-mono text-[10px] text-slate-400">
                  Coupling Provenance Links recorded: <strong className="text-sky-300">{doc.engineering?.couplingLinks?.length ?? 0}</strong> · Auto-embeds live 3D WebGL2 viewport screenshot on export.
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
