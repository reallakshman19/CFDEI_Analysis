import type {
  EmpiricalFieldMap,
  EmpiricalFieldProvenance,
  EmpiricalResult,
  EmpiricalTemplateRecord,
  EmpiricalWorkspaceTabId,
  PersistedEmpiricalState,
} from "@g3d/core-contracts";
import { WORKSPACE_CATALOG } from "./empiricalWorkspaceCatalog";

function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportEmpiricalJsonFile(state: PersistedEmpiricalState, extra?: Record<string, unknown>): void {
  const stamp = new Date().toISOString().slice(0, 10);
  const payload = extra ? { ...state, exportAudit: extra } : state;
  downloadText(`cfdei_ei_empirical_${stamp}.json`, JSON.stringify(payload, null, 2), "application/json");
}

export function exportTemplateJsonFile(tpl: EmpiricalTemplateRecord, stale: boolean, staleReason: string): void {
  const payload = {
    ...tpl,
    latestSnapshot: tpl.latestSnapshot ? { ...tpl.latestSnapshot, stale } : null,
    exportAudit: { stale, staleReason, exportedIso: new Date().toISOString() },
  };
  const slug = tpl.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || tpl.method;
  downloadText(`cfdei_template_${slug}.json`, JSON.stringify(payload, null, 2), "application/json");
}

export function exportMarkdownReceiptFile(
  tab: Exclude<EmpiricalWorkspaceTabId, "benchmarks">,
  inputs: EmpiricalFieldMap,
  provenance: Record<string, EmpiricalFieldProvenance>,
  result: EmpiricalResult | null,
  stale: boolean,
  staleReason: string,
  revision: number,
  inputDigest: string
): void {
  const meta = WORKSPACE_CATALOG[tab];
  const lines = [
    `# CFDEI Engineering Receipt — ${meta.label}`,
    "",
    `- **Standard / Edition**: ${meta.standardRef} (${meta.edition})`,
    `- **Screening Tier**: ${meta.screeningTier}`,
    `- **Status**: ${stale ? `STALE (${staleReason})` : `SIGNED Rev ${revision}`}`,
    `- **Input Digest**: \`${inputDigest}\``,
    `- **Exported**: ${new Date().toISOString()}`,
    "",
    "## Inputs & Provenance",
    "| Key | Value | Source | Detail |",
    "|---|---|---|---|",
    ...Object.entries(inputs).map(([k, v]) => `| \`${k}\` | ${v} | ${provenance[k]?.source ?? "user"} | ${provenance[k]?.detail ?? ""} |`),
    "",
    "## Evaluated Output",
    result
      ? `- **Domain**: ${result.domainStatus} | **Band**: ${result.band} | **LOF**: ${result.lof ?? "HELD"}`
      : "- **Not run yet**",
    ...(result?.warnings?.length ? ["", "### Warnings / Disclosures", ...result.warnings.map((w) => `- ${w}`)] : []),
    ...(result ? ["", "| Quantity | Value |", "|---|---|", ...Object.entries(result.values).map(([k, v]) => `| \`${k}\` | ${v} |`)] : []),
  ];
  downloadText(`cfdei_receipt_${tab}_rev${revision}.md`, lines.join("\n"), "text/markdown");
}

export function exportEmpiricalHtmlFile(
  methodLabel: string,
  basisNote: string,
  inputs: EmpiricalFieldMap,
  result?: EmpiricalResult,
  audit?: { stale?: boolean; staleReason?: string; revision?: number; digest?: string }
): void {
  const stamp = new Date().toISOString();
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inRows = Object.entries(inputs).map(([k, v]) => `<tr><td><code>${esc(k)}</code></td><td>${esc(String(v))}</td></tr>`).join("");
  const outRows = result ? Object.entries(result.values).map(([k, v]) => `<tr><td><code>${esc(k)}</code></td><td>${esc(String(v ?? "null"))}</td></tr>`).join("") : "";
  const warnRows = result?.warnings.map((w) => `<li>${esc(w)}</li>`).join("") ?? "";
  const staleHtml = audit?.stale
    ? `<p style="background:#78350f;color:#fef3c7;padding:8px 12px;border-radius:6px"><strong>STALE RESULT:</strong> ${esc(audit.staleReason ?? "Inputs changed since calculation")}</p>`
    : "";
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>CFDEI EI Screening — ${esc(methodLabel)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:920px;margin:28px auto;padding:0 16px;color:#0f172a}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #cbd5e1;padding:6px 10px;text-align:left;font-size:13px}th{background:#f1f5f9}.badge{display:inline-block;padding:3px 8px;border-radius:4px;background:#0284c7;color:#fff;font-size:12px}</style></head><body>
<h1>EI / Fluid-Structure Empirical Screening Receipt</h1>
<p><strong>Method:</strong> ${esc(methodLabel)} · <strong>Basis:</strong> ${esc(basisNote)} · <strong>Rev:</strong> ${audit?.revision ?? 1} · <strong>Generated:</strong> ${esc(stamp)}</p>
${staleHtml}
${result ? `<p><span class="badge">${esc(result.band)} · ${esc(result.domainStatus)}</span> &nbsp; <strong>Governing LOF:</strong> ${result.lof !== null ? result.lof.toFixed(4) : "—"}</p>` : ""}
${warnRows ? `<h3>Disclosures & Warnings</h3><ul>${warnRows}</ul>` : ""}
<h2>Inputs</h2><table><thead><tr><th>Field</th><th>Value</th></tr></thead><tbody>${inRows}</tbody></table>
${outRows ? `<h2>Calculated Outputs</h2><table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody>${outRows}</tbody></table>` : ""}
</body></html>`;
  downloadText(`cfdei_ei_report_${stamp.slice(0, 10)}.html`, html, "text/html");
}
