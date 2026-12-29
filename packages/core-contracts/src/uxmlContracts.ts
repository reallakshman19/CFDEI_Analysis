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

export interface UxmlSourceProjection {
  schemaVersion: string; profile: string; componentCount: number; anchorCount: number;
  portCount: number; segmentCount: number; supportCount: number;
}

export interface UxmlDocumentMeta {
  /** Original source inventory, distinct from current screening graph export. */
  sourceProjection?: UxmlSourceProjection;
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
