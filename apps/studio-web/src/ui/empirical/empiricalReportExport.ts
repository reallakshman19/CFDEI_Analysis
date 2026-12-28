import type {
  EmpiricalBenchmarkReport,
  PersistedEmpiricalState,
} from "@g3d/core-contracts";
import { EMPIRICAL_METHODS } from "./empiricalFieldDefs";

function escHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function downloadBlob(filename: string, mime: string, text: string): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function exportEmpiricalJsonFile(state: PersistedEmpiricalState): void {
  downloadBlob(
    `ei_empirical_report_${new Date().toISOString().slice(0, 10)}.json`,
    "application/json",
    JSON.stringify(state, null, 2)
  );
}

export function exportEmpiricalHtmlFile(
  state: PersistedEmpiricalState,
  batchReport: EmpiricalBenchmarkReport | null
): void {
  const sections = EMPIRICAL_METHODS.map((m) => {
    const inp = state.inputsByMethod[m.id] ?? {};
    const res = state.resultsByMethod?.[m.id];
    const valRows = res
      ? Object.entries(res.values)
          .map(([k, v]) => `<tr><td>${escHtml(k)}</td><td>${escHtml(String(v))}</td></tr>`)
          .join("")
      : "";
    return `<section>
      <h2>${escHtml(m.title)} <small>(${escHtml(m.standardRef)})</small></h2>
      <p><strong>Status:</strong> ${escHtml(res?.domainStatus ?? "N/A")} · <strong>Band:</strong> ${escHtml(res?.band ?? "N/A")} · <strong>LOF:</strong> ${res?.lof !== null && res?.lof !== undefined ? res.lof.toFixed(4) : "null"}</p>
      <details><summary>Inputs</summary><pre>${escHtml(JSON.stringify(inp, null, 2))}</pre></details>
      <table><thead><tr><th>Quantity</th><th>Value</th></tr></thead><tbody>${valRows}</tbody></table>
      ${res?.warnings.length ? `<ul>${res.warnings.map((w) => `<li>${escHtml(w)}</li>`).join("")}</ul>` : ""}
    </section>`;
  }).join("\n");

  const batchHtml = batchReport
    ? `<section><h2>Reference Suite (${batchReport.passedCases}/${batchReport.totalCases} Passed)</h2>
      <table><thead><tr><th>ID</th><th>Method</th><th>Metric</th><th>Expected</th><th>Actual</th><th>Status</th></tr></thead>
      <tbody>${batchReport.rows.map((r) => `<tr><td>${escHtml(r.id)}</td><td>${escHtml(r.method)}</td><td>${escHtml(r.metric)}</td><td>${escHtml(String(r.expected))}</td><td>${escHtml(String(r.actual ?? "—"))}</td><td>${escHtml(r.status)}</td></tr>`).join("")}</tbody></table></section>`
    : "";

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>EI AVIFF &amp; Piping Empirical Calculation Note</title>
<style>body{font-family:system-ui,sans-serif;max-width:960px;margin:2rem auto;padding:0 1rem;color:#0f172a}
h1{border-bottom:2px solid #4f46e5;padding-bottom:.5rem}section{margin:1.5rem 0;border:1px solid #cbd5e1;padding:1rem;border-radius:6px}
table{width:100%;border-collapse:collapse;font-family:monospace;font-size:.85rem}th,td{border:1px solid #e2e8f0;padding:4px 8px;text-align:left}
pre{background:#f8fafc;padding:.5rem;overflow:auto;font-size:.8rem}</style></head>
<body><h1>EI AVIFF &amp; Piping Empirical Calculation Note</h1>
<p>Generated: ${escHtml(new Date().toISOString())} · Active Method: ${escHtml(state.activeMethod)} · Authoritative Empirical Baseline</p>
${sections}${batchHtml}</body></html>`;

  downloadBlob(`ei_empirical_note_${new Date().toISOString().slice(0, 10)}.html`, "text/html", html);
}
