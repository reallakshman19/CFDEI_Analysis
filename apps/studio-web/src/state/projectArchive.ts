import {
  validateDocument,
  type DeltaOp,
  type Generic3dDocument,
} from "@g3d/core-contracts";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

/**
 * Coalesces consecutive transforms or node replacements targeting the same node
 * within a single debounce window while preserving order for other operations.
 */
export function coalesceDeltaOps(ops: ReadonlyArray<DeltaOp>): DeltaOp[] {
  const result: DeltaOp[] = [];
  for (const op of ops) {
    if (op.type === "setTransform") {
      const idx = result.findIndex(
        (prev) => prev.type === "setTransform" && prev.nodeId === op.nodeId
      );
      if (idx >= 0) {
        result[idx] = op;
        continue;
      }
    } else if (op.type === "setNode") {
      const idx = result.findIndex(
        (prev) => prev.type === "setNode" && prev.node.id === op.node.id
      );
      if (idx >= 0) {
        const prev = result[idx] as Extract<DeltaOp, { type: "setNode" }>;
        result[idx] = {
          type: "setNode",
          node: op.node,
          appendToRoot: Boolean(prev.appendToRoot || op.appendToRoot),
        };
        continue;
      }
    }
    result.push(op);
  }
  return result;
}

export function serializeProjectJson(doc: Generic3dDocument): string {
  return JSON.stringify(doc, null, 2);
}

export function parseProjectJson(jsonText: string): Generic3dDocument {
  const parsed: unknown = JSON.parse(jsonText);
  const check = validateDocument(parsed);
  if (!check.ok) {
    throw new Error(`Invalid .g3d.json document: ${check.errors.join("; ")}`);
  }
  return check.doc;
}

export function packProjectZip(
  doc: Generic3dDocument,
  blobs: Record<string, Uint8Array>
): Uint8Array {
  const entries: Record<string, Uint8Array> = {
    "scene.g3d.json": strToU8(serializeProjectJson(doc)),
  };
  for (const [hash, bytes] of Object.entries(blobs)) {
    entries[`assets/${hash}.bin`] = bytes;
  }
  return zipSync(entries, { level: 6 });
}

export function unpackProjectZip(zipBytes: Uint8Array): {
  document: Generic3dDocument;
  blobs: Record<string, Uint8Array>;
} {
  const files = unzipSync(zipBytes);
  const sceneBytes = files["scene.g3d.json"];
  if (!sceneBytes) {
    throw new Error("Invalid .g3d.zip archive: missing scene.g3d.json.");
  }
  const document = parseProjectJson(strFromU8(sceneBytes));
  const blobs: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(files)) {
    if (name.startsWith("assets/") && name.endsWith(".bin")) {
      const hash = name.slice("assets/".length, -".bin".length);
      if (hash.length > 0) {
        blobs[hash] = data;
      }
    }
  }
  return { document, blobs };
}
