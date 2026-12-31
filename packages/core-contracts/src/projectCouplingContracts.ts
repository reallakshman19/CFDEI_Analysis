import type { AcousticNetworkSpec } from "./acousticNetworkContracts";
import type { EngineeringUnitSystem } from "./engineeringUnitSystem";
import type { OpenFoamCaseSpec } from "./cfdContracts";
import type { BoltedFlangeSubmodelSpec, PipeShoeContactSpec } from "./contactMpcContracts";
import type { NonlinearPipeStressSpec } from "./pipeStressContracts";
import type { PipingNetworkSpec } from "./pipingContracts";
import type { Iec60534AcousticSpec, TeeSubmodelMeshSpec } from "./shellSubmodelContracts";
import type { SurgeNetworkSpec } from "./surgeNetworkContracts";

export type PhysicsCouplingKind =
  | "ei_to_tee_aiv"
  | "ei_to_pipe_stress"
  | "acoustic_to_pipe_stress"
  | "surge_to_pipe_stress"
  | "cad_to_openfoam";

export interface PhysicsCouplingLink {
  id: string;
  kind: PhysicsCouplingKind;
  timestampIso: string;
  sourceLabel: string;
  targetWorkspace: "tee_submodel" | "pipe_stress" | "openfoam";
  summary: string;
  transferredPeakValue?: string;
}

export interface TeeSubmodelProjectState {
  mesh: TeeSubmodelMeshSpec;
  acoustic?: Iec60534AcousticSpec;
  internalPressurePa?: number;
  sourcePipingNodeId?: string;
  sourceLabel?: string;
  propagatedPwlDb?: number;
}

/**
 * Unified persisted multi-physics state stored inside Generic3dDocument.engineering.
 * All edits flow through historyManager + DeltaOp ("setEngineering") so Undo/Redo,
 * OPFS delta persistence, and .g3d project files preserve every V1/V2/V3 model.
 */
export interface DossierMetadata {
  projectNumber: string;
  lineOrTagNumber: string;
  clientName: string;
  preparedBy: string;
  checkedBy: string;
  revisionCode: string;
  notes?: string;
}

export interface EngineeringWorkspaceState {
  pipingRevision?: number;
  stressBinding?: ReturnType<typeof import("./pipingRevision").bindStress>;
  unitSystem?: EngineeringUnitSystem;
  asmeMaterialId?: string;
  designTempC?: number;
  dossierMeta?: DossierMetadata;
  pipingNetwork?: PipingNetworkSpec;
  acousticNetwork?: AcousticNetworkSpec;
  surgeNetwork?: SurgeNetworkSpec;
  pipeStressSpec?: NonlinearPipeStressSpec;
  teeSubmodel?: TeeSubmodelProjectState;
  flangeSubmodel?: BoltedFlangeSubmodelSpec;
  pipeShoeSubmodel?: PipeShoeContactSpec;
  openFoamCase?: OpenFoamCaseSpec;
  couplingLinks?: PhysicsCouplingLink[];
}
