import type { WorkerRequest, WorkerResponse } from "@g3d/core-contracts";
import { createStorageEngine, type StorageRpcPayload } from "./storageEngine";

interface WorkerScopeMinimal {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: "message", listener: (ev: MessageEvent) => void): void;
}

const isDedicatedWorkerScope =
  typeof window === "undefined" &&
  typeof self !== "undefined" &&
  typeof (self as unknown as Partial<WorkerScopeMinimal>).postMessage === "function" &&
  typeof (self as unknown as Partial<WorkerScopeMinimal>).addEventListener === "function";

if (isDedicatedWorkerScope) {
  const workerSelf = self as unknown as WorkerScopeMinimal;
  const engine = createStorageEngine();

  workerSelf.addEventListener("message", (event: MessageEvent) => {
    const req = event.data as WorkerRequest<StorageRpcPayload["type"], StorageRpcPayload>;
    void (async () => {
      try {
        let result: unknown;
        const p = req.payload;
        switch (p.type) {
          case "init":
            await engine.init();
            result = true;
            break;
          case "saveBaseSnapshot":
            await engine.saveBaseSnapshot(p.doc, p.revision);
            result = true;
            break;
          case "appendDeltas":
            result = await engine.appendDeltas(p.docId, p.ops, p.baseDocIfMissing);
            break;
          case "compact":
            result = await engine.compact(p.docId);
            break;
          case "loadRecoveredDocument":
            result = await engine.loadRecoveredDocument(p.docId);
            break;
          case "putAssetBlob":
            await engine.putAssetBlob(p.hash, p.bytes);
            result = true;
            break;
          case "getAssetBlob":
            result = await engine.getAssetBlob(p.hash);
            break;
          case "getQuotaStatus":
            result = await engine.getQuotaStatus();
            break;
        }
        const response: WorkerResponse = { reqId: req.reqId, kind: "response", ok: true, result };
        if (p.type === "getAssetBlob" && result instanceof Uint8Array) {
          const copy = new Uint8Array(result.byteLength);
          copy.set(result);
          response.result = copy;
          workerSelf.postMessage(response, [copy.buffer]);
          return;
        }
        workerSelf.postMessage(response);
      } catch (err) {
        const response: WorkerResponse = {
          reqId: req.reqId,
          kind: "response",
          ok: false,
          error: {
            code: "STORAGE_ERROR",
            message: err instanceof Error ? err.message : String(err),
          },
        };
        workerSelf.postMessage(response);
      }
    })();
  });
}
