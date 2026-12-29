import type { PipingNetworkSpec, PipingScreeningReport } from "@g3d/core-contracts";

function esc(v: string | number): string {
  return String(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function buildEiScreeningCsv(spec: PipingNetworkSpec, report: PipingScreeningReport): string {
  const rows = [
    "EntityKind,ID,Label,Mechanism,LOF,Band,Metric1,Metric2,Recommendation",
  ];
  for (const seg of spec.segments) {
    const r = report.segmentResults[seg.id];
    if (!r) continue;
    rows.push([
      "SEGMENT", seg.id, `"${seg.label.replace(/"/g, '""')}"`, "FIT",
      r.fitLof?.toFixed(3) ?? "NOT ASSESSED", `${r.fitBand.toUpperCase()} (${r.fitStatus.toUpperCase()})`,
      `rho*v^2=${r.kineticEnergyPa}Pa`, `Fv=${r.fvParameter}Pa`,
      `"${(r.notes[0] ?? "Acceptable").replace(/"/g, '""')}"`,
    ].join(","));
  }
  for (const node of spec.nodes) {
    const r = report.nodeResults[node.id];
    if (!r) continue;
    rows.push([
      "NODE", node.id, `"${node.label.replace(/"/g, '""')}"`, r.governingMechanism,
      r.governingLof.toFixed(3), r.governingBand.toUpperCase(),
      `AIV_PWL=${r.aivPwlDb}dB`, r.sbcNaturalFreqHz ? `SBC_fn=${r.sbcNaturalFreqHz}Hz` : r.deadLegStrouhal ? `DL_St=${r.deadLegStrouhal}` : "—",
      `"${(r.recommendations[0] ?? "Acceptable").replace(/"/g, '""')}"`,
    ].join(","));
    if(node.acousticSource && r.aivSourceStatus) rows.push(["NODE",node.id,`"${node.label.replace(/"/g,'""')}"`,"AIV gas source PWL",r.aivSourcePwlDb?.toFixed(6)??"NOT ASSESSED",r.aivSourceStatus.toUpperCase(),"dB re 1e-12 W","Carucci-Mueller",`"${(r.aivSourceNote??"Source power only; no fatigue qualification").replace(/"/g,'""')}"`].join(","));
    for(const [method,value,status] of [["Liquid cavitation diagnostic",r.cavitationLof,r.cavitationStatus],["SBC",r.sbcLof,r.sbcStatus],["EI T4.2 thermowell",r.twLof,r.twStatus]] as const) if(status) rows.push(["NODE",node.id,`"${node.label.replace(/"/g,'""')}"`,method,value?.toFixed(6)??"NOT ASSESSED",status.toUpperCase(),"-","-","Method-specific screening"].join(","));
    if (node.deadLeg) {
      rows.push(["NODE",node.id,`"${node.label.replace(/"/g,'""')}"`,"FIP EI 2008 T2.6",r.deadLegT26Status === "assessed" ? r.deadLegT26Lof?.toFixed(6) ?? "NOT ASSESSED" : "NOT ASSESSED",r.deadLegT26Status?.toUpperCase() ?? "HELD",`fe/fa=${r.deadLegT26Ratio ?? "-"}`,"Raw source dimensions",`"${(r.deadLegT26Reason ?? "EI 2008 method; not v5 equivalence").replace(/"/g,'""')}"`].join(","));
      rows.push(["NODE",node.id,`"${node.label.replace(/"/g,'""')}"`,"Quarter-wave diagnostic",r.deadLegQwLof?.toFixed(6) ?? "NOT ASSESSED","DIAGNOSTIC",`f1=${r.deadLegFreqHz ?? "-"}Hz`,`St=${r.deadLegStrouhal ?? "-"}`,"Separate from EI T2.6"].join(","));
    }
  }
  return `${rows.join("\r\n")}\r\n`;
}

export function buildEiScreeningReportHtml(spec: PipingNetworkSpec, report: PipingScreeningReport): string {
  const segRows = spec.segments.map((s) => {
    const r = report.segmentResults[s.id];
    return `<tr><td>${esc(s.label)}</td><td>${esc(s.npsLabel)} Sch ${esc(s.schedule)}</td><td>${esc(s.fluidPhase)}</td>` +
      `<td class="mono">${r?.kineticEnergyPa.toFixed(0)} Pa</td><td class="mono">${r?.fitLof?.toFixed(3) ?? "NOT ASSESSED"}</td>` +
      `<td class="band-${r?.fitBand}">${`${r?.fitBand.toUpperCase()} (${r?.fitStatus.toUpperCase()})`}</td></tr>`;
  }).join("");

  const nodeRows = spec.nodes.map((n) => {
    const r = report.nodeResults[n.id];
    return `<tr><td>${esc(n.label)}</td><td>${esc(n.kind)}</td><td class="mono">${r?.aivPwlDb.toFixed(1)} / ${r?.aivLimitDb.toFixed(1)} dB</td>` +
      `<td class="mono">${r?.governingMechanism}</td><td class="mono">${r?.governingLof.toFixed(3)}</td>` +
      `<td class="band-${r?.governingBand}">${r?.governingBand.toUpperCase()}</td><td>${esc(r?.recommendations[0] ?? "No recommendation")}${n.deadLeg ? `<br>EI T2.6: ${r?.deadLegT26Status === "assessed" ? r.deadLegT26Lof?.toFixed(3) : "NOT ASSESSED"}; quarter-wave diagnostic: ${r?.deadLegQwLof?.toFixed(3) ?? "NOT ASSESSED"}` : ""}</td></tr>`;
  }).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>EI AVIFF Stage 1 Screening Report — ${esc(spec.name)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 28px; line-height: 1.45; }
  h1 { font-size: 20px; margin: 0 0 6px; }
  h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em; color: #334155; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-top: 22px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #f1f5f9; }
  .mono { font-family: ui-monospace, monospace; }
  .band-high { background: #fee2e2; color: #991b1b; font-weight: 700; }
  .band-medium { background: #fef3c7; color: #92400e; font-weight: 700; }
  .band-low { background: #d1fae5; color: #065f46; font-weight: 600; }
</style>
</head>
<body>
  <h1>EI AVIFF Stage 1 Piping Vibration Screening Report</h1>
  <p>Network: <strong>${esc(spec.name)}</strong> · Governing LOF: <strong class="mono">${report.maxLof.toFixed(3)} (${report.governingMechanism})</strong> · High Risk Items: <strong>${report.highRiskCount}</strong> · Medium Risk Items: <strong>${report.mediumRiskCount}</strong></p>
  <h2>1. Flow-Induced Turbulence (FIT) — Pipe Segments</h2>
  <table><tr><th>Segment</th><th>Size</th><th>Phase</th><th>Kinetic Energy</th><th>FIT LOF</th><th>Band</th></tr>${segRows}</table>
  <h2>2. AIV / Cavitation / Dead-Leg (HFAE) / SBC — Nodes &amp; Discontinuities</h2>
  <table><tr><th>Node</th><th>Kind</th><th>AIV P_WL / Limit</th><th>Gov. Mech</th><th>LOF</th><th>Band</th><th>Action</th></tr>${nodeRows}</table>
</body>
</html>`;
}

export function triggerTextDownload(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
