import * as THREE from "three";

export interface WebglContextHealth {
  status: "healthy" | "lost" | "restoring";
  lossCount: number;
  lastLossIso: string | null;
  lastRestoredIso: string | null;
  maxTextureSize: number;
  gpuRenderer: string;
}

export interface WebglContextGuardCallbacks {
  onLost?: (health: WebglContextHealth) => void;
  onRestored?: (health: WebglContextHealth) => void;
}

/**
 * Marks all Three.js scene geometries, vertex attributes, index buffers, materials,
 * and textures for GPU re-upload after a WebGL2 context restore event.
 */
export function rehydrateSceneGpuResources(scene: THREE.Scene): number {
  let touched = 0;
  scene.traverse((obj) => {
    const geo = (obj as THREE.Mesh).geometry;
    if (geo instanceof THREE.BufferGeometry) {
      for (const attr of Object.values(geo.attributes)) {
        if (attr instanceof THREE.BufferAttribute || attr instanceof THREE.InterleavedBufferAttribute) {
          attr.needsUpdate = true;
          touched += 1;
        }
      }
      if (geo.index) {
        geo.index.needsUpdate = true;
        touched += 1;
      }
    }
    const mat = (obj as THREE.Mesh).material;
    const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
    for (const m of mats) {
      m.needsUpdate = true;
      touched += 1;
      for (const val of Object.values(m)) {
        if (val instanceof THREE.Texture) {
          val.needsUpdate = true;
          touched += 1;
        }
      }
    }
  });
  return touched;
}

/**
 * Intercepts browser `webglcontextlost` and `webglcontextrestored` events on the Three.js
 * canvas, preventing permanent canvas blanking, restoring renderer & scene GPU state, and
 * exposing `simulateContextLoss()` via `WEBGL_lose_context` for QA verification.
 */
export class WebglContextGuard {
  private health: WebglContextHealth;
  private loseExt: WEBGL_lose_context | null = null;
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly renderer: THREE.WebGLRenderer | null,
    private readonly scene: THREE.Scene,
    private readonly callbacks: WebglContextGuardCallbacks = {}
  ) {
    const { maxTextureSize, gpuRenderer, loseExt } = this.probeContextInfo();
    this.loseExt = loseExt;
    this.health = {
      status: "healthy",
      lossCount: 0,
      lastLossIso: null,
      lastRestoredIso: null,
      maxTextureSize,
      gpuRenderer,
    };
    this.canvas.addEventListener("webglcontextlost", this.handleLost, false);
    this.canvas.addEventListener("webglcontextrestored", this.handleRestored, false);
  }

  get isContextLost(): boolean {
    return this.health.status !== "healthy";
  }

  getHealth(): WebglContextHealth {
    return { ...this.health };
  }

  /** Triggers a controlled browser WebGL context loss via `WEBGL_lose_context` for QA/testing. */
  simulateContextLoss(autoRestoreMs = 800): boolean {
    if (!this.loseExt) return false;
    this.loseExt.loseContext();
    if (autoRestoreMs > 0) {
      setTimeout(() => {
        if (!this.disposed) this.loseExt?.restoreContext();
      }, autoRestoreMs);
    }
    return true;
  }

  /** Requests immediate context restore if `WEBGL_lose_context` is active. */
  requestRestore(): void {
    this.loseExt?.restoreContext();
  }

  private probeContextInfo(): {
    maxTextureSize: number;
    gpuRenderer: string;
    loseExt: WEBGL_lose_context | null;
  } {
    try {
      const gl = this.renderer?.getContext();
      if (!gl) return { maxTextureSize: 0, gpuRenderer: "headless", loseExt: null };
      const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const gpuRenderer = dbg
        ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "WebGL2")
        : String(gl.getParameter(gl.RENDERER) || "WebGL2");
      const loseExt = gl.getExtension("WEBGL_lose_context");
      return { maxTextureSize, gpuRenderer, loseExt };
    } catch {
      return { maxTextureSize: 0, gpuRenderer: "unknown", loseExt: null };
    }
  }

  private readonly handleLost = (event: Event): void => {
    // Critical: calling preventDefault() instructs the browser to restore the WebGL context
    event.preventDefault();
    if (this.disposed) return;
    this.health = {
      ...this.health,
      status: "lost",
      lossCount: this.health.lossCount + 1,
      lastLossIso: new Date().toISOString(),
    };
    this.callbacks.onLost?.(this.getHealth());
  };

  private readonly handleRestored = (): void => {
    if (this.disposed) return;
    this.health = { ...this.health, status: "restoring" };
    if (this.renderer) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    rehydrateSceneGpuResources(this.scene);
    const info = this.probeContextInfo();
    this.loseExt = info.loseExt;
    this.health = {
      ...this.health,
      status: "healthy",
      lastRestoredIso: new Date().toISOString(),
      maxTextureSize: info.maxTextureSize || this.health.maxTextureSize,
      gpuRenderer: info.gpuRenderer || this.health.gpuRenderer,
    };
    this.callbacks.onRestored?.(this.getHealth());
  };

  dispose(): void {
    this.disposed = true;
    this.canvas.removeEventListener("webglcontextlost", this.handleLost, false);
    this.canvas.removeEventListener("webglcontextrestored", this.handleRestored, false);
  }
}
