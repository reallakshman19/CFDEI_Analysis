import { create } from "zustand";

export type GizmoMode = "translate" | "rotate" | "scale";

export interface PickedFaceRef {
  nodeId: string;
  faceGroupId: number;
}

export interface SelectionStoreState {
  selectedNodeIds: string[];
  hoveredNodeId: string | null;
  pickedFace: PickedFaceRef | null;
  gizmoMode: GizmoMode;

  selectNode: (nodeId: string) => void;
  selectNodes: (nodeIds: string[]) => void;
  toggleSelectNode: (nodeId: string) => void;
  clearSelection: () => void;
  setHoveredNode: (nodeId: string | null) => void;
  setPickedFace: (picked: PickedFaceRef | null) => void;
  setGizmoMode: (mode: GizmoMode) => void;
}

export const useSelectionStore = create<SelectionStoreState>((set) => ({
  selectedNodeIds: [],
  hoveredNodeId: null,
  pickedFace: null,
  gizmoMode: "translate",

  selectNode: (nodeId) =>
    set({
      selectedNodeIds: [nodeId],
      pickedFace: null,
    }),

  selectNodes: (nodeIds) =>
    set({
      selectedNodeIds: Array.from(new Set(nodeIds)),
      pickedFace: null,
    }),

  toggleSelectNode: (nodeId) =>
    set((state) => {
      const exists = state.selectedNodeIds.includes(nodeId);
      const next = exists
        ? state.selectedNodeIds.filter((id) => id !== nodeId)
        : [...state.selectedNodeIds, nodeId];
      return { selectedNodeIds: next, pickedFace: null };
    }),

  clearSelection: () =>
    set({
      selectedNodeIds: [],
      pickedFace: null,
    }),

  setHoveredNode: (hoveredNodeId) => set({ hoveredNodeId }),

  setPickedFace: (pickedFace) => set({ pickedFace }),

  setGizmoMode: (gizmoMode) => set({ gizmoMode }),
}));
