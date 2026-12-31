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
