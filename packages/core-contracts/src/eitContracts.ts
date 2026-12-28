import type { EmpiricalFieldMap, EmpiricalMethodId } from "./empiricalContracts";
import type { PipingNetworkSpec } from "./pipingContracts";

export interface EitLineBenchmarkCase {
  rid: string;
  pnid: string;
  label: string;
  desc: string;
  pipeNb: string;
  pipeSch: string;
  odMm: number;
  wallMm: number;
  spanM: number;
  streamDesc: string;
  phase: "gas" | "liquid" | "multiphase";
  massFlowKgHr: number;
  massFlowKgS: number;
  densityKgM3: number;
  viscosityPaS: number;
  velocityMs: number;
  pressureBar: number;
  tempC: number;
  speedOfSoundMs: number;
  molecularWeight: number;
  gamma: number;
  vfFactor?: number;
  modules: string[];
  /** Reference LOF / PWL values stored inside the .eit file */
  refFit?: number;
  refFip?: number;
  refSbc?: number;
  refAiv?: number;
  refPwlDb?: number;
  refThw?: number;
  refTra?: number;
  refMex?: number;
  refMaxLof?: number;
  traValveTag?: string;
  traDeviceType?: string;
  traUpstreamPBar?: number;
  traDownstreamPBar?: number;
  traVaporPBar?: number;
  /** Ready-to-run Empirical module payloads reconstructed from .eit fields */
  empiricalInputs: Partial<Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalFieldMap>>;
}

export interface EitProjectData {
  title: string;
  version: number;
  network: PipingNetworkSpec;
  lines: EitLineBenchmarkCase[];
}
