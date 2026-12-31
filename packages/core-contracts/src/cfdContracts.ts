import type { MeshBufferPayload } from "./basePayloads";
import type { Vec3 } from "./math3d";

export type OpenFoamSolverKind =
  | "simpleFoam"
  | "pimpleFoam"
  | "buoyantBoussinesqSimpleFoam"
  | "rhoPimpleFoam"
  | "interFoam"
  | "interPhaseChangeFoam";

export type OpenFoamTurbulenceModel =
  | "laminar"
  | "kOmegaSST"
  | "kEpsilon"
  | "dynamicKEqn"
  | "kOmegaSSTDDES"
  | "SpalartAllmarasDDES";

export type OpenFoamDomainMode =
  | "external_tunnel"
  | "internal_pipe_bend"
  | "internal_deadleg_tee"
  | "laminar_channel"
  | "laminar_round_pipe"
  | "vof_plug_control"
  | "stratified_slug_control"
  | "cavitation_venturi";

export interface OpenFoamCaseSpec {
  /** Three internal pressure planes, ordered in the installed solver frame. */
  pressurePlanesM?: number[];
  inletRampS?: number;
  caseName: string;
  solver: OpenFoamSolverKind;
  turbulence: OpenFoamTurbulenceModel;
  /** CFD geometry topology: external bluff-body tunnel, internal 90 deg pipe bend, or closed dead-leg tee. */
  domainMode?: OpenFoamDomainMode;
  channelKind?:"couette"|"poiseuille"|"couette_startup";
  /** Fixed transient step (seconds) for explicit startup Couette only. */
  channelTimeStepS?:number;
  channelLengthM?:number;
  channelGapM?:number;
  channelNx?:number;
  channelNy?:number;
  cavitationVenturi?:{regime:"bubbly"|"reentrant"|"liquid";sectionCells:number;radialCells:number;axialCells:number;durationS:number;maxDtS:number;vapourPressurePa:number;pressureHistoryIntervalS?:number;alphaNumericalMode?:"SCALED_DEFAULT"|"RAW_L1_LIMITER8"};
  vofPlugControl?:{lengthM:number;widthM:number;nx:number;crossCells:number;startM:number;endM:number;dtS:number;gasDensityKgM3:number;gasNuM2s:number};
  stratifiedSlugControl?:{sourceCase?:"MOHMMED_81D_MIDDLE";lengthM:number;diameterM:number;axialCells:number;sectionCells:number;radialCells:number;superficialLiquidMs:number;superficialGasMs:number;gasDensityKgM3:number;gasNuM2s:number;surfaceTensionNm:number;durationS:number;maxDtS:number;perturbationMs:number};
  inletVelocityMs: Vec3;
  kinematicViscosityM2s: number;
  fluidDensityKgM3: number;
  /** Main pipe inner diameter (mm) for internal bend/tee domains. */
  pipeIdMm?: number;
  /** Closed side-branch inner diameter (mm) for internal_deadleg_tee. */
  branchIdMm?: number;
  /** Closed side-branch stub depth L (m) for internal_deadleg_tee. */
  deadLegLengthM?: number;
  /** Bend centerline radius ratio R / D_id for internal_pipe_bend (default 1.5). */
  bendRadiusRatio?: number;
  /** Explicit body-fitted structured O-grid for the parametric 90-degree elbow; snappy remains default. */
  internalMeshMethod?: "snappy"|"body_fitted_elbow";
  bodyFitSectionCells?: number;
  bodyFitRadialCells?: number;
  /** Opt-in physical SI boundary forces for incompressible body-fit elbow. */
  recordPhysicalBoundaryForces?: boolean;
  forceTimeStepS?: number;
  /** Optional explicit transient wall-field write stride; aggregate references remain every time step. */
  forceFieldWriteIntervalSteps?: number;
  /** Speed of sound (m/s) for acoustic quarter-wave target metadata. */
  speedOfSoundMs?: number;
  /** Reference analytical target (Hz) from Becht/EI dead-leg 0.4d quarter-wave correlation. */
  analyticalQuarterWaveHz?: number;
  /** Reference analytical target (N) from Belfroid multiphase slugging. */
  belfroidReferenceFRmsN?: number;
  ambientTempK?: number;
  obstacleTempK?: number;
  thermalExpansionBeta?: number;
  prandtlNumber?: number;
  /** Surface tension sigma (N/m) for VOF interFoam multiphase slugging */
  surfaceTensionNm?: number;
  /** Operating pressure (barg) for VOF >40 barg validity advisory and compressible p0 */
  operatingPressureBarg?: number;
  /** Gas molecular weight (kg/kmol) for rhoPimpleFoam thermophysicalProperties */
  gasMolarWeightKgKmol?: number;
  /** Specific heat ratio gamma = Cp/Cv for compressible NSCBC waveTransmissive outlet */
  gamma?: number;
  /** Wind-tunnel domain multipliers relative to body bounding box diagonal */
  upstreamFactor?: number;
  downstreamFactor?: number;
  lateralFactor?: number;
  baseCellCountX?: number;
  snappyRefinementLevel?: 1 | 2 | 3;
  boundaryLayerCount?: number;
  maxIterations?: number;
  enableWakeRefinement?: boolean;
  wakeRefinementLevel?: 1 | 2 | 3;
  featureAngleDeg?: number;
  expansionRatio?: number;
}

export interface OpenFoamCaseFile {
  path: string;
  content: string;
}

export interface OpenFoamCaseBundle {
  caseName: string;
  stlFilename: string;
  reynoldsNumber: number;
  cellEstimate: number;
  domainMin: Vec3;
  domainMax: Vec3;
  files: OpenFoamCaseFile[];
}

export interface CfdExporterPort {
  generateOpenFoamCase(spec: OpenFoamCaseSpec, mesh?: MeshBufferPayload): OpenFoamCaseBundle;
  packOpenFoamTar(bundle: OpenFoamCaseBundle): Uint8Array;
}

export type LbmObstaclePreset = "cylinder" | "box" | "heatsink_fins" | "active_cad" | "periodic_channel";
export type LbmFieldView = "velocity" | "vorticity" | "pressure" | "temperature";

export interface LbmPreviewSpec {
  nx: number;
  ny: number;
  nz: number;
  inletVelocityMs: number;
  kinematicViscosityM2s: number;
  characteristicLengthM: number;
  obstaclePreset: LbmObstaclePreset;
  smagorinskyCs: number;
  thermalEnabled: boolean;
  ambientTempC: number;
  obstacleTempC: number;
}

export interface LbmSliceFrame {
  width: number;
  height: number;
  step: number;
  backend: "webgpu" | "cpu-f32";
  stable: boolean;
  reynoldsNumber: number;
  effectiveReynoldsNumber:number;
  latticeViscosity:number;
  latticeDxM:number;
  physicalTimeS:number;
  actualMaxMach:number;
  inletMassFluxLattice:number;
  outletMassFluxLattice:number;
  fluxMismatchPct:number;
  totalFluidMassLattice:number;
  massDriftPct:number;
  channelMeanVelocityMs?:number;
  channelAnalyticMeanMs?:number;
  channelProfileRmsPct?:number;
  channelPressureGradientPaPerMAtUnitDensity?:number;
  authority:string;
  machLattice: number;
  dragCoeffCd: number;
  liftCoeffCl: number;
  maxSpeedMs: number;
  avgOutletTempC: number;
  /** Mid-plane Z=nz/2 arrays of length width*height */
  speedMs: Float32Array;
  pressureCoeff: Float32Array;
  vorticity: Float32Array;
  temperatureC: Float32Array;
  solidMask: Uint8Array;
}

export interface LbmSolverPort {
  readonly backendKind: "webgpu" | "cpu-f32";
  init(): Promise<void>;
  reset(spec: LbmPreviewSpec, customMesh?: MeshBufferPayload): void;
  step(iterations: number): LbmSliceFrame;
  readMidplaneSlice(): LbmSliceFrame;
  dispose(): void;
}
