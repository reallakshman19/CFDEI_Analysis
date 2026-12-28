import {
  isCancelBufferTriggered,
  postWorkerMessage,
  type FeaMeshSettings,
  type VolumeMeshPayload,
  type WorkerProgress,
  type WorkerRequest,
  type WorkerResponse,
} from "@g3d/core-contracts";
import { GmshMesherSession } from "./mesherSession";

export type GmshWorkerReq =
  | WorkerRequest<"init", null>
  | WorkerRequest<"generateVolumeMesh", { brepBytes: Uint8Array; settings: FeaMeshSettings; faceTagMap: Record<number, string> }>
  | WorkerRequest<"dispose", null>;

const session = new GmshMesherSession();

function collectVolumeMeshTransferables(mesh: VolumeMeshPayload): ArrayBuffer[] {
  const buffers: ArrayBuffer[] = [
    mesh.nodeCoordsF64.buffer as ArrayBuffer,
    mesh.elementConn.buffer as ArrayBuffer,
    mesh.boundaryTriIndices.buffer as ArrayBuffer,
    mesh.boundaryTriToElement.buffer as ArrayBuffer,
    mesh.elementQuality.buffer as ArrayBuffer,
  ];
  for (const pg of mesh.physicalGroups) {
    buffers.push(pg.nodeIndices.buffer as ArrayBuffer);
    if (pg.boundaryTriIds) buffers.push(pg.boundaryTriIds.buffer as ArrayBuffer);
    if (pg.surfaceTris) buffers.push(pg.surfaceTris.buffer as ArrayBuffer);
  }
  return buffers;
}

self.onmessage = async (ev: MessageEvent<GmshWorkerReq>) => {
  const req = ev.data;
  if (isCancelBufferTriggered(req.cancelBuffer)) {
    self.postMessage({
      reqId: req.reqId, kind: "response", ok: false,
      error: { code: "CANCELLED", message: "Meshing cancelled before start." },
    } satisfies WorkerResponse);
    return;
  }

  try {
    if (req.type === "init") {
      await session.init();
      self.postMessage({ reqId: req.reqId, kind: "response", ok: true } satisfies WorkerResponse);
      return;
    }
    if (req.type === "generateVolumeMesh") {
      const emitProgress = (progress: WorkerProgress) => self.postMessage(progress);
      const mesh = await session.generateVolumeMesh(
        req.reqId, req.payload.brepBytes, req.payload.settings, req.payload.faceTagMap, emitProgress, req.cancelBuffer
      );
      postWorkerMessage(
        { reqId: req.reqId, kind: "response", ok: true, result: mesh } satisfies WorkerResponse<VolumeMeshPayload>,
        collectVolumeMeshTransferables(mesh)
      );
      return;
    }
    if (req.type === "dispose") {
      session.dispose();
      self.postMessage({ reqId: req.reqId, kind: "response", ok: true } satisfies WorkerResponse);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({
      reqId: req.reqId, kind: "response", ok: false,
      error: { code: message.includes("[CANCELLED]") ? "CANCELLED" : "MESHER_ERROR", message },
    } satisfies WorkerResponse);
  }
};
