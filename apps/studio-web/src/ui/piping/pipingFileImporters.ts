import type { EitProjectData, PipingNetworkSpec, PipingScreeningPort, UxmlParseResult } from "@g3d/core-contracts";
import { triggerTextDownload } from "../eiReportExporter";

export type PipingImportOutcome =
  | { kind: "eit"; project: EitProjectData }
  | { kind: "uxml"; result: UxmlParseResult; net: PipingNetworkSpec; label: string }
  | { kind: "piping"; net: PipingNetworkSpec; label: string };

export async function parsePipingImportFile(
  file: File,
  pipingEngine?: PipingScreeningPort
): Promise<PipingImportOutcome | null> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".eit")) {
    if (!pipingEngine?.parseEit) {
      throw new Error("EIT parser not initialized.");
    }
    const project = pipingEngine.parseEit(await file.text(), file.name.replace(/\.eit$/i, ""));
    return { kind: "eit", project };
  }
  if (lower.endsWith(".uxml") || lower.endsWith(".xml")) {
    if (!pipingEngine?.parseUxml) {
      throw new Error("UXML parser not initialized.");
    }
    const bytes=await file.arrayBuffer();
    const result = pipingEngine.parseUxml(new TextDecoder("utf-8",{ignoreBOM:true}).decode(bytes), file.name);
    if(result.network.structuralSource && globalThis.crypto?.subtle){
      const digest=await crypto.subtle.digest("SHA-256",bytes);
      result.network.structuralSource.originalSha256=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
    }
    return {
      kind: "uxml",
      result,
      net: result.network,
      label: `Imported UXML: ${result.network.name} (${result.meta.componentCount} components)`,
    };
  }
  if (lower.endsWith(".json")) {
    const parsed = JSON.parse(await file.text()) as PipingNetworkSpec;
    if (Array.isArray(parsed?.nodes) && Array.isArray(parsed?.segments)) {
      return { kind: "piping", net: parsed, label: `Imported piping JSON: ${parsed.name}` };
    }
  }
  if (lower.endsWith(".pcf") && pipingEngine) {
    const net = pipingEngine.parsePcf(await file.text(), file.name.replace(/\.pcf$/i, ""));
    return { kind: "piping", net, label: `Imported PCF: ${net.name}` };
  }
  return null;
}

export async function importPipingDropFile(
  file: File,
  pipingEngine: PipingScreeningPort | undefined,
  onEnsurePorts: (() => Promise<{ pipingEngine?: PipingScreeningPort }>) | undefined
): Promise<{ net: PipingNetworkSpec; eit?: EitProjectData; commitLabel: string; statusMsg: string } | null> {
  const lower = file.name.toLowerCase();
  const needsPort = lower.endsWith(".pcf") || lower.endsWith(".eit") || lower.endsWith(".uxml") || lower.endsWith(".xml");
  const pe = pipingEngine ?? (needsPort ? (await onEnsurePorts?.())?.pipingEngine : undefined);
  const outcome = await parsePipingImportFile(file, pe);
  if (!outcome) return null;
  if (outcome.kind === "eit") {
    return {
      net: outcome.project.network,
      eit: outcome.project,
      commitLabel: `Import EIT ${outcome.project.network.name}`,
      statusMsg: `Imported EIT: ${outcome.project.title} (${outcome.project.lines.length} lines)`,
    };
  }
  if (outcome.kind === "uxml") {
    const m = outcome.result.meta;
    return {
      net: outcome.net,
      commitLabel: outcome.label,
      statusMsg: `Imported UXML: ${outcome.net.name} (${m.componentCount} comps, ${m.diagnostics.length} diags)`,
    };
  }
  return { net: outcome.net, commitLabel: outcome.label, statusMsg: outcome.label };
}

export function exportPipingUxmlDownload(net: PipingNetworkSpec, pipingEngine?: PipingScreeningPort): string {
  if (!pipingEngine?.exportUxml) return "UXML exporter not initialized.";
  const xml = pipingEngine.exportUxml(net);
  triggerTextDownload(`${net.id}.uxml`, xml, "application/xml;charset=utf-8");
  if(net.structuralSource) return net.sourceXml
    ? "Exported original topology + reviewed source gaps. Display-only edits stay in the native project."
    : "Legacy source records exported. Original XML metadata unavailable. Verify against the original.";
  return `Exported ${net.id}.uxml (${net.segments.length} spans)`;
}
