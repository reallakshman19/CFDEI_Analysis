import {
  DEFAULT_MATERIAL_ID,
  IDENTITY_TRANSFORM,
  isDetachedBuffer,
  toClonedTransferableBuffer,
  type DeltaOp,
  type MeshBufferPayload,
  type SolidNode,
} from "@g3d/core-contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AssetCache } from "../src/state/assetCache";
import { HistoryManager } from "../src/state/historyManager";
import { useSceneStore } from "../src/state/sceneStore";

function makeBoxNode(id: string, x: number): SolidNode {
  return {
    id,
    type: "primitive",
    name: `Box ${id}`,
    visible: true,
    transform: { ...IDENTITY_TRANSFORM, position: [x, 0, 0] },
    materialId: DEFAULT_MATERIAL_ID,
    op: { kind: "box", size: [1, 1, 1], centered: true },
    modifiers: [],
  };
}

describe("Layer 1 State, History Delta Emission & Binary AssetCache Safety", () => {
  beforeEach(() => {
    useSceneStore.getState().resetDocument("Test Project");
  });

  it("keeps sceneStore JSON-serializable and executes undo/redo/batch with compact DeltaOp emission", () => {
    const history = new HistoryManager();
    const emitted: DeltaOp[][] = [];
    history.subscribeDeltas((_docId, ops) => emitted.push(ops));

    const boxA = makeBoxNode("n1", 0);
    const boxB = makeBoxNode("n2", 2);

    const addA = {
      id: "c1",
      label: "Add A",
      forwardOps: [{ type: "setNode", node: boxA, appendToRoot: true } as DeltaOp],
      inverseOps: [{ type: "deleteNode", nodeId: "n1" } as DeltaOp],
    };
    const addB = {
      id: "c2",
      label: "Add B",
      forwardOps: [{ type: "setNode", node: boxB, appendToRoot: true } as DeltaOp],
      inverseOps: [{ type: "deleteNode", nodeId: "n2" } as DeltaOp],
    };

    const batch = history.createBatchCommand("Add Two Boxes", [addA, addB]);
    history.execute(batch);

    expect(useSceneStore.getState().document.rootNodeIds).toEqual(["n1", "n2"]);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toHaveLength(2);

    // Must serialize cleanly to pure JSON
    expect(() => JSON.stringify(useSceneStore.getState().document)).not.toThrow();

    history.undo();
    expect(useSceneStore.getState().document.rootNodeIds).toEqual([]);
    expect(history.canRedo()).toBe(true);

    history.redo();
    expect(useSceneStore.getState().document.rootNodeIds).toEqual(["n1", "n2"]);
  });

  it("clones cached mesh buffers on transfer so assetCache arrays never detach", () => {
    const cache = new AssetCache(4);
    const onEvict = vi.fn();
    cache.onEvict(onEvict);

    const mesh: MeshBufferPayload = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
      faceGroupIds: new Uint32Array([1]),
    };

    cache.setMesh("n1", "hash_v1", mesh);

    const cloned = cache.getMeshClone("n1");
    expect(cloned).not.toBeNull();
    expect(cloned!.transferables).toHaveLength(4);

    // Simulate zero-copy Worker transfer by detaching the cloned transferables
    for (const buf of cloned!.transferables) {
      structuredClone(buf, { transfer: [buf] });
      expect(isDetachedBuffer(buf)).toBe(true);
    }

    // Original buffer inside AssetCache must remain completely intact
    const retained = cache.getMesh("n1");
    expect(retained).toBeDefined();
    expect(isDetachedBuffer(retained!.mesh.positions.buffer)).toBe(false);
    expect(retained!.mesh.positions[3]).toBe(1);

    // Verify standalone copy-on-transfer helper
    const raw = new Uint8Array([10, 20, 30, 40]);
    const copyBuf = toClonedTransferableBuffer(raw);
    structuredClone(copyBuf, { transfer: [copyBuf] });
    expect(raw.byteLength).toBe(4);
    expect(raw[2]).toBe(30);

    // Verify eviction callback fires
    cache.evictNode("n1");
    expect(onEvict).toHaveBeenCalledWith("n1", "hash_v1");
  });
});
