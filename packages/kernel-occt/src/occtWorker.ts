import {
  cloneMeshBufferPayload,
  isCancelBufferTriggered,
  postWorkerMessage,
  toClonedTransferableBuffer,
  type ClashPairResult,
  type EvaluateNodeResult,
  type Generic3dDocument,
  type WorkerRequest,
  type WorkerResponse,
} from "@g3d/core-contracts";
import { OcctKernelSession } from "./session";

export type OcctWorkerReq =
  | WorkerRequest<"init", null>
  | WorkerRequest<"evaluateNode", { doc: Generic3dDocument; nodeId: string; includeBRepBytes?: boolean }>
  | WorkerRequest<"exportBRep", { doc: Generic3dDocument; nodeId: string; format: "brep" | "step" }>
  | WorkerRequest<"checkClashes", { doc: Generic3dDocument; nodeIds: string[] }>
  | WorkerRequest<"dispose", null>;

const session = new OcctKernelSession();

self.onmessage = async (ev: MessageEvent<OcctWorkerReq>) => {
  const req = ev.data;
  if (isCancelBufferTriggered(req.cancelBuffer)) {
    self.postMessage({
      reqId: req.reqId, kind: "response", ok: false,
      error: { code: "CANCELLED", message: "Kernel request cancelled before execution." },
    } satisfies WorkerResponse);
    return;
  }

  try {
    if (req.type === "init") {
      await session.init();
      self.postMessage({ reqId: req.reqId, kind: "response", ok: true } satisfies WorkerResponse);
      return;
    }
    if (req.type === "evaluateNode") {
      const result = await session.evaluateNode(req.payload.doc, req.payload.nodeId, undefined, req.payload.includeBRepBytes ?? false);
      const { cloned, transferables } = cloneMeshBufferPayload(result.mesh);
      let brepBytes: Uint8Array | undefined;
      if (result.brepBytes) {
        const brepBuf = toClonedTransferableBuffer(result.brepBytes);
        brepBytes = new Uint8Array(brepBuf);
        transferables.push(brepBuf);
      }
      postWorkerMessage(
        { reqId: req.reqId, kind: "response", ok: true, result: { ...result, mesh: cloned, brepBytes } } satisfies WorkerResponse<EvaluateNodeResult>,
        transferables
      );
      return;
    }
    if (req.type === "exportBRep") {
      const bytes = await session.exportBRep(req.payload.doc, req.payload.nodeId, req.payload.format);
      const buf = toClonedTransferableBuffer(bytes);
      postWorkerMessage({ reqId: req.reqId, kind: "response", ok: true, result: new Uint8Array(buf) } satisfies WorkerResponse<Uint8Array>, [buf]);
      return;
    }
    if (req.type === "checkClashes") {
      const clashes = await session.checkClashes(req.payload.doc, req.payload.nodeIds);
      self.postMessage({ reqId: req.reqId, kind: "response", ok: true, result: clashes } satisfies WorkerResponse<ClashPairResult[]>);
      return;
    }
    if (req.type === "dispose") {
      session.dispose();
      self.postMessage({ reqId: req.reqId, kind: "response", ok: true } satisfies WorkerResponse);
    }
  } catch (err) {
    self.postMessage({
      reqId: req.reqId, kind: "response", ok: false,
      error: { code: "KERNEL_ERROR", message: err instanceof Error ? err.message : String(err) },
    } satisfies WorkerResponse);
  }
};
