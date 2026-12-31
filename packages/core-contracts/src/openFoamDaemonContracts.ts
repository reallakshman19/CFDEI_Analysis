export type OpenFoamJobStage =
  | "queued"
  | "extracting"
  | "blockMesh"
  | "snappyHexMesh"
  | "checkMesh"
  | "decomposePar"
  | "solving"
  | "reconstructPar"
  | "postProcess"
  | "completed"
  | "cancelled"
  | "failed";

export interface OpenFoamDaemonHealth {
  ok: boolean;
  daemonVersion: string;
  platform: string;
  cpuCount: number;
  openFoamDetected: boolean;
  openFoamVersion: string;
  openFoamBashrc: string | null;
  mockMode: boolean;
  activeJobs: number;
}

export interface OpenFoamResidualPoint {
  timeStep: number;
  ux?: number;
  uy?: number;
  uz?: number;
  p?: number;
  k?: number;
  omega?: number;
  epsilon?: number;
  t?: number;
  alphaWater?: number;
  enthalpy?: number;
}

export interface OpenFoamProbePoint {
  timeS: number;
  // Legacy Pa names carry native field numbers in daemon events. Inspect rawUnit before use.
  rawUnit?: "Pa"|"m²/s²"|"unverified";
  field?: "p"|"p_rgh";
  iteration?: boolean;
  pressuresPa?: number[];
  locationsM?: number[][];
  identity?: "column-only" | "declared" | "matched";
  probe0Pa: number;
  probe1Pa?: number;
  forceMagN?: number;
}

export interface OpenFoamForcePoint {
  timeStep: number;
  cd: number;
  cl: number;
  cmPitch?: number;
}

export interface OpenFoamCheckMeshAudit {
  cells: number;
  points: number;
  faces: number;
  maxNonOrthoDeg: number;
  avgNonOrthoDeg: number;
  maxSkewness: number;
  maxAspectRatio: number;
  passed: boolean;
}

export interface OpenFoamVtkSlicePayload {
  pointCount: number;
  triangleCount: number;
  /** Interleaved [x, y, z, ...] in meters */
  positionsF32: Float32Array;
  /** Triangle indices into positions */
  indicesU32: Uint32Array;
  /** Per-point velocity magnitude |U| (m/s) */
  speedMsF32: Float32Array;
  /** Per-point kinematic pressure p (m^2/s^2) */
  pressureF32: Float32Array;
  boundsMin: [number, number, number];
  boundsMax: [number, number, number];
  maxSpeedMs: number;
  minPressure: number;
  maxPressure: number;
}

export interface OpenFoamJobSubmitOptions {
  caseName: string;
  solver: string;
  numProcs?: number;
  mockMode?: boolean;
}

export interface OpenFoamJobHandle {
  jobId: string;
  caseName: string;
  stage: OpenFoamJobStage;
  mode?:"mock"|"real";
  caseSha256?:string;
}

export type OpenFoamStreamEvent =
  | { type: "stage"; stage: OpenFoamJobStage; detail?: string }
  | { type: "log"; line: string }
  | { type: "residual"; point: OpenFoamResidualPoint }
  | { type: "force"; point: OpenFoamForcePoint }
  | { type: "probe"; point: OpenFoamProbePoint }
  | { type: "checkMesh"; audit: OpenFoamCheckMeshAudit }
  | { type: "done"; stage: OpenFoamJobStage; hasSlice: boolean }
  | { type: "error"; message: string };

export interface OpenFoamDaemonPort {
  getBaseUrl(): string;
  setBaseUrl(url: string): void;
  setToken(token:string):void;
  fetchSolvedArchive(jobId:string):Promise<Blob>;
  checkHealth(): Promise<OpenFoamDaemonHealth>;
  submitCaseTar(tarBytes: Uint8Array, options: OpenFoamJobSubmitOptions): Promise<OpenFoamJobHandle>;
  streamJob(
    jobId: string,
    onEvent: (ev: OpenFoamStreamEvent) => void,
    signal?: AbortSignal
  ): Promise<void>;
  cancelJob(jobId: string): Promise<void>;
  fetchSliceVtk(jobId: string): Promise<OpenFoamVtkSlicePayload | null>;
  getSolvedArchiveUrl(jobId: string): string;
}
