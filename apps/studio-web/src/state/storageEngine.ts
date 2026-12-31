import {
  replayDeltas,
  type DeltaOp,
  type DeltaRecord,
  type Generic3dDocument,
  type RecoveredDocumentResult,
  type SnapshotEnvelope,
  type StorageQuotaStatus,
} from "@g3d/core-contracts";

export const AUTOSAVE_DB_NAME = "g3d_autosave";
export const AUTOSAVE_DB_VERSION = 1;
export const COMPACTION_THRESHOLD = 50;

export const STORE_SNAPSHOTS = "snapshots";
export const STORE_DELTAS = "deltas";
export const STORE_HANDLES = "handles";
export const STORE_BLOBS = "blobs";

interface SyncAccessHandleLike {
  truncate(newSize: number): void;
  write(buffer: ArrayBufferView, options?: { at?: number }): number;
  read(buffer: ArrayBufferView, options?: { at?: number }): number;
  getSize(): number;
  flush(): void;
  close(): void;
}

interface OpfsFileHandleLike {
  createSyncAccessHandle?: () => Promise<SyncAccessHandleLike>;
  getFile?: () => Promise<{ arrayBuffer(): Promise<ArrayBuffer> }>;
}

interface OpfsDirectoryLike {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OpfsDirectoryLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike>;
}

export interface StorageEngineDeps {
  indexedDB?: IDBFactory;
  getOpfsRoot?: () => Promise<OpfsDirectoryLike>;
  estimateQuota?: () => Promise<{ usage?: number; quota?: number }>;
  isPersisted?: () => Promise<boolean>;
  compactionThreshold?: number;
}

export type StorageRpcPayload =
  | { type: "init" }
  | { type: "saveBaseSnapshot"; doc: Generic3dDocument; revision: number }
  | { type: "appendDeltas"; docId: string; ops: DeltaOp[]; baseDocIfMissing?: Generic3dDocument }
  | { type: "compact"; docId: string }
  | { type: "loadRecoveredDocument"; docId: string }
  | { type: "putAssetBlob"; hash: string; bytes: Uint8Array }
  | { type: "getAssetBlob"; hash: string }
  | { type: "getQuotaStatus" };

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed."));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed."));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
  });
}

export function createStorageEngine(deps: StorageEngineDeps = {}) {
  const threshold = deps.compactionThreshold ?? COMPACTION_THRESHOLD;
  let dbPromise: Promise<IDBDatabase> | null = null;
  let opfsAssetsDir: OpfsDirectoryLike | null = null;
  let opfsChecked = false;
  let backend: "opfs" | "idb-fallback" = "idb-fallback";

  function openDb(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise;
    const factory = deps.indexedDB ?? globalThis.indexedDB;
    if (!factory) {
      return Promise.reject(new Error("IndexedDB is not available in this environment."));
    }
    dbPromise = new Promise((resolve, reject) => {
      const req = factory.open(AUTOSAVE_DB_NAME, AUTOSAVE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: "docId" });
        }
        if (!db.objectStoreNames.contains(STORE_DELTAS)) {
          db.createObjectStore(STORE_DELTAS, { keyPath: ["docId", "seq"] });
        }
        if (!db.objectStoreNames.contains(STORE_HANDLES)) {
          db.createObjectStore(STORE_HANDLES, { keyPath: "docId" });
        }
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS, { keyPath: "hash" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB."));
    });
    return dbPromise;
  }

  async function resolveOpfsDir(): Promise<OpfsDirectoryLike | null> {
    if (opfsChecked) return opfsAssetsDir;
    opfsChecked = true;
    try {
      const getter =
        deps.getOpfsRoot ??
        (typeof navigator !== "undefined" &&
        navigator.storage &&
        "getDirectory" in navigator.storage
          ? () =>
              (
                navigator.storage as unknown as {
                  getDirectory: () => Promise<OpfsDirectoryLike>;
                }
              ).getDirectory()
          : undefined);
      if (!getter) {
        backend = "idb-fallback";
        return null;
      }
      const root = await getter();
      opfsAssetsDir = await root.getDirectoryHandle("g3d-assets", { create: true });
      backend = "opfs";
      return opfsAssetsDir;
    } catch {
      opfsAssetsDir = null;
      backend = "idb-fallback";
      return null;
    }
  }

  async function init(): Promise<void> {
    await openDb();
    await resolveOpfsDir();
  }

  async function saveBaseSnapshot(doc: Generic3dDocument, revision: number): Promise<void> {
    const db = await openDb();
    const tx = db.transaction([STORE_SNAPSHOTS, STORE_DELTAS], "readwrite");
    const envelope: SnapshotEnvelope = {
      docId: doc.id,
      revision,
      updatedIso: new Date().toISOString(),
      document: structuredClone(doc),
    };
    tx.objectStore(STORE_SNAPSHOTS).put(envelope);
    const range = IDBKeyRange.bound([doc.id, 0], [doc.id, Number.MAX_SAFE_INTEGER]);
    tx.objectStore(STORE_DELTAS).delete(range);
    await txDone(tx);
  }

  async function readDeltasForDoc(
    deltaStore: IDBObjectStore,
    docId: string
  ): Promise<DeltaRecord[]> {
    const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
    const rows = (await reqToPromise(deltaStore.getAll(range))) as DeltaRecord[];
    rows.sort((a, b) => a.seq - b.seq);
    return rows;
  }

  async function compact(docId: string): Promise<SnapshotEnvelope | null> {
    const db = await openDb();
    const tx = db.transaction([STORE_SNAPSHOTS, STORE_DELTAS], "readwrite");
    const snapStore = tx.objectStore(STORE_SNAPSHOTS);
    const deltaStore = tx.objectStore(STORE_DELTAS);

    const baseSnap = (await reqToPromise(snapStore.get(docId))) as SnapshotEnvelope | undefined;
    if (!baseSnap) {
      await txDone(tx);
      return null;
    }
    const deltas = await readDeltasForDoc(deltaStore, docId);
    if (deltas.length === 0) {
      await txDone(tx);
      return baseSnap;
    }

    const nextSnap: SnapshotEnvelope = {
      docId,
      revision: Math.max(baseSnap.revision, deltas[deltas.length - 1].seq),
      updatedIso: new Date().toISOString(),
      document: replayDeltas(baseSnap.document, deltas),
    };
    snapStore.put(nextSnap);
    for (const rec of deltas) {
      deltaStore.delete([rec.docId, rec.seq]);
    }
    await txDone(tx);
    return nextSnap;
  }

  async function appendDeltas(
    docId: string,
    ops: DeltaOp[],
    baseDocIfMissing?: Generic3dDocument
  ): Promise<{ lastSeq: number; compacted: boolean }> {
    const db = await openDb();
    const tx = db.transaction([STORE_SNAPSHOTS, STORE_DELTAS], "readwrite");
    const snapStore = tx.objectStore(STORE_SNAPSHOTS);
    const deltaStore = tx.objectStore(STORE_DELTAS);

    let snap = (await reqToPromise(snapStore.get(docId))) as SnapshotEnvelope | undefined;
    if (!snap && baseDocIfMissing) {
      snap = {
        docId,
        revision: 0,
        updatedIso: new Date().toISOString(),
        document: structuredClone(baseDocIfMissing),
      };
      snapStore.put(snap);
    }

    const existing = await readDeltasForDoc(deltaStore, docId);
    let seq = existing.length > 0 ? existing[existing.length - 1].seq : (snap?.revision ?? 0);
    const nowIso = new Date().toISOString();
    for (const op of ops) {
      seq += 1;
      deltaStore.put({ docId, seq, timestampIso: nowIso, op } as DeltaRecord);
    }
    await txDone(tx);

    if (existing.length + ops.length >= threshold && snap) {
      await compact(docId);
      return { lastSeq: seq, compacted: true };
    }
    return { lastSeq: seq, compacted: false };
  }

  async function loadRecoveredDocument(docId: string): Promise<RecoveredDocumentResult | null> {
    const db = await openDb();
    const tx = db.transaction([STORE_SNAPSHOTS, STORE_DELTAS], "readonly");
    const snap = (await reqToPromise(
      tx.objectStore(STORE_SNAPSHOTS).get(docId)
    )) as SnapshotEnvelope | undefined;
    if (!snap) return null;

    const deltas = await readDeltasForDoc(tx.objectStore(STORE_DELTAS), docId);
    const document = deltas.length > 0 ? replayDeltas(snap.document, deltas) : snap.document;
    const revision = deltas.length > 0 ? deltas[deltas.length - 1].seq : snap.revision;
    return { document, revision, replayedDeltaCount: deltas.length };
  }

  async function putAssetBlob(hash: string, bytes: Uint8Array): Promise<void> {
    const dir = await resolveOpfsDir();
    if (dir) {
      try {
        const fh = await dir.getFileHandle(`${hash}.bin`, { create: true });
        if (fh.createSyncAccessHandle) {
          const handle = await fh.createSyncAccessHandle();
          try {
            handle.truncate(0);
            handle.write(bytes, { at: 0 });
            handle.flush();
          } finally {
            handle.close();
          }
          return;
        }
      } catch {
        backend = "idb-fallback";
      }
    }

    const db = await openDb();
    const tx = db.transaction([STORE_BLOBS], "readwrite");
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    tx.objectStore(STORE_BLOBS).put({ hash, bytes: copy });
    await txDone(tx);
  }

  async function getAssetBlob(hash: string): Promise<Uint8Array | null> {
    const dir = await resolveOpfsDir();
    if (dir) {
      try {
        const fh = await dir.getFileHandle(`${hash}.bin`, { create: false });
        if (fh.createSyncAccessHandle) {
          const handle = await fh.createSyncAccessHandle();
          try {
            const out = new Uint8Array(handle.getSize());
            handle.read(out, { at: 0 });
            return out;
          } finally {
            handle.close();
          }
        }
        if (fh.getFile) {
          const file = await fh.getFile();
          return new Uint8Array(await file.arrayBuffer());
        }
      } catch {
        // Fall through to IndexedDB fallback store
      }
    }

    const db = await openDb();
    const tx = db.transaction([STORE_BLOBS], "readonly");
    const rec = (await reqToPromise(tx.objectStore(STORE_BLOBS).get(hash))) as
      | { hash: string; bytes: Uint8Array }
      | undefined;
    return rec ? new Uint8Array(rec.bytes) : null;
  }

  async function getQuotaStatus(): Promise<StorageQuotaStatus> {
    await resolveOpfsDir();
    let usageBytes = 0;
    let quotaBytes = 0;
    let persisted = false;
    try {
      const est = deps.estimateQuota
        ? await deps.estimateQuota()
        : typeof navigator !== "undefined" && navigator.storage?.estimate
          ? await navigator.storage.estimate()
          : undefined;
      usageBytes = est?.usage ?? 0;
      quotaBytes = est?.quota ?? 0;

      persisted = deps.isPersisted
        ? await deps.isPersisted()
        : typeof navigator !== "undefined" && navigator.storage?.persisted
          ? await navigator.storage.persisted()
          : false;
    } catch {
      // Ignore restricted storage estimate errors
    }
    return { persisted, usageBytes, quotaBytes, backend };
  }

  async function close(): Promise<void> {
    if (dbPromise) {
      const db = await dbPromise;
      db.close();
      dbPromise = null;
    }
  }

  return {
    init,
    saveBaseSnapshot,
    appendDeltas,
    compact,
    loadRecoveredDocument,
    putAssetBlob,
    getAssetBlob,
    getQuotaStatus,
    close,
  };
}

export type StorageEngine = ReturnType<typeof createStorageEngine>;
