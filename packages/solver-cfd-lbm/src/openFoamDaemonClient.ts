import type {
  OpenFoamDaemonHealth,
  OpenFoamDaemonPort,
  OpenFoamJobHandle,
  OpenFoamJobSubmitOptions,
  OpenFoamStreamEvent,
  OpenFoamVtkSlicePayload,
} from "@g3d/core-contracts";
import { parseVtkPolyDataSlice } from "./openFoamParsers";

/**
 * Pure browser HTTP + Server-Sent Events (SSE) client for the local WSL2 / Linux OpenFOAM daemon.
 * Zero Node.js dependencies; works seamlessly under COOP/COEP cross-origin isolation.
 */
export class OpenFoamDaemonClient implements OpenFoamDaemonPort {
  private baseUrl: string;

  constructor(initialBaseUrl = "http://127.0.0.1:7842") {
    this.baseUrl = initialBaseUrl.replace(/\/+$/, "");
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setBaseUrl(url: string): void {
    this.baseUrl = url.trim().replace(/\/+$/, "");
  }

  async checkHealth(): Promise<OpenFoamDaemonHealth> {
    const resp = await fetch(`${this.baseUrl}/api/health`, { method: "GET" });
    if (!resp.ok) throw new Error(`Daemon health check failed (HTTP ${resp.status}).`);
    return (await resp.json()) as OpenFoamDaemonHealth;
  }

  async submitCaseTar(
    tarBytes: Uint8Array,
    options: OpenFoamJobSubmitOptions
  ): Promise<OpenFoamJobHandle> {
    const bodyCopy = new Uint8Array(tarBytes.byteLength);
    bodyCopy.set(tarBytes);

    const resp = await fetch(`${this.baseUrl}/api/jobs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-tar",
        "X-Case-Name": options.caseName,
        "X-Solver": options.solver,
        "X-Num-Procs": String(Math.max(1, Math.round(options.numProcs ?? 1))),
        "X-Mock-Mode": options.mockMode ? "1" : "0",
      },
      body: bodyCopy,
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      throw new Error(`Failed to submit OpenFOAM job (HTTP ${resp.status}): ${txt}`);
    }
    return (await resp.json()) as OpenFoamJobHandle;
  }

  async streamJob(
    jobId: string,
    onEvent: (ev: OpenFoamStreamEvent) => void,
    signal?: AbortSignal
  ): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/api/jobs/${encodeURIComponent(jobId)}/stream`, {
      method: "GET",
      headers: { Accept: "text/event-stream" },
      signal,
    });
    if (!resp.ok || !resp.body) {
      throw new Error(`Unable to attach to OpenFOAM job stream (HTTP ${resp.status}).`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let splitIdx = buffer.indexOf("\n\n");
        while (splitIdx !== -1) {
          const frame = buffer.slice(0, splitIdx);
          buffer = buffer.slice(splitIdx + 2);
          for (const line of frame.split(/\r?\n/)) {
            if (!line.startsWith("data:")) continue;
            const jsonText = line.slice(5).trim();
            if (!jsonText) continue;
            try {
              onEvent(JSON.parse(jsonText) as OpenFoamStreamEvent);
            } catch {
              // Ignore malformed heartbeat frame
            }
          }
          splitIdx = buffer.indexOf("\n\n");
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  async cancelJob(jobId: string): Promise<void> {
    const resp = await fetch(`${this.baseUrl}/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: "POST",
    });
    if (!resp.ok) throw new Error(`Failed to cancel job ${jobId} (HTTP ${resp.status}).`);
  }

  async fetchSliceVtk(jobId: string): Promise<OpenFoamVtkSlicePayload | null> {
    const resp = await fetch(`${this.baseUrl}/api/jobs/${encodeURIComponent(jobId)}/slice`);
    if (resp.status === 404) return null;
    if (!resp.ok) throw new Error(`Failed to fetch VTK slice (HTTP ${resp.status}).`);
    const vtkText = await resp.text();
    return parseVtkPolyDataSlice(vtkText);
  }

  getSolvedArchiveUrl(jobId: string): string {
    return `${this.baseUrl}/api/jobs/${encodeURIComponent(jobId)}/archive`;
  }
}
