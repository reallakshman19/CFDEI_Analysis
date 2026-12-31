
/** Practical 32-bit WASM browser linear-memory soft ceiling (1.35 GB) & hard cap (2.0 GB). */
export const WASM32_SOFT_HEAP_BUDGET_BYTES = 1.35 * 1024 * 1024 * 1024;
export const WASM32_HARD_HEAP_BUDGET_BYTES = 2.0 * 1024 * 1024 * 1024;

export type SolidWasmSolveMode =
  | "linear_static"
  | "modal"
  | "j2_plasticity"
  | "total_lagrangian"
  | "linear_buckling"
  | "contact_al";

export type ShellWasmSolveMode = "static" | "modal_band" | "aiv_3d_psd" | "sturm_audit";

export interface WasmHeapEstimate {
  solverLabel: string;
  dofCount: number;
  estimatedPeakBytes: number;
  budgetBytes: number;
  utilizationRatio: number;
  safe: boolean;
  remediation?: string;
}

export interface WasmHeapTelemetry {
  budgetBytes: number;
  deviceMemoryGb: number | null;
  jsHeapUsedBytes: number | null;
  wasmLinearBytes: number | null;
}

/**
 * Structured pre-flight error thrown BEFORE calling into Rust WASM when peak linear memory
 * would risk an unrecoverable wasm32 out-of-memory tab crash.
 */
export class WasmMemoryGuardError extends Error {
  readonly code = "WASM_HEAP_BUDGET_EXCEEDED";
  readonly estimate: WasmHeapEstimate;

  constructor(estimate: WasmHeapEstimate) {
    const estMb = (estimate.estimatedPeakBytes / (1024 * 1024)).toFixed(0);
    const budMb = (estimate.budgetBytes / (1024 * 1024)).toFixed(0);
    super(
      `[WASM Heap Guardrail] ${estimate.solverLabel} (${estimate.dofCount.toLocaleString()} DOFs) requires ~${estMb} MB peak RAM, exceeding safe browser budget (${budMb} MB). ${estimate.remediation ?? "Coarsen mesh or export deck for desktop/HPC."}`
    );
    this.name = "WasmMemoryGuardError";
    this.estimate = estimate;
  }
}

/**
 * Resolves a safe browser WASM linear-memory budget using `navigator.deviceMemory` when available
 * (30% of reported host RAM, clamped to [512 MB, 1.35 GB]) or an explicit override.
 */
export function resolveBrowserWasmBudgetBytes(overrideBytes?: number): number {
  if (overrideBytes !== undefined && Number.isFinite(overrideBytes) && overrideBytes > 0) {
    return Math.min(WASM32_HARD_HEAP_BUDGET_BYTES, overrideBytes);
  }
  const nav = typeof navigator !== "undefined" ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  if (nav && typeof nav.deviceMemory === "number" && Number.isFinite(nav.deviceMemory) && nav.deviceMemory > 0) {
    const thirtyPct = nav.deviceMemory * 1024 * 1024 * 1024 * 0.3;
    return Math.max(512 * 1024 * 1024, Math.min(WASM32_SOFT_HEAP_BUDGET_BYTES, thirtyPct));
  }
  return WASM32_SOFT_HEAP_BUDGET_BYTES;
}

export function getWasmHeapTelemetry(wasmLinearBytes: number | null = null): WasmHeapTelemetry {
  const nav = typeof navigator !== "undefined" ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const perf = typeof performance !== "undefined" ? (performance as Performance & { memory?: { usedJSHeapSize?: number } }) : undefined;
  return {
    budgetBytes: resolveBrowserWasmBudgetBytes(),
    deviceMemoryGb: nav && typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    jsHeapUsedBytes: perf?.memory && typeof perf.memory.usedJSHeapSize === "number" ? perf.memory.usedJSHeapSize : null,
    wasmLinearBytes,
  };
}

/**
 * Conservative uncalibrated resource screen (not a measured guarantee). Estimates peak 32-bit WASM linear memory for 3D Tet4/Tet10 supernodal sparse Cholesky /
 * nonlinear Newton-Raphson / eigenvalue buckling solves.
 */
export function estimateTetSolidSolveBytes(
  nodeCount: number,
  elemCount: number,
  elementType: "tet4" | "tet10" | "quad4",
  mode: SolidWasmSolveMode,
  budgetOverrideBytes?: number
): WasmHeapEstimate {
  const dofCount = Math.max(0, Math.floor(nodeCount)) * 3;
  const isTet10 = elementType === "tet10";
  const nnzPerRow = isTet10 ? 85 : 45;
  // 3D supernodal sparse Cholesky fill-in scales roughly as O(N^1.35)
  const fillFactor = Math.max(3.5, Math.min(24.0, 0.32 * Math.pow(Math.max(100, dofCount), 0.34)));
  const factorBytes = dofCount * nnzPerRow * fillFactor * 8;

  // Mode-specific extra memory (GP state history, Krylov/subspace vectors, K_G + K_0)
  const modeMult: Record<SolidWasmSolveMode, number> = {
    linear_static: 1.35,
    modal: 1.75,
    j2_plasticity: 1.95,
    total_lagrangian: 2.05,
    linear_buckling: 2.15,
    contact_al: 1.85,
  };
  const gpStateBytes = mode === "j2_plasticity" ? elemCount * (isTet10 ? 4 : 1) * 160 : 0;
  const baseOverhead = 48 * 1024 * 1024; // WASM runtime + Rayon thread stacks
  const estimatedPeakBytes = Math.round(baseOverhead + factorBytes * modeMult[mode] + gpStateBytes);
  const budgetBytes = resolveBrowserWasmBudgetBytes(budgetOverrideBytes);

  return {
    solverLabel: `3D ${isTet10 ? "Tet10" : "Tet4"} ${mode}`,
    dofCount,
    estimatedPeakBytes,
    budgetBytes,
    utilizationRatio: Number((estimatedPeakBytes / budgetBytes).toFixed(3)),
    safe: Number.isFinite(estimatedPeakBytes) && estimatedPeakBytes <= budgetBytes,
    remediation:
      "Switch mesh preset to 'draft'/'standard', use Tet4 order-1, or export CalculiX .inp for desktop solving.",
  };
}

/**
 * Conservative uncalibrated resource screen (not a measured guarantee). Estimates peak 32-bit WASM linear memory for 3D MITC4 thin-shell sub-models
 * (static, indefinite sp_lu modal bands, 3D AIV cross-modal tensor PSD, and RCM Sturm banded LDL^T).
 */
export function estimateShellSubmodelBytes(
  nodeCount: number,
  quadCount: number,
  mode: ShellWasmSolveMode,
  numExtractedModes = 15,
  budgetOverrideBytes?: number
): WasmHeapEstimate {
  const dofCount = Math.max(0, Math.floor(nodeCount)) * 6;
  // Indefinite sp_lu on 2D shell manifold has lower fill-in than 3D volume Tets
  const fillFactor = Math.max(4.0, Math.min(18.0, 0.45 * Math.pow(Math.max(100, dofCount), 0.28)));
  const luBytes = dofCount * 54 * fillFactor * (mode === "static" ? 8 : 16);
  const modalBytes =
    mode === "aiv_3d_psd"
      ? dofCount * numExtractedModes * 16 + nodeCount * numExtractedModes * 6 * 8 + quadCount * numExtractedModes * 8
      : mode === "modal_band"
        ? dofCount * numExtractedModes * 16
        : 0;
  // RCM Sturm banded LDL^T buffer (~dofCount * halfBandwidth * 8, where halfBw ~ 6 * sqrt(nodeCount))
  const sturmBytes =
    mode === "modal_band" || mode === "aiv_3d_psd" || mode === "sturm_audit"
      ? dofCount * Math.max(60, Math.round(6 * Math.sqrt(Math.max(16, nodeCount)) * 2.2)) * 8
      : 0;

  const estimatedPeakBytes = Math.round(32 * 1024 * 1024 + luBytes + modalBytes + sturmBytes);
  const budgetBytes = resolveBrowserWasmBudgetBytes(budgetOverrideBytes);

  return {
    solverLabel: `MITC4 Shell ${mode}`,
    dofCount,
    estimatedPeakBytes,
    budgetBytes,
    utilizationRatio: Number((estimatedPeakBytes / budgetBytes).toFixed(3)),
    safe: Number.isFinite(estimatedPeakBytes) && estimatedPeakBytes <= budgetBytes,
    remediation: "Reduce O-grid nCirc/nRings refinement or narrow the AIV frequency sweep band.",
  };
}

/**
 * Conservative uncalibrated resource screen (not a measured guarantee). Estimates peak 32-bit WASM memory for sparse 2N x 2N faer::sp_lu() branched acoustic sweeps.
 */
export function estimateAcousticNetworkBytes(
  nodeCount: number,
  freqSteps: number,
  budgetOverrideBytes?: number
): WasmHeapEstimate {
  const dim = Math.max(2, Math.floor(nodeCount)) * 2;
  // 1D/3D piping graph is very sparse (~6 nonzeros/row in 2N real-equivalent form)
  const luPerThreadBytes = dim * 6 * 12 * 8;
  const sweepResultBytes = Math.max(1, freqSteps) * nodeCount * 8 * 2;
  const estimatedPeakBytes = Math.round(24 * 1024 * 1024 + luPerThreadBytes * 4 + sweepResultBytes);
  const budgetBytes = resolveBrowserWasmBudgetBytes(budgetOverrideBytes);

  return {
    solverLabel: "Sparse 2N×2N Acoustic Network",
    dofCount: dim,
    estimatedPeakBytes,
    budgetBytes,
    utilizationRatio: Number((estimatedPeakBytes / budgetBytes).toFixed(3)),
    safe: Number.isFinite(estimatedPeakBytes) && estimatedPeakBytes <= budgetBytes,
    remediation: "Reduce frequency sweep steps or simplify redundant inline pipe nodes.",
  };
}

/** Throws `WasmMemoryGuardError` if the estimated solve exceeds the safe WASM32 heap budget. */
export function assertWasmHeapSafe(estimate: WasmHeapEstimate): WasmHeapEstimate {
  if (!estimate.safe) {
    throw new WasmMemoryGuardError(estimate);
  }
  return estimate;
}
