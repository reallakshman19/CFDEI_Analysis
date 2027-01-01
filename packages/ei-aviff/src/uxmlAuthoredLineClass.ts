import type { PipingNetworkSpec } from "@g3d/core-contracts";
import { rec, type ParsedUxmlDocument, type extractDiagnostics } from "./uxmlModel";

type Diagnostics = ReturnType<typeof extractDiagnostics>;
/** Only CFDEI's own explicit line class is authoritative; no grade is inferred from a name. */
export function readAuthoredLineClass(doc: ParsedUxmlDocument, diagnostics: Diagnostics): Pick<PipingNetworkSpec, "lineClass"> {
  if (doc.adapter.schema !== "CFDEI-piping-authoring/1" || doc.header.cfdeiLineClass === undefined) return {};
  const raw = rec(doc.header.cfdeiLineClass);
  const valid = typeof raw.nps === "string" && typeof raw.schedule === "string"
    && (raw.grade === undefined || typeof raw.grade === "string")
    && (raw.tempC === undefined || typeof raw.tempC === "number" && Number.isFinite(raw.tempC))
    && (raw.designPressureBar === undefined || typeof raw.designPressureBar === "number" && Number.isFinite(raw.designPressureBar))
    && (raw.ratingClass === undefined || [150, 300, 600, 900].includes(Number(raw.ratingClass)) && typeof raw.ratingClass === "number");
  if (!valid) {
    diagnostics.push({ severity: "warning", code: "INVALID_AUTHORED_LINE_CLASS", message: "Explicit CFDEI line class is invalid; original source retained for review." });
    return {};
  }
  return { lineClass: {
    nps: raw.nps as string, schedule: raw.schedule as string,
    ...(typeof raw.grade === "string" ? { grade: raw.grade } : {}),
    ...(typeof raw.tempC === "number" ? { tempC: raw.tempC } : {}),
    ...(typeof raw.designPressureBar === "number" ? { designPressureBar: raw.designPressureBar } : {}),
    ...(typeof raw.ratingClass === "number" ? { ratingClass: raw.ratingClass as 150 | 300 | 600 | 900 } : {}),
  } };
}
