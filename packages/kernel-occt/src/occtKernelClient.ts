import {
  createCancelToken,
  createReqId,
  signalCancelToken,
  type ClashPairResult,
  type EvaluateNodeResult,
  type Generic3dDocument,
  type SolidKernelCapabilities,
  type SolidKernelPort,
  type WorkerCancelToken,
  type WorkerOutboundMessage,
  type WorkerRequest,
} from "@g3d/core-contracts";

interface PendingJob {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  cleanupAbort?: () => void;
}

export class OcctKernelClient implements SolidKernelPort {
  readonly capabilities: SolidKernelCapabilities = {
    kernelId: "occt",
    license: "LGPL-2.1",
    supportsAnalyticFillet: true,
    supportsShell: true,
    supportsScriptNode: false,
    supportsBRepExport: true,
    supportsStepExchange: true,
    supportsClashCheck: true,
  };

  private worker: Worker | null = null;
  private reqSeq = 0;
  private readonly pending = new Map<string, PendingJob>();

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("./occtWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (ev: MessageEvent<WorkerOutboundMessage>) => {
      const msg = ev.data;
      if (msg.kind !== "response") return;
      const job = this.pending.get(msg.reqId);
      if (!job) return;
      this.pending.delete(msg.reqId);
      job.cleanupAbort?.();
      if (msg.ok) job.resolve(msg.result);
      else job.reject(new Error(`[${msg.error?.code ?? "KERNEL_ERROR"}] ${msg.error?.message ?? "Unknown error"}`));
    };
    worker.onerror = (err) => {
      const error = new Error(err.message || "OCCT kernel worker crashed.");
      for (const job of this.pending.values()) { job.cleanupAbort?.(); job.reject(error); }
      this.pending.clear();
    };
    this.worker = worker;
    return worker;
  }

  private call<TResult>(type: string, payload: unknown, signal?: AbortSignal): Promise<TResult> {
    if (signal?.aborted) return Promise.reject(new Error("[CANCELLED] Request aborted before dispatch."));
    const worker = this.ensureWorker();
    const reqId = createReqId("occt");
    const cancelToken: WorkerCancelToken = createCancelToken(reqId);
    this.reqSeq += 1;

    return new Promise<TResult>((resolve, reject) => {
      let cleanupAbort: (() => void) | undefined;
      if (signal) {
        const onAbort = () => {
          signalCancelToken(cancelToken);
          const job = this.pending.get(reqId);
          if (job) { this.pending.delete(reqId); reject(new Error("[CANCELLED] Kernel job aborted.")); }
        };
        signal.addEventListener("abort", onAbort, { once: true });
        cleanupAbort = () => signal.removeEventListener("abort", onAbort);
      }
      this.pending.set(reqId, { resolve: resolve as (v: unknown) => void, reject, cleanupAbort });
      const req: WorkerRequest = { reqId, reqSeq: this.reqSeq, type, payload, cancelBuffer: cancelToken.signalBuffer };
      worker.postMessage(req);
    });
  }

  async init(): Promise<void> { await this.call<void>("init", null); }
  evaluateNode(doc: Generic3dDocument, nodeId: string, signal?: AbortSignal): Promise<EvaluateNodeResult> {
    return this.call<EvaluateNodeResult>("evaluateNode", { doc, nodeId }, signal);
  }
  exportBRep(doc: Generic3dDocument, nodeId: string, format: "brep" | "step", signal?: AbortSignal): Promise<Uint8Array> {
    return this.call<Uint8Array>("exportBRep", { doc, nodeId, format }, signal);
  }
  checkClashes(doc: Generic3dDocument, nodeIds: string[], signal?: AbortSignal): Promise<ClashPairResult[]> {
    return this.call<ClashPairResult[]>("checkClashes", { doc, nodeIds }, signal);
  }
  async dispose(): Promise<void> {
    if (!this.worker) return;
    try { await this.call<void>("dispose", null); } catch { /* ignore */ }
    this.worker.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
