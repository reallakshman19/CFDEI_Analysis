import { createReqId, type WorkerRequest, type WorkerResponse } from "@g3d/core-contracts";
import type { BenchmarkBuildRequest, BenchmarkBuildResult } from "./benchmarkMeshWorker";

export async function generateBenchmarkMeshOffThread(
  targetTriangles = 1_000_000,
  sizeMeters = 2.0
): Promise<BenchmarkBuildResult> {
  const worker = new Worker(new URL("./benchmarkMeshWorker.ts", import.meta.url), { type: "module" });
  return new Promise<BenchmarkBuildResult>((resolve, reject) => {
    const reqId = createReqId("bench");
    const cleanup = () => { worker.onmessage = null; worker.onerror = null; worker.terminate(); };
    worker.onmessage = (ev: MessageEvent<WorkerResponse<BenchmarkBuildResult>>) => {
      if (ev.data.reqId !== reqId) return;
      cleanup();
      if (ev.data.ok && ev.data.result) resolve(ev.data.result);
      else reject(new Error(ev.data.error?.message ?? "Benchmark mesh generation failed."));
    };
    worker.onerror = (err) => { cleanup(); reject(new Error(err.message || "Benchmark worker crashed.")); };
    const req: WorkerRequest<"buildBenchmark", BenchmarkBuildRequest> = {
      reqId, reqSeq: 1, type: "buildBenchmark", payload: { targetTriangles, sizeMeters },
    };
    worker.postMessage(req);
  });
}
