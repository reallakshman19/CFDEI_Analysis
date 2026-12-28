import type { NonlinearPipeStressSpec } from "@g3d/core-contracts";
import { solvePipeStressWasmCandidate } from "./pipeStressWasmCandidate";
self.onmessage = async (ev: MessageEvent<NonlinearPipeStressSpec>) => {
  try { self.postMessage({ result: await solvePipeStressWasmCandidate(ev.data) }); }
  catch (e) { self.postMessage({ error: e instanceof Error ? e.message : String(e) }); }
};
