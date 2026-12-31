import { networkLength, stressState } from "@g3d/core-contracts";
import { HistoricalStress } from "./piping/HistoricalStress";
import type {
  AcousticNetworkPort,
  AcousticNetworkResult,
  AcousticNetworkSpec,
  BoltedFlangeSubmodelSpec,
  CfdExporterPort,
  ContactMpcPort,
  DossierMetadata,
  DynamicsCheckPort,
  EngineeringUnitSystem,
  FeaResultPayload,
  FeaStudySpec,
  FluidDynamicsPort,
  Generic3dDocument,
  LbmSolverPort,
  MeshBufferPayload,
  NonlinearPipeStressResult,
  NonlinearPipeStressSpec,
  OpenFoamCaseSpec,
  OpenFoamDaemonPort,
  OpenFoamVtkSlicePayload,
  PipeStressPort,
  PipingScreeningReport,
  PlasticityPort,
  ShellPsdPort,
  SurgeNetworkPort,
  SurgeNetworkResult,
  SurgeNetworkSpec,
  TeeSubmodelPort,
  VolumeMeshPayload,
} from "@g3d/core-contracts";
import type { ShellSubmodelRenderData } from "@g3d/viewport-gpu";
import { lazy, Suspense } from "react";
import type { SketchCommitPayload } from "./SketchEditorModal";

const AcousticNetworkModal = lazy(() => import("./AcousticNetworkModal").then((m) => ({ default: m.AcousticNetworkModal })));
const CfdLbmModal = lazy(() => import("./CfdLbmModal").then((m) => ({ default: m.CfdLbmModal })));
const ContactMpcModal = lazy(() => import("./ContactMpcModal").then((m) => ({ default: m.ContactMpcModal })));
const EngineeringStandardsModal = lazy(() => import("./EngineeringStandardsModal").then((m) => ({ default: m.EngineeringStandardsModal })));
const FluidDynamicsModal = lazy(() => import("./FluidDynamicsModal").then((m) => ({ default: m.FluidDynamicsModal })));
const LicenceNoticeModal = lazy(() => import("./LicenceNoticeModal").then((m) => ({ default: m.LicenceNoticeModal })));
const OpenFoamDaemonModal = lazy(() => import("./OpenFoamDaemonModal").then((m) => ({ default: m.OpenFoamDaemonModal })));
const PipeStressModal = lazy(() => import("./PipeStressModal").then((m) => ({ default: m.PipeStressModal })));
const PlasticityLimitModal = lazy(() => import("./PlasticityLimitModal").then((m) => ({ default: m.PlasticityLimitModal })));
const SbcThermowellModal = lazy(() => import("./SbcThermowellModal").then((m) => ({ default: m.SbcThermowellModal })));
const ShellPsdModal = lazy(() => import("./ShellPsdModal").then((m) => ({ default: m.ShellPsdModal })));
const SketchEditorModal = lazy(() => import("./SketchEditorModal").then((m) => ({ default: m.SketchEditorModal })));
const SurgeNetworkModal = lazy(() => import("./SurgeNetworkModal").then((m) => ({ default: m.SurgeNetworkModal })));
const TeeSubmodelModal = lazy(() => import("./TeeSubmodelModal").then((m) => ({ default: m.TeeSubmodelModal })));

export interface StudioModalFlags {
  licences: boolean;
  sketch: boolean;
  sbc: boolean;
  fluid: boolean;
  shellPsd: boolean;
  cfd: boolean;
  teeSub: boolean;
  plasticity: boolean;
  contactMpc: boolean;
  acousticNet: boolean;
  surgeNet: boolean;
  pipeStress: boolean;
  openFoamDaemon: boolean;
  standardsDossier: boolean;
}

export interface StudioEngineeringModalsProps {
  flags: StudioModalFlags;
  eiFocus?: string | null;
  doc: Generic3dDocument;
  seedFoamSpec?: OpenFoamCaseSpec | null;
  study: FeaStudySpec;
  activeMesh: VolumeMeshPayload | null;
  activeCadMesh: MeshBufferPayload | null;
  pipingReport?: PipingScreeningReport | null;
  staticFeaResult?: FeaResultPayload | null;
  onCaptureViewport?: () => string | null;
  onChangeUnitSystem: (u: EngineeringUnitSystem) => void;
  onApplyAsmeMaterial: (gradeId: string, designTempC: number) => void;
  onLaunchFlangeFromB165: (spec: BoltedFlangeSubmodelSpec, label: string) => void;
  onUpdateDossierMeta: (next: DossierMetadata) => void;
  dynamicsEngine?: DynamicsCheckPort;
  fluidEngine?: FluidDynamicsPort;
  shellPsdEngine?: ShellPsdPort;
  cfdExporter?: CfdExporterPort;
  lbmSolver?: LbmSolverPort;
  teeSubmodelPort?: TeeSubmodelPort;
  plasticityPort?: PlasticityPort;
  contactPort?: ContactMpcPort;
  acousticNetPort?: AcousticNetworkPort;
  surgeNetPort?: SurgeNetworkPort;
  pipeStressPort?: PipeStressPort;
  openFoamDaemonPort?: OpenFoamDaemonPort;
  onClose: (key: keyof StudioModalFlags) => void;
  onCommitSketch: (p: SketchCommitPayload) => void;
  onBuild3dSbcModel: (d: Generic3dDocument, st: FeaStudySpec, label: string) => void;
  onDisplayShellSubmodel: (d: ShellSubmodelRenderData | null, fit?: boolean) => void;
  onShowPlasticResult: (mesh: VolumeMeshPayload, res: FeaResultPayload) => void;
  onPushAcousticToStress: (spec: AcousticNetworkSpec, res: AcousticNetworkResult) => void;
  onPushSurgeToStress: (spec: SurgeNetworkSpec, res: SurgeNetworkResult) => void;
  onPersistPipeStressSpec: (spec: NonlinearPipeStressSpec) => void;
  onDisplayPipeStress3d: (spec: NonlinearPipeStressSpec | null, res: NonlinearPipeStressResult | null, deformScale?: number, fit?: boolean) => void;
  onDisplayOpenFoamVtk3d: (slice: OpenFoamVtkSlicePayload | null, field?: "velocity" | "pressure") => void;
}

export function StudioEngineeringModals(p: StudioEngineeringModalsProps) {
  return (
    <Suspense fallback={null}>
      {p.flags.sketch && (
        <SketchEditorModal open displayUnit={p.doc.displayUnit} onCancel={() => p.onClose("sketch")} onCommit={p.onCommitSketch} />
      )}
      {p.flags.sbc && (
        <SbcThermowellModal open initialTab={p.eiFocus==="thermowell"?"thermowell":p.eiFocus==="fatigue"?"fatigue":"sbc"} dynamicsEngine={p.dynamicsEngine} onClose={() => p.onClose("sbc")} onBuild3dModel={p.onBuild3dSbcModel} />
      )}
      {p.flags.fluid && <FluidDynamicsModal open initialTab={p.eiFocus==="forceSpectrum"||p.eiFocus==="pressureField"||p.eiFocus==="plug"||p.eiFocus==="surfaceTraction"?p.eiFocus:"tmm"} fluidEngine={p.fluidEngine} onClose={() => p.onClose("fluid")} />}
      {p.flags.shellPsd && <ShellPsdModal open initialTab={p.eiFocus==="hotspot"||p.eiFocus==="direct"||p.eiFocus==="modes"?p.eiFocus:"psd"} shellPsdEngine={p.shellPsdEngine} onDisplayDirectShell={p.onDisplayShellSubmodel} onClose={() => p.onClose("shellPsd")} />}
      {p.flags.cfd && <CfdLbmModal open caseName={p.doc.name} seedFoamSpec={p.seedFoamSpec} initialDomainMode={p.eiFocus==="venturiFvm"?"cavitation_venturi":p.eiFocus==="slugFvm"?"stratified_slug_control":undefined} cfdExporter={p.cfdExporter} lbmSolver={p.lbmSolver} onClose={() => p.onClose("cfd")} />}
      {p.flags.teeSub && (
        <TeeSubmodelModal initialTab={p.eiFocus==="static"||p.eiFocus==="aiv3d"?p.eiFocus:undefined}
          open
          teePort={p.teeSubmodelPort}
          savedSeed={p.doc.engineering?.teeSubmodel}
          onDisplayInViewport={p.onDisplayShellSubmodel}
          onClose={() => p.onClose("teeSub")}
        />
      )}
      {p.flags.plasticity && (
        <PlasticityLimitModal
          open
          plasticityPort={p.plasticityPort}
          doc={p.doc}
          study={p.study}
          activeMesh={p.activeMesh}
          onShowPlasticResultInViewport={p.onShowPlasticResult}
          onClose={() => p.onClose("plasticity")}
        />
      )}
      {p.flags.contactMpc && (
        <ContactMpcModal open contactPort={p.contactPort} savedFlangeSpec={p.doc.engineering?.flangeSubmodel} onClose={() => p.onClose("contactMpc")} />
      )}
      {p.flags.acousticNet && (
        <AcousticNetworkModal initialReviewedSource={p.eiFocus==="branchedAcoustic"} open acousticPort={p.acousticNetPort} onPushForcesToPipeStress={p.onPushAcousticToStress} onClose={() => p.onClose("acousticNet")} />
      )}
      {p.flags.surgeNet && (
        <SurgeNetworkModal open surgePort={p.surgeNetPort} onPushThrustsToPipeStress={p.onPushSurgeToStress} onClose={() => p.onClose("surgeNet")} />
      )}
      {p.flags.pipeStress && (["historical","unverified"].includes(stressState(p.doc.engineering)) ?
        <HistoricalStress state={p.doc.engineering!} close={() => p.onClose("pipeStress")} /> :
        <PipeStressModal
          open
          pipeStressPort={p.pipeStressPort}
          modelLength={p.doc.engineering?.pipingNetwork && stressState(p.doc.engineering)==="current"
            ? networkLength(p.doc.engineering.pipingNetwork) : undefined}
          revision={p.doc.engineering?.stressBinding?.revision}
          savedSpec={p.doc.engineering?.pipeStressSpec}
          unitSystem={p.doc.engineering?.unitSystem ?? "METRIC_BAR"}
          asmeMaterialId={p.doc.engineering?.asmeMaterialId ?? "SA_106_B"}
          couplingLinks={p.doc.engineering?.couplingLinks}
          onPersistSpec={p.onPersistPipeStressSpec}
          onDisplayInViewport={p.onDisplayPipeStress3d}
          onClose={() => p.onClose("pipeStress")}
        />
      )}
      {p.flags.openFoamDaemon && (
        <OpenFoamDaemonModal
          open
          caseName={p.seedFoamSpec?.caseName ?? p.doc.name}
          seedFoamSpec={p.seedFoamSpec}
          cfdExporter={p.cfdExporter}
          daemonPort={p.openFoamDaemonPort}
          activeCadMesh={p.activeCadMesh}
          onDisplayVtkSlice3d={p.onDisplayOpenFoamVtk3d}
          onClose={() => p.onClose("openFoamDaemon")}
        />
      )}
      {p.flags.standardsDossier && (
        <EngineeringStandardsModal
          open
          doc={p.doc}
          unitSystem={p.doc.engineering?.unitSystem ?? "METRIC_BAR"}
          asmeMaterialId={p.doc.engineering?.asmeMaterialId ?? "SA_106_B"}
          designTempC={p.doc.engineering?.designTempC ?? 180}
          dossierMeta={p.doc.engineering?.dossierMeta ?? { projectNumber: "PRJ-001", lineOrTagNumber: "LINE-101-A", clientName: "Process Plant", preparedBy: "Lead Engineer", checkedBy: "Principal Engineer", revisionCode: "A" }}
          pipingReport={p.pipingReport}
          staticFeaResult={p.staticFeaResult}
          onCaptureViewport={p.onCaptureViewport}
          onChangeUnitSystem={p.onChangeUnitSystem}
          onApplyAsmeMaterial={p.onApplyAsmeMaterial}
          onLaunchFlangeFromB165={p.onLaunchFlangeFromB165}
          onUpdateDossierMeta={p.onUpdateDossierMeta}
          onClose={() => p.onClose("standardsDossier")}
        />
      )}
      {p.flags.licences && <LicenceNoticeModal open onClose={() => p.onClose("licences")} />}
    </Suspense>
  );
}
