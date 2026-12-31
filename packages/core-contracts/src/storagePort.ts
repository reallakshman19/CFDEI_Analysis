import type { DisplayUnit, Transform3D, Workplane3D } from "./math3d";
import type { EngineeringWorkspaceState } from "./projectCouplingContracts";
import type {
  CameraState,
  FeaStudySpec,
  Generic3dDocument,
  Generic3dMetadata,
  MaterialSpec,
  ParametricVariable,
  SolidNode,
} from "./sceneModel";

export type DeltaOp =
  | { type: "setNode"; node: SolidNode; appendToRoot?: boolean }
  | { type: "deleteNode"; nodeId: string }
  | { type: "setTransform"; nodeId: string; transform: Transform3D }
  | { type: "setMaterial"; material: MaterialSpec }
  | { type: "deleteMaterial"; materialId: string }
  | { type: "setWorkplane"; workplane: Workplane3D }
  | { type: "setRootOrder"; rootNodeIds: string[] }
  | { type: "setParameter"; parameter: ParametricVariable }
  | { type: "deleteParameter"; name: string }
  | { type: "setStudy"; study: FeaStudySpec }
  | { type: "deleteStudy"; studyId: string }
  | { type: "setEngineering"; patch: Partial<EngineeringWorkspaceState> }
  | {
      type: "setDocMeta";
      patch: {
        name?: string;
        displayUnit?: DisplayUnit;
        upAxisExportDefault?: "Y_UP" | "Z_UP";
        activeCamera?: CameraState;
        metadata?: Generic3dMetadata;
      };
    };

export interface DeltaRecord {
  docId: string;
  seq: number;
  timestampIso: string;
  op: DeltaOp;
}

export interface SnapshotEnvelope {
  docId: string;
  revision: number;
  updatedIso: string;
  document: Generic3dDocument;
}

export interface StorageQuotaStatus {
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
  backend: "opfs" | "idb-fallback";
}

export interface RecoveredDocumentResult {
  document: Generic3dDocument;
  revision: number;
  replayedDeltaCount: number;
}

export interface StoragePort {
  init(): Promise<void>;
  saveBaseSnapshot(doc: Generic3dDocument, revision: number): Promise<void>;
  appendDeltas(
    docId: string,
    ops: DeltaOp[],
    baseDocIfMissing?: Generic3dDocument
  ): Promise<{ lastSeq: number; compacted: boolean }>;
  compact(docId: string): Promise<SnapshotEnvelope | null>;
  loadRecoveredDocument(docId: string): Promise<RecoveredDocumentResult | null>;
  putAssetBlob(hash: string, bytes: Uint8Array): Promise<void>;
  getAssetBlob(hash: string): Promise<Uint8Array | null>;
  hasAssetBlob?(hash: string): Promise<boolean>;
  deleteAssetBlob?(hash: string): Promise<void>;
  getQuotaStatus(): Promise<StorageQuotaStatus>;
  dispose(): Promise<void>;
}

export function applyDeltaOp(
  doc: Generic3dDocument,
  op: DeltaOp,
  timestampIso = new Date().toISOString()
): Generic3dDocument {
  switch (op.type) {
    case "setNode": {
      const nodes = { ...doc.nodes, [op.node.id]: structuredClone(op.node) };
      let rootNodeIds = doc.rootNodeIds;
      if (op.appendToRoot && !rootNodeIds.includes(op.node.id)) {
        rootNodeIds = [...rootNodeIds, op.node.id];
      }
      return { ...doc, nodes, rootNodeIds, modifiedIso: timestampIso };
    }
    case "deleteNode": {
      if (!(op.nodeId in doc.nodes)) return doc;
      const nodes = { ...doc.nodes };
      delete nodes[op.nodeId];
      const rootNodeIds = doc.rootNodeIds.filter((id) => id !== op.nodeId);
      return { ...doc, nodes, rootNodeIds, modifiedIso: timestampIso };
    }
    case "setTransform": {
      const existing = doc.nodes[op.nodeId];
      if (!existing) return doc;
      const updated: SolidNode = {
        ...existing,
        transform: {
          position: [...op.transform.position] as Transform3D["position"],
          rotation: [...op.transform.rotation] as Transform3D["rotation"],
          scale: [...op.transform.scale] as Transform3D["scale"],
        },
      };
      return {
        ...doc,
        nodes: { ...doc.nodes, [op.nodeId]: updated },
        modifiedIso: timestampIso,
      };
    }
    case "setMaterial":
      return {
        ...doc,
        materials: { ...doc.materials, [op.material.id]: structuredClone(op.material) },
        modifiedIso: timestampIso,
      };
    case "deleteMaterial": {
      if (!(op.materialId in doc.materials)) return doc;
      const materials = { ...doc.materials };
      delete materials[op.materialId];
      return { ...doc, materials, modifiedIso: timestampIso };
    }
    case "setWorkplane":
      return {
        ...doc,
        workplanes: { ...doc.workplanes, [op.workplane.id]: structuredClone(op.workplane) },
        modifiedIso: timestampIso,
      };
    case "setRootOrder":
      return { ...doc, rootNodeIds: [...op.rootNodeIds], modifiedIso: timestampIso };
    case "setParameter":
      return {
        ...doc,
        parameters: { ...(doc.parameters ?? {}), [op.parameter.name]: { ...op.parameter } },
        modifiedIso: timestampIso,
      };
    case "deleteParameter": {
      if (!doc.parameters || !(op.name in doc.parameters)) return doc;
      const parameters = { ...doc.parameters };
      delete parameters[op.name];
      return { ...doc, parameters, modifiedIso: timestampIso };
    }
    case "setStudy":
      return {
        ...doc,
        studies: { ...(doc.studies ?? {}), [op.study.id]: structuredClone(op.study) },
        modifiedIso: timestampIso,
      };
    case "deleteStudy": {
      if (!doc.studies || !(op.studyId in doc.studies)) return doc;
      const studies = { ...doc.studies };
      delete studies[op.studyId];
      return { ...doc, studies, modifiedIso: timestampIso };
    }
    case "setEngineering": {
      return {
        ...doc,
        engineering: {
          ...(doc.engineering ?? {}),
          ...structuredClone(op.patch),
        },
        modifiedIso: timestampIso,
      };
    }
    case "setDocMeta":
      return {
        ...doc,
        name: op.patch.name ?? doc.name,
        displayUnit: op.patch.displayUnit ?? doc.displayUnit,
        upAxisExportDefault: op.patch.upAxisExportDefault ?? doc.upAxisExportDefault,
        activeCamera:
          op.patch.activeCamera !== undefined
            ? structuredClone(op.patch.activeCamera)
            : doc.activeCamera,
        metadata:
          op.patch.metadata !== undefined
            ? { ...(doc.metadata ?? {}), ...structuredClone(op.patch.metadata) }
            : doc.metadata,
        modifiedIso: timestampIso,
      };
  }
}

export function replayDeltas(
  baseDoc: Generic3dDocument,
  deltas: ReadonlyArray<DeltaRecord>
): Generic3dDocument {
  let current = structuredClone(baseDoc);
  for (const record of deltas) {
    current = applyDeltaOp(current, record.op, record.timestampIso);
  }
  return current;
}
