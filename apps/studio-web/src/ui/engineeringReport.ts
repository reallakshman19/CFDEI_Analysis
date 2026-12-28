import type {
  FeaResultPayload,
  FeaStudySpec,
  Generic3dDocument,
  ModalResultPayload,
  StressLinearizationPayload,
  ThermalResultPayload,
  VolumeMeshPayload,
} from "@g3d/core-contracts";
import type { PinnedFeaProbe } from "@g3d/viewport-gpu";

export interface EngineeringReportInput {
  doc: Generic3dDocument;
  study: FeaStudySpec;
  mesh: VolumeMeshPayload | null;
  staticResult: FeaResultPayload | null;
  modalResult: ModalResultPayload | null;
  thermalResult: ThermalResultPayload | null;
  linearization: StressLinearizationPayload | null;
  pinnedProbes: readonly PinnedFeaProbe[];
}

function esc(raw: string | number): string {
  return String(raw)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildEngineeringReportHtml(input: EngineeringReportInput): string {
  const { doc, study, mesh, staticResult, modalResult, thermalResult, linearization, pinnedProbes } = input;
  const mat = Object.values(doc.materials).find((m) => m.engineering);
  const eng = mat?.engineering;
  const eq = staticResult?.equilibriumAudit;

  const modalRows = modalResult
    ? modalResult.modes
        .map(
          (m) =>
            `<tr><td>${m.modeIndex}</td><td>${m.frequencyHz.toFixed(3)}</td><td>${m.omegaRadS.toFixed(2)}</td>` +
            `<td>${(m.effectiveMassRatio[0] * 100).toFixed(1)}% / ${(m.effectiveMassRatio[1] * 100).toFixed(1)}% / ${(m.effectiveMassRatio[2] * 100).toFixed(1)}%</td></tr>`
        )
        .join("")
    : "";

  const probeRows = pinnedProbes
    .map(
      (p) =>
        `<tr><td>${esc(p.label)}</td><td>#${p.elementId}</td><td>${(p.vonMisesPa / 1e6).toFixed(2)} MPa</td>` +
        `<td>${(p.displacementMagM * 1000).toFixed(4)} mm</td><td>${p.safetyFactor.toFixed(2)}×</td><td>${p.elementQuality.toFixed(3)}</td></tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Engineering Report — ${esc(doc.name)} (${esc(study.name)})</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 28px; line-height: 1.45; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em; color: #334155; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-top: 22px; }
  .meta { color: #475569; font-size: 12px; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; }
  .mono { font-family: ui-monospace, SFMono-Regular, monospace; }
  .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 600; background: #e2e8f0; }
  @media print { body { margin: 12mm; } }
</style>
</head>
<body>
  <h1>Engineering Simulation Report</h1>
  <div class="meta">
    Model: <strong>${esc(doc.name)}</strong> · Study: <strong>${esc(study.name)}</strong> · Type: <span class="badge">${esc(study.analysisType)}</span> · Generated: ${esc(new Date().toISOString())}
  </div>

  <h2>1. Material &amp; Domain Properties</h2>
  <table>
    <tr><th>Material</th><th>Young's Modulus</th><th>Poisson's Ratio</th><th>Density</th><th>Yield Strength</th><th>Conductivity</th></tr>
    <tr>
      <td>${esc(mat?.name ?? "Unassigned")}${eng?.isAnisotropicFdm ? ` (FDM ×${((eng.zAxisStrengthFactor ?? 0.65) * 100).toFixed(0)}%)` : ""}</td>
      <td class="mono">${eng ? `${(eng.youngsModulusPa / 1e9).toFixed(2)} GPa` : "—"}</td>
      <td class="mono">${eng ? eng.poissonsRatio.toFixed(3) : "—"}</td>
      <td class="mono">${eng ? `${eng.densityKgM3} kg/m³` : "—"}</td>
      <td class="mono">${eng ? `${(eng.yieldStrengthPa / 1e6).toFixed(1)} MPa` : "—"}</td>
      <td class="mono">${eng?.thermalConductivityWmK ? `${eng.thermalConductivityWmK} W/m·K` : "—"}</td>
    </tr>
  </table>

  ${mesh ? `<h2>2. Mesh Quality Audit (${esc(mesh.elementType.toUpperCase())})</h2>
  <table>
    <tr><th>Elements</th><th>Nodes</th><th>Min Scaled Jacobian</th><th>Max Aspect Ratio</th><th>Inverted Elements</th></tr>
    <tr class="mono">
      <td>${mesh.qualityStats.elementCount.toLocaleString()}</td>
      <td>${mesh.qualityStats.nodeCount.toLocaleString()}</td>
      <td>${mesh.qualityStats.minScaledJacobian.toFixed(4)}</td>
      <td>${mesh.qualityStats.maxAspectRatio.toFixed(2)}</td>
      <td>${mesh.qualityStats.invertedElementCount}</td>
    </tr>
  </table>` : ""}

  ${staticResult ? `<h2>3. Linear Static Elasticity &amp; Equilibrium Audit</h2>
  <table>
    <tr><th>Solver</th><th>DOFs</th><th>Max Von Mises</th><th>Max Displacement</th><th>Min Safety Factor</th><th>Solve Time</th></tr>
    <tr class="mono">
      <td>${esc(staticResult.solverUsed)} ${esc(staticResult.formulation??"Formulation not recorded")}</td>
      <td>${staticResult.dofCount.toLocaleString()}</td>
      <td>${(staticResult.maxVonMisesPa / 1e6).toFixed(3)} MPa</td>
      <td>${(staticResult.maxDisplacementM * 1000).toFixed(4)} mm</td>
      <td>${staticResult.minSafetyFactor.toFixed(2)}×</td>
      <td>${staticResult.solveTimeMs} ms</td>
    </tr>
  </table>
  ${eq ? `<table><tr><th>Applied F (N)</th><th>Reaction F (N)</th><th>Applied M (Nm)</th><th>Reaction M (Nm)</th></tr><tr><td>${eq.totalAppliedForceN.map(x=>x.toFixed(3)).join(", ")}</td><td>${eq.totalReactionForceN.map(x=>x.toFixed(3)).join(", ")}</td><td>${eq.totalAppliedMomentNm.map(x=>x.toFixed(3)).join(", ")}</td><td>${eq.totalReactionMomentNm.map(x=>x.toFixed(3)).join(", ")}</td></tr></table><table>
    <tr><th>Force Balance Rel. Error</th><th>Moment Balance Rel. Error</th><th>Max Stress Discontinuity</th><th>Mean Discontinuity Ratio</th></tr>
    <tr class="mono">
      <td>${(eq.forceBalanceRelError * 100).toExponential(2)}%</td>
      <td>${(eq.momentBalanceRelError * 100).toExponential(2)}%</td>
      <td>${eq.maxStressDiscontinuityPa===undefined?"Not assessed":`${(eq.maxStressDiscontinuityPa / 1e6).toFixed(3)} MPa`}</td>
      <td>${eq.meanStressDiscontinuityRatio===undefined?"Not assessed":`${(eq.meanStressDiscontinuityRatio * 100).toFixed(2)}%`}</td>
    </tr>
  </table>` : ""}` : ""}

  ${modalResult ? `<h2>4. Natural Frequencies &amp; Effective Modal Mass</h2>
  <table>
    <tr><th>Mode</th><th>Frequency (Hz)</th><th>Angular Freq (rad/s)</th><th>Effective Mass Ratio (X / Y / Z)</th></tr>
    ${modalRows}
  </table>` : ""}

  ${thermalResult ? `<h2>5. Steady-State Thermal Analysis</h2>
  <table>
    <tr><th>Min Temp</th><th>Max Temp</th><th>Max Heat Flux</th><th>Heat In / Out</th><th>Energy Balance Error</th></tr>
    <tr class="mono">
      <td>${thermalResult.minTemp.toFixed(2)} °C</td>
      <td>${thermalResult.maxTemp.toFixed(2)} °C</td>
      <td>${thermalResult.maxFluxWm2.toFixed(2)} W/m²</td>
      <td>${thermalResult.totalHeatInW.toFixed(2)} W / ${thermalResult.totalHeatOutW.toFixed(2)} W</td>
      <td>${(thermalResult.energyBalanceRelError * 100).toExponential(2)}%</td>
    </tr>
  </table>` : ""}

  ${linearization ? `<h2>6. ASME Section VIII Div. 2 Stress Linearization</h2>
  <table>
    <tr><th>Thickness</th><th>Membrane (Pm)</th><th>Bending (Pb)</th><th>Pm+Pb @ A / B</th><th>Peak @ A / B</th></tr>
    <tr class="mono">
      <td>${(linearization.thicknessM * 1000).toFixed(2)} mm</td>
      <td>${(linearization.membraneVonMisesPa / 1e6).toFixed(2)} MPa</td>
      <td>${(linearization.bendingVonMisesPa / 1e6).toFixed(2)} MPa</td>
      <td>${(linearization.membranePlusBendingAVonMisesPa / 1e6).toFixed(2)} / ${(linearization.membranePlusBendingBVonMisesPa / 1e6).toFixed(2)} MPa</td>
      <td>${(linearization.peakAVonMisesPa / 1e6).toFixed(2)} / ${(linearization.peakBVonMisesPa / 1e6).toFixed(2)} MPa</td>
    </tr>
  </table>` : ""}

  ${pinnedProbes.length > 0 ? `<h2>7. Pinned Stress Probes</h2>
  <table>
    <tr><th>Label</th><th>Element</th><th>Von Mises</th><th>Displacement</th><th>Safety Factor</th><th>Jacobian</th></tr>
    ${probeRows}
  </table>` : ""}
</body>
</html>`;
}

export function downloadEngineeringReportHtml(input: EngineeringReportInput): void {
  const html = buildEngineeringReportHtml(input);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${input.doc.name.replace(/[^A-Za-z0-9_-]+/g, "_")}_report.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
