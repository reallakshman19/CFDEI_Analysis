import {
  createCancelToken,
  createReqId,
  toClonedTransferableBuffer,
  type FeaMeshSettings,
  type MesherPort,
  type VolumeMeshPayload,
  type WorkerCancelToken,
  type WorkerOutboundMessage,
  type WorkerProgress,
  type WorkerRequest,
} from "@g3d/core-contracts";

interface PendingMesherJob {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  onProgress?: (ev: WorkerProgress) => void;
}

export class GmshMesherClient implements MesherPort {
  private worker: Worker | null = null;
  private reqSeq = 0;
  private readonly pending = new Map<string, PendingMesherJob>();

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("./gmshWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (ev: MessageEvent<WorkerOutboundMessage>) => {
      const msg = ev.data;
      const job = this.pending.get(msg.reqId);
      if (!job) return;
      if (msg.kind === "progress") { job.onProgress?.(msg); return; }
      this.pending.delete(msg.reqId);
      if (msg.ok) job.resolve(msg.result);
      else {
        const errMsg = `[${msg.error?.code ?? "MESHER_ERROR"}] ${msg.error?.message ?? "Unknown error"}`;
        if (/memory access out of bounds|RuntimeError|OutOfMemory|unreachable/i.test(errMsg)) {
          worker.terminate();
          if (this.worker === worker) this.worker = null;
        }
        job.reject(new Error(errMsg));
      }
    };
    worker.onerror = (err) => {
      const error = new Error(err.message || "Gmsh mesher worker crashed.");
      worker.terminate();
      if (this.worker === worker) this.worker = null;
      for (const job of this.pending.values()) job.reject(error);
      this.pending.clear();
    };
    this.worker = worker;
    return worker;
  }

  private dispatch<TResult>(
    type: string,
    payload: unknown,
    transferables: Transferable[] = [],
    onProgress?: (ev: WorkerProgress) => void,
    cancel?: WorkerCancelToken
  ): Promise<TResult> {
    const worker = this.ensureWorker();
    const reqId = cancel?.reqId ?? createReqId("gmsh");
    const token = cancel ?? createCancelToken(reqId);
    this.reqSeq += 1;
    return new Promise<TResult>((resolve, reject) => {
      this.pending.set(reqId, { resolve: resolve as (v: unknown) => void, reject, onProgress });
      const req: WorkerRequest = { reqId, reqSeq: this.reqSeq, type, payload, cancelBuffer: token.signalBuffer };
      worker.postMessage(req, transferables);
    });
  }

  async init(): Promise<void> { await this.dispatch<void>("init", null); }

  generateVolumeMesh(
    brepBytes: Uint8Array,
    settings: FeaMeshSettings,
    faceTagMap: Record<number, string>,
    onProgress?: (event: WorkerProgress) => void,
    cancel?: WorkerCancelToken
  ): Promise<VolumeMeshPayload> {
    const clonedBuf = toClonedTransferableBuffer(brepBytes);
    return this.dispatch<VolumeMeshPayload>(
      "generateVolumeMesh", { brepBytes: new Uint8Array(clonedBuf), settings, faceTagMap },
      [clonedBuf], onProgress, cancel
    );
  }

  async dispose(): Promise<void> {
    if (!this.worker) return;
    try { await this.dispatch<void>("dispose", null); } catch { /* ignore */ }
    this.worker.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
