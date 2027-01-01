import type { PipingNetworkSpec } from "./pipingContracts";

export interface UxmlDiagnostic {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
  recordId?: string;
}

export interface UxmlAxisContract {
  version: string;
  storedUp: string;
  storedUnit: string;
  sourceFormat?: string;
}

export interface UxmlDocumentMeta {
  schemaVersion: string;
  profile: string;
  modelId: string;
  purpose: string;
  axes: UxmlAxisContract;
  exportLocks: string[];
  diagnostics: UxmlDiagnostic[];
  componentCount: number;
  anchorCount: number;
  portCount: number;
  segmentCount: number;
  supportCount: number;
  visualElbowCount: number;
  unresolvedSupportCount: number;
}

export interface UxmlParseResult {
  dialect: "uxml-topology-v1" | "piping-system-xml";
  network: PipingNetworkSpec;
  meta: UxmlDocumentMeta;
}

/** A PipingTools source model may have no fluid definition. Preserve its geometry
 * and explicit zero values; do not display an EI screening pass for absent data. */
export function hasUnresolvedPtsScreening(net: PipingNetworkSpec): boolean {
  return !!net.uxmlMeta?.diagnostics.some(d=>d.code==="PIPETOOLS_SCREENING_INPUTS_UNRESOLVED") &&
    net.segments.some(s=>s.fluidPhase==="unknown" || !Number.isFinite(s.fluidDensityKgM3) || s.fluidDensityKgM3<=0 ||
      !Number.isFinite(s.fluidVelocityMs) || s.fluidVelocityMs<0 || !Number.isFinite(s.speedOfSoundMs) || s.speedOfSoundMs<=0 ||
      !Number.isFinite(s.operatingPressurePa) || s.operatingPressurePa<0);
}
