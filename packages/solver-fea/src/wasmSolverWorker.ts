export type RustFeaWasmExports = typeof import("./wasm-pkg/fea_kernel_rs.js");

let wasmPromise: Promise<RustFeaWasmExports> | null = null;

export async function ensureRustFeaWasm(): Promise<RustFeaWasmExports> {
  if (!wasmPromise) {
    wasmPromise = (async () => {
      const mod = await import("./wasm-pkg/fea_kernel_rs.js");
      await mod.default();
      if (typeof SharedArrayBuffer !== "undefined" && globalThis.crossOriginIsolated) {
        const threads = Math.max(1, Math.min(navigator.hardwareConcurrency || 4, 8));
        if (typeof mod.initThreadPool === "function") await mod.initThreadPool(threads);
      }
      return mod;
    })().catch((err) => {
      wasmPromise = null;
      throw err;
    });
  }
  return wasmPromise;
}

export async function executeRustStaticSolve(
  nodeCoordsF64: Float64Array,
  elemConnU32: Uint32Array,
  config: unknown
) {
  const wasm = await ensureRustFeaWasm();
  const t0 = performance.now();
  const handle = wasm.run_linear_static_wasm(nodeCoordsF64, elemConnU32, config);
  try {
    const summary = handle.summary();
    const displacements = handle.take_displacements();
    const stressTensor = handle.take_stress_tensor();
    const principals = handle.take_principals();
    const vonMises = handle.take_von_mises();
    const tresca = handle.take_tresca();
    const safetyFactor = handle.take_safety_factor();
    const stressError = handle.take_stress_error();
    return {
      summary: { ...summary, solve_time_ms: Number((performance.now() - t0).toFixed(2)) },
      buffers: { displacements, stressTensor, principals, vonMises, tresca, safetyFactor, stressError },
      transferables: [
        displacements.buffer, stressTensor.buffer, principals.buffer,
        vonMises.buffer, tresca.buffer, safetyFactor.buffer, stressError.buffer,
      ] as ArrayBuffer[],
    };
  } finally {
    handle.free();
  }
}
