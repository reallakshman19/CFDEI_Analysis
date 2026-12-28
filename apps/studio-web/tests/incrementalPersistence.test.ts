import "fake-indexeddb/auto";
import {
  createDefaultDocument,
  DEFAULT_MATERIAL_ID,
  IDENTITY_TRANSFORM,
  type DeltaOp,
  type SolidNode,
} from "@g3d/core-contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  coalesceDeltaOps,
  packProjectZip,
  parseProjectJson,
  PersistenceClient,
  serializeProjectJson,
  unpackProjectZip,
} from "../src/state/persistenceClient";
import { createStorageEngine } from "../src/state/storageEngine";

function makePrimitive(id: string, x: number): SolidNode {
  return {
    id,
    type: "primitive",
    name: `Part ${id}`,
    visible: true,
    transform: { ...IDENTITY_TRANSFORM, position: [x, 0, 0] },
    materialId: DEFAULT_MATERIAL_ID,
    op: { kind: "box", size: [1, 1, 1], centered: true },
    modifiers: [],
  };
}

describe("M24/M25 Incremental Persistence (IndexedDB + OPFS Fallback + Compaction)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("coalesces continuous drag transforms within the 350ms debounce window", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const doc = createDefaultDocument("Coalesce Test", "doc_coalesce");
    const engine = createStorageEngine({ compactionThreshold: 50 });
    const client = new PersistenceClient({
      debounceMs: 350,
      engineOverride: engine,
      getBaseDocument: () => doc,
    });
    await client.init();
    await client.saveBaseSnapshot(doc, 0);

    const node = makePrimitive("box1", 0);
    await client.appendDeltas(doc.id, [{ type: "setNode", node, appendToRoot: true }]);

    // Enqueue 10 rapid drag frames on box1 within 350ms
    for (let i = 1; i <= 10; i += 1) {
      client.enqueueDeltas(doc.id, [
        {
          type: "setTransform",
          nodeId: "box1",
          transform: { ...IDENTITY_TRANSFORM, position: [i, 0, 0] },
        },
      ]);
    }

    await vi.advanceTimersByTimeAsync(400);
    const recovered = await client.loadRecoveredDocument(doc.id);
    expect(recovered).not.toBeNull();
    // 1 setNode + 1 coalesced setTransform = 2 deltas total (not 11)
    expect(recovered!.replayedDeltaCount).toBe(2);
    expect(recovered!.document.nodes["box1"].transform.position[0]).toBe(10);

    await client.dispose();
  });

  it("performs automatic atomic compaction at 50 deltas and recovers exact final state", async () => {
    const doc = createDefaultDocument("Compaction Test", "doc_compact_50");
    const engine = createStorageEngine({ compactionThreshold: 50 });
    const client = new PersistenceClient({ engineOverride: engine });
    await client.init();
    await client.saveBaseSnapshot(doc, 0);

    const node = makePrimitive("p1", 0);
    const ops: DeltaOp[] = [{ type: "setNode", node, appendToRoot: true }];
    await client.appendDeltas(doc.id, ops);

    // Append 49 individual transform updates sequentially (total = 50 deltas -> triggers compaction)
    let compacted = false;
    for (let step = 1; step <= 49; step += 1) {
      const res = await client.appendDeltas(doc.id, [
        {
          type: "setTransform",
          nodeId: "p1",
          transform: { ...IDENTITY_TRANSFORM, position: [step * 0.25, 1, -2] },
        },
      ]);
      if (res.compacted) compacted = true;
    }

    expect(compacted).toBe(true);

    // After compaction, pending deltas must be 0 while final position is preserved in snapshot
    const recovered = await client.loadRecoveredDocument(doc.id);
    expect(recovered).not.toBeNull();
    expect(recovered!.replayedDeltaCount).toBe(0);
    expect(recovered!.revision).toBe(50);
    expect(recovered!.document.nodes["p1"].transform.position).toEqual([49 * 0.25, 1, -2]);

    await client.dispose();
  });

  it("falls back transparently to IndexedDB blobs store when OPFS is unavailable", async () => {
    const engine = createStorageEngine({
      getOpfsRoot: async () => {
        throw new Error("OPFS blocked in private mode");
      },
    });
    const client = new PersistenceClient({ engineOverride: engine });
    await client.init();

    const payload = new Uint8Array([1, 2, 3, 4, 255, 128]);
    await client.putAssetBlob("sha256_demo", payload);

    const loaded = await client.getAssetBlob("sha256_demo");
    expect(loaded).not.toBeNull();
    expect(Array.from(loaded!)).toEqual([1, 2, 3, 4, 255, 128]);

    const quota = await client.getQuotaStatus();
    expect(quota.backend).toBe("idb-fallback");

    await client.dispose();
  });

  it("round-trips .g3d.json and .g3d.zip archives cleanly", () => {
    const doc = createDefaultDocument("Archive Test", "doc_zip");
    doc.nodes["mesh1"] = {
      id: "mesh1",
      type: "imported_mesh",
      name: "Imported Bracket",
      visible: true,
      transform: IDENTITY_TRANSFORM,
      materialId: DEFAULT_MATERIAL_ID,
      assetHash: "abc123",
      sourceFormat: "glb",
    };
    doc.rootNodeIds.push("mesh1");

    const jsonBack = parseProjectJson(serializeProjectJson(doc));
    expect(jsonBack.id).toBe(doc.id);
    expect(jsonBack.nodes["mesh1"].type).toBe("imported_mesh");

    const rawBlob = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00]);
    const zipBytes = packProjectZip(doc, { abc123: rawBlob });
    const unpacked = unpackProjectZip(zipBytes);
    expect(unpacked.document.name).toBe("Archive Test");
    expect(Array.from(unpacked.blobs["abc123"])).toEqual(Array.from(rawBlob));

    // Coalesce unit check
    const coalesced = coalesceDeltaOps([
      { type: "setTransform", nodeId: "a", transform: { ...IDENTITY_TRANSFORM, position: [1, 0, 0] } },
      { type: "setTransform", nodeId: "a", transform: { ...IDENTITY_TRANSFORM, position: [2, 0, 0] } },
      { type: "setTransform", nodeId: "b", transform: { ...IDENTITY_TRANSFORM, position: [3, 0, 0] } },
    ]);
    expect(coalesced).toHaveLength(2);
  });
});
