import type {
  AcousticNetworkPort,
  CfdExporterPort,
  ContactMpcPort,
  DynamicsCheckPort,
  EmpiricalCalculatorPort,
  FluidDynamicsPort,
  LbmSolverPort,
  OpenFoamDaemonPort,
  PipeStressPort,
  PipingScreeningPort,
  PlasticityPort,
  ShellPsdPort,
  SurgeNetworkPort,
  TeeSubmodelPort,
} from "@g3d/core-contracts";

export interface EngineeringPortBundle {
  pipingEngine: PipingScreeningPort;
  empiricalEngine: EmpiricalCalculatorPort;
  dynamicsEngine: DynamicsCheckPort;
  fluidEngine: FluidDynamicsPort;
  shellPsdEngine: ShellPsdPort;
  cfdExporter: CfdExporterPort;
  lbmSolver: LbmSolverPort;
  teeSubmodelPort: TeeSubmodelPort;
  plasticityPort: PlasticityPort;
  contactPort: ContactMpcPort;
  acousticNetPort: AcousticNetworkPort;
  surgeNetPort: SurgeNetworkPort;
  pipeStressPort: PipeStressPort;
  openFoamDaemonPort: OpenFoamDaemonPort;
}

let cachedPromise: Promise<EngineeringPortBundle> | null = null;

export function loadEngineeringPortsOnDemand(): Promise<EngineeringPortBundle> {
  if (!cachedPromise) {
    cachedPromise = Promise.all([
      import("@g3d/ei-aviff"),
      import("@g3d/ei-empirical"),
      import("@g3d/exporter-cfd"),
      import("@g3d/solver-cfd-lbm"),
      import("@g3d/solver-fea"),
    ]).then(([aviff, empirical, cfdExp, cfdLbm, fea]) => ({
      pipingEngine: new aviff.EiAviffEngine(),
      empiricalEngine: new empirical.EmpiricalEngine(),
      cfdExporter: new cfdExp.OpenFoamCaseExporter(),
      lbmSolver: new cfdLbm.LbmWebGpuClient(),
      openFoamDaemonPort: new cfdLbm.OpenFoamDaemonClient(),
      dynamicsEngine: new fea.DynamicsCheckEngine(),
      fluidEngine: new fea.FluidDynamicsEngine(),
      shellPsdEngine: new fea.ShellPsdEngine(),
      teeSubmodelPort: new fea.TeeSubmodelClient(),
      plasticityPort: new fea.PlasticityClient(),
      contactPort: new fea.ContactMpcClient(),
      acousticNetPort: new fea.AcousticNetworkClient(),
      surgeNetPort: new fea.SurgeNetworkClient(),
      pipeStressPort: new fea.CoherentPipeStressClient(),
    }));
  }
  return cachedPromise;
}
