import {
  applyDeltaOp,
  createDefaultDocument,
  DEFAULT_WORKPLANE_XZ_ID,
  type DeltaOp,
  type Generic3dDocument,
} from "@g3d/core-contracts";
import { create } from "zustand";

export interface SceneStoreState {
  document: Generic3dDocument;
  revision: number;
  dirty: boolean;
  activeWorkplaneId: string;
  geometryRevision: Record<string, number>;

  loadDocument: (doc: Generic3dDocument, revision?: number) => void;
  applyDelta: (op: DeltaOp, markDirty?: boolean) => void;
  applyDeltas: (ops: ReadonlyArray<DeltaOp>, markDirty?: boolean) => void;
  bumpGeometryRevision: (nodeId: string) => number;
  clearGeometryRevision: (nodeId: string) => void;
  setActiveWorkplane: (workplaneId: string) => void;
  markSaved: () => void;
  resetDocument: (name?: string) => void;
}

function resolveActiveWorkplane(doc: Generic3dDocument, preferred?: string): string {
  if (preferred && doc.workplanes[preferred]) return preferred;
  if (doc.workplanes[DEFAULT_WORKPLANE_XZ_ID]) return DEFAULT_WORKPLANE_XZ_ID;
  const first = Object.keys(doc.workplanes)[0];
  return first ?? DEFAULT_WORKPLANE_XZ_ID;
}

export const useSceneStore = create<SceneStoreState>((set, get) => {
  const initialDoc = createDefaultDocument();
  return {
    document: initialDoc,
    revision: 0,
    dirty: false,
    activeWorkplaneId: resolveActiveWorkplane(initialDoc),
    geometryRevision: {},

    loadDocument: (doc, revision = 0) => {
      const cloned = structuredClone(doc);
      set({
        document: cloned,
        revision,
        dirty: false,
        activeWorkplaneId: resolveActiveWorkplane(cloned),
        geometryRevision: {},
      });
    },

    applyDelta: (op, markDirty = true) => {
      set((state) => {
        const nextDoc = applyDeltaOp(state.document, op);
        const nextGeomRev = { ...state.geometryRevision };
        if (op.type === "deleteNode") {
          delete nextGeomRev[op.nodeId];
        }
        return {
          document: nextDoc,
          revision: state.revision + 1,
          dirty: markDirty ? true : state.dirty,
          geometryRevision: nextGeomRev,
        };
      });
    },

    applyDeltas: (ops, markDirty = true) => {
      if (ops.length === 0) return;
      set((state) => {
        let nextDoc = state.document;
        const nextGeomRev = { ...state.geometryRevision };
        for (const op of ops) {
          nextDoc = applyDeltaOp(nextDoc, op);
          if (op.type === "deleteNode") {
            delete nextGeomRev[op.nodeId];
          }
        }
        return {
          document: nextDoc,
          revision: state.revision + ops.length,
          dirty: markDirty ? true : state.dirty,
          geometryRevision: nextGeomRev,
        };
      });
    },

    bumpGeometryRevision: (nodeId) => {
      const nextVal = (get().geometryRevision[nodeId] ?? 0) + 1;
      set((state) => ({
        geometryRevision: { ...state.geometryRevision, [nodeId]: nextVal },
      }));
      return nextVal;
    },

    clearGeometryRevision: (nodeId) => {
      set((state) => {
        if (!(nodeId in state.geometryRevision)) return state;
        const next = { ...state.geometryRevision };
        delete next[nodeId];
        return { geometryRevision: next };
      });
    },

    setActiveWorkplane: (workplaneId) => {
      set((state) => {
        if (!state.document.workplanes[workplaneId]) return state;
        return { activeWorkplaneId: workplaneId };
      });
    },

    markSaved: () => set({ dirty: false }),

    resetDocument: (name) => {
      const fresh = createDefaultDocument(name);
      set({
        document: fresh,
        revision: 0,
        dirty: false,
        activeWorkplaneId: resolveActiveWorkplane(fresh),
        geometryRevision: {},
      });
    },
  };
});
