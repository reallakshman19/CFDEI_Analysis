import type { UxmlAxisContract } from "./uxmlContracts";
export type RawPipeSourceRecord=Record<string,unknown>;
export interface PipeSourceOperatingEvidence {
  componentId:string; componentKind:string; materialId?:string; materialNumber?:number;
  outerDiameterMm?:number; wallThicknessMm?:number;
  installationTempC?:number; temperature1C?:number; temperature2C?:number; pressure1Pa?:number; pressure2Pa?:number;
  corrosionAllowanceMm?:number; fluidDensityKgM3?:number; metalDensityKgM3?:number;
  insulationThicknessMm?:number; insulationDensityKgM3?:number; insulationMassKgM?:number;
  bendRadiusMm?:number; geometryStatus?:string;
  componentDryMassKg?:number; dryMassBasis?:"EXPLICIT_KG"|"DECLARED_WEIGHT_UNIT"; dryMassConflict?:boolean;
  pressureBasis?:"ABSOLUTE_DECLARED"|"GAUGE_DECLARED"|"REFERENCE_UNSPECIFIED";
}
/** Preserved, non-interpreted UXML engineering records; distinct from mutable display graph. */
export interface PipingStructuralSource {
  version:"uxml-structural-source/1";
  originalSha256?:string;
  units:RawPipeSourceRecord; axes:UxmlAxisContract;
  components:RawPipeSourceRecord[]; anchors:RawPipeSourceRecord[]; ports:RawPipeSourceRecord[]; segments:RawPipeSourceRecord[]; supports:RawPipeSourceRecord[];
  topologyHints:RawPipeSourceRecord[]; lossContract:RawPipeSourceRecord[];
  operatingEvidence:Record<string,PipeSourceOperatingEvidence>;
}
