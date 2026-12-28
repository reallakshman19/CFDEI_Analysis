import {
  createReqId,
  toClonedTransferableBuffer,
  type DeltaOp,
  type Generic3dDocument,
  type RecoveredDocumentResult,
  type SnapshotEnvelope,
  type StoragePort,
  type StorageQuotaStatus,
  type WorkerRequest,
  type WorkerResponse,
} from "@g3d/core-contracts";
import { assetCache } from "./assetCache";
import {
  coalesceDeltaOps,
  packProjectZip,
  serializeProjectJson,
} from "./projectArchive";
import {
  AUTOSAVE_DB_NAME,
  AUTOSAVE_DB_VERSION,
  STORE_HANDLES,
  type StorageEngine,
  type StorageRpcPayload,
} from "./storageEngine";

export {
  coalesceDeltaOps,
  packProjectZip,
  parseProjectJson,
  serializeProjectJson,
  unpackProjectZip,
} from "./projectArchive";

export interface PersistenceClientOptions {
  debounceMs?: number;
  engineOverride?: StorageEngine;
  workerFactory?: () => Worker;
  getBaseDocument?: (docId: string) => Generic3dDocument | undefined;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

interface FileSystemFileHandleLike {
  createWritable: () => Promise<{
    write: (data: BlobPart) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

interface SavePickerWindow {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandleLike>;
}

export class PersistenceClient implements StoragePort {
  private readonly debounceMs: number;
  private readonly engineOverride?: StorageEngine;
  private readonly workerFactory?: () => Worker;
  private readonly getBaseDocument?: (docId: string) => Generic3dDocument | undefined;

  private worker: Worker | null = null;
  private seq = 0;
  private readonly pendingRpcs = new Map<string, PendingRpc>();
  private readonly bufferedDeltas = new Map<string, DeltaOp[]>();
  private readonly flushTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private persistenceRequested = false;
  private visibilityBound = false;

  constructor(options: PersistenceClientOptions = {}) {
    this.debounceMs = options.debounceMs ?? 350;
    this.engineOverride = options.engineOverride;
    this.workerFactory = options.workerFactory;
    this.getBaseDocument = options.getBaseDocument;
  }

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      for (const docId of Array.from(this.bufferedDeltas.keys())) {
        void this.flushPendingDeltas(docId, true);
      }
    }
  };

  async init(): Promise<void> {
    if (typeof document !== "undefined" && !this.visibilityBound) {
      document.addEventListener("visibilitychange", this.handleVisibilityChange);
      this.visibilityBound = true;
    }
    if (this.engineOverride) {
      await this.engineOverride.init();
      return;
    }
    this.ensureWorker();
    await this.callWorker({ type: "init" });
  }

  enqueueDeltas(docId: string, ops: DeltaOp[]): void {
    if (ops.length === 0) return;
    const queue = this.bufferedDeltas.get(docId) ?? [];
    queue.push(...ops);
    this.bufferedDeltas.set(docId, coalesceDeltaOps(queue));

    const existingTimer = this.flushTimers.get(docId);
    if (existingTimer) clearTimeout(existingTimer);
    const timer = setTimeout(() => {
      this.flushTimers.delete(docId);
      void this.flushPendingDeltas(docId, false);
    }, this.debounceMs);
    this.flushTimers.set(docId, timer);
  }

  async flushPendingDeltas(docId: string, forceCompact = false): Promise<void> {
    const timer = this.flushTimers.get(docId);
    if (timer) {
      clearTimeout(timer);
      this.flushTimers.delete(docId);
    }
    const ops = this.bufferedDeltas.get(docId);
    this.bufferedDeltas.delete(docId);
    if (ops && ops.length > 0) {
      await this.appendDeltas(docId, ops, this.getBaseDocument?.(docId));
    }
    if (forceCompact) {
      await this.compact(docId);
    }
  }

  async saveBaseSnapshot(doc: Generic3dDocument, revision: number): Promise<void> {
    if (this.engineOverride) {
      await this.engineOverride.saveBaseSnapshot(doc, revision);
      return;
    }
    await this.callWorker({ type: "saveBaseSnapshot", doc, revision });
  }

  async appendDeltas(
    docId: string,
    ops: DeltaOp[],
    baseDocIfMissing?: Generic3dDocument
  ): Promise<{ lastSeq: number; compacted: boolean }> {
    const coalesced = coalesceDeltaOps(ops);
    if (this.engineOverride) {
      return this.engineOverride.appendDeltas(docId, coalesced, baseDocIfMissing);
    }
    return this.callWorker({ type: "appendDeltas", docId, ops: coalesced, baseDocIfMissing });
  }

  async compact(docId: string): Promise<SnapshotEnvelope | null> {
    if (this.engineOverride) return this.engineOverride.compact(docId);
    return this.callWorker({ type: "compact", docId });
  }

  async loadRecoveredDocument(docId: string): Promise<RecoveredDocumentResult | null> {
    if (this.engineOverride) return this.engineOverride.loadRecoveredDocument(docId);
    return this.callWorker({ type: "loadRecoveredDocument", docId });
  }

  async putAssetBlob(hash: string, bytes: Uint8Array): Promise<void> {
    if (this.engineOverride) {
      await this.engineOverride.putAssetBlob(hash, bytes);
      return;
    }
    const copyBuf = toClonedTransferableBuffer(bytes);
    await this.callWorker(
      { type: "putAssetBlob", hash, bytes: new Uint8Array(copyBuf) },
      [copyBuf]
    );
  }

  async getAssetBlob(hash: string): Promise<Uint8Array | null> {
    if (this.engineOverride) return this.engineOverride.getAssetBlob(hash);
    return this.callWorker({ type: "getAssetBlob", hash });
  }

  async getQuotaStatus(): Promise<StorageQuotaStatus> {
    if (this.engineOverride) return this.engineOverride.getQuotaStatus();
    return this.callWorker({ type: "getQuotaStatus" });
  }

  async saveProjectToLocalFile(doc: Generic3dDocument): Promise<"file-handle" | "blob-download"> {
    await this.requestPersistentStorageOnce();
    const hasImported = Object.values(doc.nodes).some((n) => n.type === "imported_mesh");
    const safeName = doc.name.trim().replace(/[^a-zA-Z0-9_-]+/g, "_") || "project";

    let data: BlobPart;
    let filename: string;
    let mimeType: string;

    if (hasImported) {
      const blobs: Record<string, Uint8Array> = {};
      for (const node of Object.values(doc.nodes)) {
        if (node.type === "imported_mesh") {
          const cached = assetCache.getBlob(node.assetHash) ?? (await this.getAssetBlob(node.assetHash));
          if (cached) blobs[node.assetHash] = cached;
        }
      }
      data = toClonedTransferableBuffer(packProjectZip(doc, blobs));
      filename = `${safeName}.g3d.zip`;
      mimeType = "application/zip";
    } else {
      data = serializeProjectJson(doc);
      filename = `${safeName}.g3d.json`;
      mimeType = "application/json";
    }

    const win = globalThis as unknown as SavePickerWindow;
    if (typeof win.showSaveFilePicker === "function") {
      try {
        let handle = await this.loadFileHandle(doc.id);
        if (!handle) {
          handle = await win.showSaveFilePicker({
            suggestedName: filename,
            types: [{ description: "3D Modeller Project", accept: { [mimeType]: [hasImported ? ".g3d.zip" : ".g3d.json"] } }],
          });
          await this.storeFileHandle(doc.id, handle);
        }
        const writable = await handle.createWritable();
        await writable.write(data);
        await writable.close();
        return "file-handle";
      } catch {
        // Fall back to standard Blob download
      }
    }

    const blob = new Blob([data], { type: mimeType });
    const url = URL.createObjectURL(blob);
    try {
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
    } finally {
      URL.revokeObjectURL(url);
    }
    return "blob-download";
  }

  async dispose(): Promise<void> {
    if (typeof document !== "undefined" && this.visibilityBound) {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
      this.visibilityBound = false;
    }
    for (const timer of this.flushTimers.values()) clearTimeout(timer);
    this.flushTimers.clear();
    this.bufferedDeltas.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.engineOverride) {
      await this.engineOverride.close();
    }
  }

  private async requestPersistentStorageOnce(): Promise<void> {
    if (this.persistenceRequested) return;
    this.persistenceRequested = true;
    try {
      if (typeof navigator !== "undefined" && navigator.storage?.persist) {
        await navigator.storage.persist();
      }
    } catch {
      // Non-fatal
    }
  }

  private async storeFileHandle(docId: string, handle: FileSystemFileHandleLike): Promise<void> {
    if (typeof indexedDB === "undefined") return;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(AUTOSAVE_DB_NAME, AUTOSAVE_DB_VERSION);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      const tx = db.transaction([STORE_HANDLES], "readwrite");
      tx.objectStore(STORE_HANDLES).put({ docId, handle });
    } finally {
      db.close();
    }
  }

  private async loadFileHandle(docId: string): Promise<FileSystemFileHandleLike | null> {
    if (typeof indexedDB === "undefined") return null;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(AUTOSAVE_DB_NAME, AUTOSAVE_DB_VERSION);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      const tx = db.transaction([STORE_HANDLES], "readonly");
      const rec = await new Promise<{ handle?: FileSystemFileHandleLike } | undefined>(
        (resolve, reject) => {
          const r = tx.objectStore(STORE_HANDLES).get(docId);
          r.onsuccess = () => resolve(r.result as { handle?: FileSystemFileHandleLike } | undefined);
          r.onerror = () => reject(r.error);
        }
      );
      return rec?.handle ?? null;
    } finally {
      db.close();
    }
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = this.workerFactory
      ? this.workerFactory()
      : new Worker(new URL("./storageWorker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("message", (ev: MessageEvent) => {
      const msg = ev.data as WorkerResponse;
      const pending = this.pendingRpcs.get(msg.reqId);
      if (!pending) return;
      this.pendingRpcs.delete(msg.reqId);
      if (msg.ok) pending.resolve(msg.result);
      else pending.reject(new Error(msg.error?.message ?? "Storage worker error."));
    });
    this.worker = worker;
    return worker;
  }

  private callWorker<T>(payload: StorageRpcPayload, transferables?: Transferable[]): Promise<T> {
    const worker = this.ensureWorker();
    const reqId = createReqId("store");
    this.seq += 1;
    const request: WorkerRequest<StorageRpcPayload["type"], StorageRpcPayload> = {
      reqId,
      reqSeq: this.seq,
      type: payload.type,
      payload,
    };
    return new Promise<T>((resolve, reject) => {
      this.pendingRpcs.set(reqId, { resolve: (v) => resolve(v as T), reject });
      if (transferables && transferables.length > 0) {
        worker.postMessage(request, transferables);
      } else {
        worker.postMessage(request);
      }
    });
  }
}
