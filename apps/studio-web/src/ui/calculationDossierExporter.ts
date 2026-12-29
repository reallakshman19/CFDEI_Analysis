import {
  APP_NAME,
  APP_VERSION,
  evaluateAsmeMaterialAtTemp,
  fmtForce,
  fmtLengthSmall,
  fmtModulus,
  fmtPressure,
  fmtStress,
  fmtTemp,
  G3D_SCHEMA_VERSION,
  getUnitLabels,
  type DossierMetadata,
  type EngineeringUnitSystem,
  type FeaResultPayload,
  type Generic3dDocument,
  type NonlinearPipeStressResult,
  type PipingScreeningReport,
} from "@g3d/core-contracts";

export interface CalculationDossierInput {
  doc: Generic3dDocument;
  unitSystem: EngineeringUnitSystem;
  asmeMaterialId: string;
  designTempC: number;
  meta: DossierMetadata;
  pipingReport?: PipingScreeningReport | null;
  pipeStressResult?: NonlinearPipeStressResult | null;
  staticFeaResult?: FeaResultPayload | null;
  viewportScreenshotDataUrl?: string | null;
}

export interface DossierComplianceRow {
  module: string;
  standard: string;
  governingMetric: string;
  limitText: string;
  status: "PASS" | "FAIL" | "REVIEW" | "NOT_RUN";
}

function esc(v: string | number | undefined | null): string {
  return String(v ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/** Deterministic non-crypto input fingerprint for document audit traceability */
export function computeDossierFingerprint(input: CalculationDossierInput): string {
  const payload = JSON.stringify({
    docId: input.doc.id,
    schema: G3D_SCHEMA_VERSION,
    unitSystem: input.unitSystem,
    mat: input.asmeMaterialId,
    tempC: input.designTempC,
    meta: input.meta,
    pipingMaxLof: input.pipingReport?.maxLof ?? null,
    b313MaxExp: input.pipeStressResult?.maxExpRatio ?? null,
    feaMaxVm: input.staticFeaResult?.maxVonMisesPa ?? null,
    links: input.doc.engineering?.couplingLinks?.length ?? 0,
  });
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i += 1) {
    const c = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}-${(h2 >>> 0).toString(16).padStart(8, "0")}`.toUpperCase();
}

export function buildComplianceMatrix(input: CalculationDossierInput): DossierComplianceRow[] {
  const u = input.unitSystem;
  const evalMat = evaluateAsmeMaterialAtTemp(input.asmeMaterialId, input.designTempC);
  const rows: DossierComplianceRow[] = [];

  rows.push({
    module: "Material Qualification",
    standard: "ASME Sec. II Part D",
    governingMetric: input.pipeStressResult?.referenceCase?"NOT EVALUATED: original cold mechanical source":`${evalMat.grade.specName} @ ${fmtTemp(input.designTempC, u, 0)}`,
    limitText: input.pipeStressResult?.referenceCase?"Not evaluated":`${fmtTemp(evalMat.grade.minDesignTempC, u, 0)} .. ${fmtTemp(evalMat.grade.maxCodeTempC, u, 0)}`,
    status: input.pipeStressResult?.referenceCase?"NOT_RUN":evalMat.tempWarning ? "REVIEW" : "PASS",
  });

  if (input.pipingReport) {
    const r = input.pipingReport;
    rows.push({
      module: "Piping Vibration Screening",
      standard: "EI AVIFF Stage 1",
      governingMetric: `Max LOF = ${r.maxLof.toFixed(2)} (${r.governingMechanism})`,
      limitText: "LOF < 0.50 (Low < 0.30)",
      status: r.maxLof >= 0.5 ? "FAIL" : r.maxLof >= 0.3 ? "REVIEW" : "PASS",
    });
  } else {
    rows.push({ module: "Piping Vibration Screening", standard: "EI AVIFF Stage 1", governingMetric: "Not Evaluated", limitText: "LOF < 0.50", status: "NOT_RUN" });
  }

  if (input.pipeStressResult) {
    const ps = input.pipeStressResult;
    const evaluated=!ps.referenceCase&&ps.maxSusRatio!==null&&ps.maxExpRatio!==null&&ps.maxOccRatio!==null;
    const peakPct = evaluated?Math.max(ps.maxSusRatio!,ps.maxExpRatio!,ps.maxOccRatio!) * 100:0;
    rows.push({
      module: "3D Nonlinear Pipe Stress",
      standard: "ASME B31.3 / B31J",
      governingMetric: !evaluated?"NOT EVALUATED: mechanical reference only; no code utilization":ps.susConverged && ps.opeConverged && ps.occConverged ? `Candidate peak util = ${peakPct.toFixed(1)}% (Lifted Shoes: ${ps.liftedSupportCountOpe}); not qualified` : "HOLD: unconverged; no accepted utilization",
      limitText: "SUS / EXP / OCC ≤ 100%",
      status: evaluated&&ps.susConverged && ps.opeConverged && ps.occConverged ? "REVIEW" : "NOT_RUN",
    });
  } else {
    rows.push({ module: "3D Nonlinear Pipe Stress", standard: "ASME B31.3 / B31J", governingMetric: "Not Evaluated", limitText: "≤ 100%", status: "NOT_RUN" });
  }

  if (input.staticFeaResult) {
    const f = input.staticFeaResult;
    rows.push({
      module: "3D Solid Structural FEA",
      standard: "ASME VIII Div. 2",
      governingMetric: `Max VM = ${fmtStress(f.maxVonMisesPa, u, 1)} (SF ${f.minSafetyFactor.toFixed(2)}×)`,
      limitText: "SF ≥ 1.50×",
      status: f.minSafetyFactor >= 1.5 ? "PASS" : f.minSafetyFactor >= 1.0 ? "REVIEW" : "FAIL",
    });
  }

  if (input.doc.engineering?.teeSubmodel) {
    const ts = input.doc.engineering.teeSubmodel;
    rows.push({
      module: "3D Conformal Tee Sub-Model",
      standard: "MITC4 + IEC 60534-8-3",
      governingMetric: `${fmtLengthSmall(ts.mesh.headerOdMm * 0.001, u, 1)} × ${fmtLengthSmall(ts.mesh.branchOdMm * 0.001, u, 1)}`,
      limitText: ts.propagatedPwlDb ? `Seeded P_WL = ${ts.propagatedPwlDb.toFixed(1)} dB` : "Seeded",
      status: "REVIEW",
    });
  }

  if (input.doc.engineering?.flangeSubmodel) {
    const fl = input.doc.engineering.flangeSubmodel;
    rows.push({
      module: "Bolted Flange Contact & Prying",
      standard: "ASME B16.5 / PCC-1",
      governingMetric: `${fl.numBolts} bolts · Preload ${fmtForce(fl.boltPreloadN, u, 1)} @ ${fmtPressure(fl.internalPressurePa, u, 1)}`,
      limitText: `Min Gasket ≥ ${fmtStress(fl.minGasketSeatingMpa * 1e6, u, 1)}`,
      status: "REVIEW",
    });
  }

  return rows;
}

/**
 * Generates a complete, self-contained, print-ready HTML/PDF Engineering Sign-Off Calculation Dossier.
 */
export function buildSignOffCalculationDossierHtml(input: CalculationDossierInput): string {
  const u = input.unitSystem;
  const labels = getUnitLabels(u);
  const evalAmb = evaluateAsmeMaterialAtTemp(input.asmeMaterialId, 20);
  const evalHot = evaluateAsmeMaterialAtTemp(input.asmeMaterialId, input.designTempC);
  const fingerprint = computeDossierFingerprint(input);
  const compliance = buildComplianceMatrix(input);
  const links = input.doc.engineering?.couplingLinks ?? [];
  const overallFail = compliance.some((r) => r.status === "FAIL");
  const overallReview = !overallFail && (Boolean(input.pipeStressResult?.referenceCase)||compliance.some((r) => r.status === "REVIEW"));
  const overallBadge = overallFail ? "ACTION REQUIRED (FAIL)" : overallReview ? "ENGINEERING REVIEW" : "COMPLIANT (PASS)";
  const overallCls = overallFail ? "status-fail" : overallReview ? "status-review" : "status-pass";

  const compRowsHtml = compliance
    .map(
      (r) =>
        `<tr><td><strong>${esc(r.module)}</strong></td><td>${esc(r.standard)}</td><td class="mono">${esc(r.governingMetric)}</td><td class="mono">${esc(r.limitText)}</td><td class="status-${r.status.toLowerCase()}">${r.status}</td></tr>`
    )
    .join("");

  const couplingRowsHtml =
    links.length > 0
      ? links
          .map(
            (l) =>
              `<tr><td class="mono">${esc(l.timestampIso.slice(0, 19).replace("T", " "))}</td><td>${esc(l.sourceLabel)}</td><td class="mono">${esc(l.targetWorkspace)}</td><td>${esc(l.summary)}</td></tr>`
          )
          .join("")
      : `<tr><td colspan="4" class="muted">No cross-physics coupling handoffs recorded in this document yet.</td></tr>`;

  const referenceStress=input.pipeStressResult?.referenceCase;
  const pipeStressHtml = referenceStress?`<h2>4. Named Mechanical Reference (NOT A B31.3 CODE CHECK)</h2><p>Case: ${esc(referenceStress.id)} · ${referenceStress.formula}. Pressure, thermal, expansion, occasional and code allowable not evaluated. Maximum reference displacement ${fmtLengthSmall(input.pipeStressResult!.maxOpeDispMm*0.001,u,2)}.</p><table><tr><th>Member</th><th>Mechanical reference stress</th></tr>${input.pipeStressResult!.elementStresses.map(e=>`<tr><td>${esc(e.elementId)}</td><td>${fmtStress(e.susStressMpa*1e6,u,1)}</td></tr>`).join("")}</table>`:input.pipeStressResult
    ? `<h2>4. Nonlinear 3D ASME B31.3 Pipe Stress &amp; Support Audit</h2>
       <p>DOFs: <strong class="mono">${input.pipeStressResult.dofCount}</strong> · Max Operating Disp: <strong class="mono">${fmtLengthSmall(input.pipeStressResult.maxOpeDispMm * 0.001, u, 2)}</strong> · Lifted Supports (OPE): <strong class="mono">${input.pipeStressResult.liftedSupportCountOpe}</strong> · Cold f₁: <strong class="mono">${input.pipeStressResult.coldModesHz[0]?.toFixed(2) ?? "—"} Hz</strong> → Hot f₁: <strong class="mono">${input.pipeStressResult.hotOperatingModesHz[0]?.toFixed(2) ?? "—"} Hz</strong></p>
       <table>
         <tr><th>Element</th><th>Fitting</th><th>SIF (iᵢ/iₒ)</th><th>SUS Stress</th><th>SUS %</th><th>EXP Stress</th><th>EXP %</th><th>OCC %</th></tr>
         ${input.pipeStressResult.elementStresses
           .map(
             (e) =>
               `<tr><td class="mono">${esc(e.elementId)}</td><td>${esc(e.fittingKind)}</td><td class="mono">${e.sifIi.toFixed(2)}/${e.sifIo.toFixed(2)}</td>` +
               `<td class="mono">${fmtStress(e.susStressMpa * 1e6, u, 1)}</td><td class="mono ${(e.susRatio??0) > 1 ? "status-fail" : ""}">${e.susRatio===null?"Not evaluated":(e.susRatio * 100).toFixed(1)+"%"}</td>` +
               `<td class="mono">${e.expStressMpa===null?"Not evaluated":fmtStress(e.expStressMpa * 1e6, u, 1)}</td><td class="mono ${(e.expRatio??0) > 1 ? "status-fail" : ""}">${e.expRatio===null?"Not evaluated":(e.expRatio * 100).toFixed(1)+"%"}</td>` +
               `<td class="mono ${(e.occRatio??0) > 1 ? "status-fail" : ""}">${e.occRatio===null?"Not evaluated":(e.occRatio * 100).toFixed(1)+"%"}</td></tr>`
           )
           .join("")}
       </table>`
    : "";

  const screenshotHtml = input.viewportScreenshotDataUrl
    ? `<div class="figure-box"><img src="${input.viewportScreenshotDataUrl}" alt="3D Model Viewport Capture" /><div class="caption">Figure 1 — Live 3D Engineering Model / Contour Capture (${esc(input.doc.name)})</div></div>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Engineering Sign-Off Calculation Dossier — ${esc(input.meta.lineOrTagNumber || input.doc.name)}</title>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  body { font-family: "Segoe UI", system-ui, -apple-system, sans-serif; color: #0f172a; margin: 0; padding: 24px; line-height: 1.45; font-size: 12px; }
  .header-banner { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
  h1 { font-size: 20px; margin: 0 0 4px; color: #0f172a; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; color: #1e293b; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-top: 20px; page-break-after: avoid; }
  .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; background: #f8fafc; border: 1px solid #cbd5e1; padding: 10px; margin-bottom: 14px; font-size: 11px; }
  .meta-label { color: #64748b; font-size: 9px; text-transform: uppercase; letter-spacing: 0.04em; }
  .mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 11px; page-break-inside: auto; }
  tr { page-break-inside: avoid; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; color: #334155; }
  .status-pass { background: #dcfce7; color: #166534; font-weight: 700; text-align: center; }
  .status-fail { background: #fee2e2; color: #991b1b; font-weight: 700; text-align: center; }
  .status-review { background: #fef3c7; color: #92400e; font-weight: 700; text-align: center; }
  .status-not_run { background: #f1f5f9; color: #64748b; text-align: center; }
  .badge { display: inline-block; padding: 4px 10px; border-radius: 4px; font-size: 11px; font-family: ui-monospace, monospace; }
  .figure-box { margin: 14px 0; text-align: center; border: 1px solid #cbd5e1; padding: 8px; background: #0f172a; page-break-inside: avoid; }
  .figure-box img { max-width: 100%; max-height: 290px; object-fit: contain; }
  .caption { color: #cbd5e1; font-size: 10px; margin-top: 6px; font-family: ui-monospace, monospace; }
  .signoff-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-top: 22px; page-break-inside: avoid; }
  .signoff-box { border: 1px solid #94a3b8; padding: 10px; min-height: 68px; }
  .muted { color: #64748b; font-style: italic; }
  .warn-box { background: #fef3c7; border: 1px solid #f59e0b; padding: 8px; margin-top: 8px; font-size: 11px; color: #92400e; }
  @media print { body { padding: 0; } .no-print { display: none; } }
</style>
</head>
<body>
  <div class="header-banner">
    <div>
      <h1>Engineering Sign-Off Calculation Dossier</h1>
      <div class="mono" style="color:#475569;font-size:10px;">
        ${esc(APP_NAME)} v${esc(APP_VERSION)} · Schema v${G3D_SCHEMA_VERSION} · Unit System: ${esc(labels.systemName)} · Audit ID: ${fingerprint}
      </div>
    </div>
    <div class="badge ${overallCls}">${overallBadge}</div>
  </div>

  <div class="meta-grid">
    <div><div class="meta-label">Project No.</div><strong>${esc(input.meta.projectNumber)}</strong></div>
    <div><div class="meta-label">Line / Equipment Tag</div><strong>${esc(input.meta.lineOrTagNumber)}</strong></div>
    <div><div class="meta-label">Client</div><strong>${esc(input.meta.clientName)}</strong></div>
    <div><div class="meta-label">Revision / Date</div><strong class="mono">Rev ${esc(input.meta.revisionCode)} · ${new Date().toISOString().slice(0, 10)}</strong></div>
    <div><div class="meta-label">Prepared By</div>${esc(input.meta.preparedBy)}</div>
    <div><div class="meta-label">Checked By</div>${esc(input.meta.checkedBy)}</div>
    <div><div class="meta-label">Governing Material</div>${esc(evalHot.grade.specName)} (${esc(evalHot.grade.uns)})</div>
    <div><div class="meta-label">Design Temperature</div><span class="mono">${fmtTemp(input.designTempC, u, 1)}</span></div>
  </div>

  <h2>1. Executive Code Compliance Matrix</h2>
  <table>
    <tr><th>Assessment Scope</th><th>Code / Standard</th><th>Governing Result</th><th>Allowable Limit</th><th>Status</th></tr>
    ${compRowsHtml}
  </table>

  ${screenshotHtml}

  ${referenceStress?`<h2>2. Original cold mechanical material authority</h2><p>Code material qualification, expansion coefficient and stress allowables not evaluated in this named reference. No material grade substitution.</p>`:`  <h2>2. ASME Section II Part D Material Properties (${esc(evalHot.grade.specName)})</h2>
  <table>
    <tr><th>Condition</th><th>Temp</th><th>Elastic Modulus E(T)</th><th>Mean α(T)</th><th>Yield S_y(T)</th><th>Tensile S_u(T)</th><th>B31.3 Allow S</th><th>VIII-2 Allow S_m</th></tr>
    <tr>
      <td>Ambient (Cold)</td>
      <td class="mono">${fmtTemp(20, u, 0)}</td>
      <td class="mono">${fmtModulus(evalAmb.youngsModulusPa, u, 1)}</td>
      <td class="mono">${(evalAmb.alphaMeanPerK * 1e6).toFixed(2)} µm/m·°C</td>
      <td class="mono">${fmtStress(evalAmb.yieldStrengthPa, u, 1)}</td>
      <td class="mono">${fmtStress(evalAmb.tensileStrengthPa, u, 1)}</td>
      <td class="mono">${fmtStress(evalAmb.b313ColdScPa, u, 1)}</td>
      <td class="mono">${fmtStress(evalAmb.viii2AllowablePa, u, 1)}</td>
    </tr>
    <tr>
      <td><strong>Design Operating (Hot)</strong></td>
      <td class="mono"><strong>${fmtTemp(input.designTempC, u, 1)}</strong></td>
      <td class="mono"><strong>${fmtModulus(evalHot.youngsModulusPa, u, 1)}</strong></td>
      <td class="mono"><strong>${(evalHot.alphaMeanPerK * 1e6).toFixed(2)} µm/m·°C</strong></td>
      <td class="mono"><strong>${fmtStress(evalHot.yieldStrengthPa, u, 1)}</strong></td>
      <td class="mono"><strong>${fmtStress(evalHot.tensileStrengthPa, u, 1)}</strong></td>
      <td class="mono"><strong>${fmtStress(evalHot.b313HotShPa, u, 1)}</strong></td>
      <td class="mono"><strong>${fmtStress(evalHot.viii2AllowablePa, u, 1)}</strong></td>
    </tr>
  </table>
  ${evalHot.tempWarning ? `<div class="warn-box"><strong>Code Limit Notice:</strong> ${esc(evalHot.tempWarning)}</div>` : ""}

`}
  <h2>3. Closed-Loop Multi-Physics Coupling Audit Trail</h2>
  <table>
    <tr><th>Timestamp (UTC)</th><th>Source Study</th><th>Target Module</th><th>Transferred Boundary / Load Summary</th></tr>
    ${couplingRowsHtml}
  </table>

  ${pipeStressHtml}

  <h2>5. Formal Engineering Verification &amp; Sign-Off</h2>
  ${input.meta.notes ? `<p><strong>Engineering Notes:</strong> ${esc(input.meta.notes)}</p>` : ""}
  <div class="signoff-grid">
    <div class="signoff-box"><div class="meta-label">Prepared By (Originator)</div><div style="margin-top:8px;"><strong>${esc(input.meta.preparedBy)}</strong></div><div class="muted" style="margin-top:16px;">Signature / Date: __________________</div></div>
    <div class="signoff-box"><div class="meta-label">Checked By (Principal Engineer)</div><div style="margin-top:8px;"><strong>${esc(input.meta.checkedBy)}</strong></div><div class="muted" style="margin-top:16px;">Signature / Date: __________________</div></div>
    <div class="signoff-box"><div class="meta-label">Approval / Audit Fingerprint</div><div class="mono" style="margin-top:8px;font-size:11px;">${fingerprint}</div><div class="muted" style="margin-top:16px;">Client Approval: ___________________</div></div>
  </div>
</body>
</html>`;
}
