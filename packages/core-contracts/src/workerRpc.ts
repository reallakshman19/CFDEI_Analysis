import type { MeshBufferPayload } from "./basePayloads";

export type WorkerErrorCode =
  | "TIMEOUT"
  | "CANCELLED"
  | "INVALID_PAYLOAD"
  | "MEMORY_LIMIT"
  | "KERNEL_ERROR"
  | "MESHER_ERROR"
  | "SOLVER_ERROR"
  | "STORAGE_ERROR"
  | "EXPORT_ERROR"
  | "UNKNOWN";

export interface WorkerRpcError {
  code: WorkerErrorCode;
  message: string;
}

export interface WorkerCancelToken {
  reqId: string;
  signalBuffer?: SharedArrayBuffer;
}

export interface WorkerRequest<TType extends string = string, TPayload = unknown> {
  reqId: string;
  reqSeq: number;
  type: TType;
  payload: TPayload;
  cancelBuffer?: SharedArrayBuffer;
}

export interface WorkerCancelMessage {
  reqId: string;
  kind: "cancel";
}

export interface WorkerProgress {
  reqId: string;
  kind: "progress";
  progress: number;
  stage?: string;
  detail?: string;
}

export interface WorkerResponse<TResult = unknown> {
  reqId: string;
  kind: "response";
  ok: boolean;
  result?: TResult;
  error?: WorkerRpcError;
}

export type WorkerOutboundMessage<TResult = unknown> =
  | WorkerProgress
  | WorkerResponse<TResult>;

let nextReqCounter = 0;

export function createReqId(prefix = "rpc"): string {
  nextReqCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${nextReqCounter}`;
}

export function isSharedArrayBufferSupported(): boolean {
  return (
    typeof SharedArrayBuffer !== "undefined" &&
    (typeof globalThis.crossOriginIsolated === "boolean"
      ? globalThis.crossOriginIsolated
      : true)
  );
}

export function createCancelToken(reqId: string): WorkerCancelToken {
  if (!isSharedArrayBufferSupported()) {
    return { reqId };
  }
  const signalBuffer = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
  Atomics.store(new Int32Array(signalBuffer), 0, 0);
  return { reqId, signalBuffer };
}

export function signalCancelToken(token: WorkerCancelToken): void {
  if (!token.signalBuffer) return;
  Atomics.store(new Int32Array(token.signalBuffer), 0, 1);
}

export function isCancelBufferTriggered(signalBuffer?: SharedArrayBuffer): boolean {
  if (!signalBuffer) return false;
  return Atomics.load(new Int32Array(signalBuffer), 0) !== 0;
}

export function toClonedTransferableBuffer(view: ArrayBufferView): ArrayBuffer {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function cloneMeshBufferPayload(payload: MeshBufferPayload): {
  cloned: MeshBufferPayload;
  transferables: ArrayBuffer[];
} {
  const posBuf = toClonedTransferableBuffer(payload.positions);
  const normBuf = toClonedTransferableBuffer(payload.normals);
  const idxBuf = toClonedTransferableBuffer(payload.indices);
  const transferables: ArrayBuffer[] = [posBuf, normBuf, idxBuf];

  const cloned: MeshBufferPayload = {
    positions: new Float32Array(posBuf),
    normals: new Float32Array(normBuf),
    indices: new Uint32Array(idxBuf),
  };

  if (payload.uvs) {
    const uvBuf = toClonedTransferableBuffer(payload.uvs);
    cloned.uvs = new Float32Array(uvBuf);
    transferables.push(uvBuf);
  }
  if (payload.faceGroupIds) {
    const fgBuf = toClonedTransferableBuffer(payload.faceGroupIds);
    cloned.faceGroupIds = new Uint32Array(fgBuf);
    transferables.push(fgBuf);
  }
  if (payload.edgePositions) {
    const epBuf = toClonedTransferableBuffer(payload.edgePositions);
    cloned.edgePositions = new Float32Array(epBuf);
    transferables.push(epBuf);
  }
  if (payload.edgeGroupIds) {
    const egBuf = toClonedTransferableBuffer(payload.edgeGroupIds);
    cloned.edgeGroupIds = new Uint32Array(egBuf);
    transferables.push(egBuf);
  }

  return { cloned, transferables };
}

export function isDetachedBuffer(buf: ArrayBufferLike): boolean {
  return buf.byteLength === 0;
}

export function postWorkerMessage(message: unknown, transfer: Transferable[] = []): void {
  (globalThis as unknown as { postMessage(msg: unknown, transfer?: Transferable[]): void }).postMessage(
    message,
    transfer
  );
}
