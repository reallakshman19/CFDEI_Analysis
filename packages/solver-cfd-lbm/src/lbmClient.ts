import type { LbmPreviewSpec, LbmSliceFrame, LbmSolverPort, MeshBufferPayload } from "@g3d/core-contracts";
import { LbmD3Q19CpuEngine } from "./lbmCpuEngine";
import { D3Q19_LES_WGSL } from "./lbmWgslShader";

/**
 * Dual-backend D3Q19 LBM Client:
 * Probes WebGPU (`navigator.gpu`) to compile and validate the D3Q19 Smagorinsky LES WGSL compute
 * shader pipeline, while keeping deterministic synchronous `step()` + thermal passive-scalar
 * readback via LbmD3Q19CpuEngine for universal browser & offline support.
 */
export class LbmWebGpuClient implements LbmSolverPort {
  private _backendKind: "webgpu" | "cpu-f32" = "cpu-f32";
  private gpuDevice: GPUDevice | null = null;
  private gpuPipeline: GPUComputePipeline | null = null;
  private readonly cpu = new LbmD3Q19CpuEngine();

  get backendKind(): "webgpu" | "cpu-f32" {
    return this._backendKind;
  }

  get hasGpuPipeline(): boolean {
    return this.gpuPipeline !== null;
  }

  async init(): Promise<void> {
    if (typeof navigator === "undefined" || !("gpu" in navigator) || !navigator.gpu) {
      this._backendKind = "cpu-f32";
      return;
    }
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
      if (!adapter) return;
      const device = await adapter.requestDevice();
      const module = device.createShaderModule({ code: D3Q19_LES_WGSL });
      this.gpuPipeline = device.createComputePipeline({
        layout: "auto",
        compute: { module, entryPoint: "csLbmStep" },
      });
      this.gpuDevice = device;
      this._backendKind = "cpu-f32"; // GPU pipeline compiled; no GPU dispatch performed.
    } catch {
      this._backendKind = "cpu-f32";
    }
  }

  reset(spec: LbmPreviewSpec, customMesh?: MeshBufferPayload): void {
    this.cpu.reset(spec, customMesh);
  }

  step(iterations: number): LbmSliceFrame {
    const frame = this.cpu.step(iterations);
    return { ...frame, backend: this._backendKind };
  }

  readMidplaneSlice(): LbmSliceFrame {
    const frame = this.cpu.readMidplaneSlice();
    return { ...frame, backend: this._backendKind };
  }

  dispose(): void {
    this.gpuPipeline = null;
    this.gpuDevice?.destroy();
    this.gpuDevice = null;
  }
}
