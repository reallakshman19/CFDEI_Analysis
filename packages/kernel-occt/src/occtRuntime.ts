import { setOC } from "replicad";
import initOC from "replicad-opencascadejs/src/replicad_single.js";
// @ts-expect-error Vite ?url asset import keeps the WASM external and build-fingerprinted
import wasmUrl from "replicad-opencascadejs/src/replicad_single.wasm?url";
import { loadOcctWasm } from "./occtWasmLoader";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type OcctInstance = any;

let ocPromise: Promise<OcctInstance> | null = null;
let ocCached: OcctInstance | null = null;

export async function initializeOcct(): Promise<OcctInstance> {
  if (ocCached) return ocCached;
  if (!ocPromise) {
    const initFactory = initOC as unknown as (opts?: Record<string, unknown>) => Promise<OcctInstance>;
    // Resolve relative asset URLs against the worker module, not the document or site root.
    const url = new URL(wasmUrl, import.meta.url).href;
    ocPromise = loadOcctWasm(url)
      .then((wasmBinary) => initFactory({ wasmBinary, locateFile: () => url }))
      .then((oc: OcctInstance) => {
        setOC(oc);
        ocCached = oc;
        return oc;
      })
      .catch((err: unknown) => {
        ocPromise = null;
        throw err;
      });
  }
  return ocPromise;
}

export function getWasmHeapCapacityBytes(oc: OcctInstance): number | null {
  const bytes = (oc?.HEAPU8 ?? oc?.HEAP8)?.buffer?.byteLength;
  return typeof bytes === "number" && Number.isFinite(bytes) && bytes > 0 ? bytes : null;
}

export function cleanShapeTessellation(oc: OcctInstance, wrappedShape: unknown): void {
  if (oc?.BRepTools?.Clean) {
    oc.BRepTools.Clean(wrappedShape, true);
  }
}

export function writeWrappedShapeToBRepBytes(
  oc: OcctInstance,
  wrappedShape: unknown
): Uint8Array | undefined {
  if (!oc?.BRepTools || !oc?.FS) return undefined;
  const filename = `/tmp_export_${Date.now()}_${Math.random().toString(36).slice(2)}.brep`;
  let progress: { delete?: () => void } | null = null;
  try {
    if (typeof oc.BRepTools.Write_3 === "function" && typeof oc.Message_ProgressRange_1 === "function") {
      progress = new oc.Message_ProgressRange_1();
      oc.BRepTools.Write_3(wrappedShape, filename, progress);
    } else if (typeof oc.BRepTools.Write_2 === "function") {
      oc.BRepTools.Write_2(wrappedShape, filename);
    } else if (typeof oc.BRepTools.Write === "function") {
      oc.BRepTools.Write(wrappedShape, filename);
    } else {
      return undefined;
    }
    const raw: Uint8Array = oc.FS.readFile(filename);
    return new Uint8Array(raw);
  } catch {
    return undefined;
  } finally {
    progress?.delete?.();
    try {
      oc.FS.unlink(filename);
    } catch {
      // Ignore cleanup race
    }
  }
}
