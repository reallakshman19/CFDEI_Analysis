import {
  DEFAULT_MATERIAL_ID,
  IDENTITY_TRANSFORM,
  type ImportedMeshFormat,
  type ImportedMeshNode,
  type MeshBufferPayload,
} from "@g3d/core-contracts";
import { parseStlBytes } from "@g3d/viewport-gpu";

export interface ImportedCadArtifact {
  node: ImportedMeshNode;
  bytes: Uint8Array;
  displayMesh?: MeshBufferPayload;
  summary: string;
}

function hashBytesHex(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const step = Math.max(1, Math.floor(bytes.byteLength / 4096));
  for (let i = 0; i < bytes.byteLength; i += step) {
    h1 = Math.imul(h1 ^ bytes[i], 0x01000193);
    h2 = Math.imul(h2 ^ (bytes[i] + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function detectImportFormat(filename: string): ImportedMeshFormat | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".stl")) return "stl";
  if (lower.endsWith(".step") || lower.endsWith(".stp")) return "step";
  if (lower.endsWith(".brep")) return "brep";
  if (lower.endsWith(".obj")) return "obj";
  if (lower.endsWith(".glb")) return "glb";
  if (lower.endsWith(".3mf")) return "3mf";
  return null;
}

export function importCadBytes(filename: string, bytes: Uint8Array): ImportedCadArtifact {
  const format = detectImportFormat(filename);
  if (!format) {
    throw new Error(`Unsupported CAD/mesh format: "${filename}". Supported: .stl, .step, .brep`);
  }

  const assetHash = hashBytesHex(bytes);
  const cleanName = filename.replace(/\.[^.]+$/, "");
  const id = `imp_${format}_${Date.now().toString(36)}`;

  let displayMesh: MeshBufferPayload | undefined;
  let summary = `Imported ${filename} (${(bytes.byteLength / 1024).toFixed(1)} KB)`;

  if (format === "stl") {
    const parsed = parseStlBytes(bytes, 0.001); // Standard STL mm -> meters
    displayMesh = parsed.mesh;
    summary = `Imported ${parsed.format.toUpperCase()} STL "${cleanName}" (${parsed.triangleCount.toLocaleString()} tris)`;
  } else if (format === "step") {
    const head = new TextDecoder("ascii").decode(bytes.subarray(0, Math.min(64, bytes.byteLength)));
    if (!head.includes("ISO-10303-21")) {
      throw new Error(`File "${filename}" does not contain a valid ISO-10303-21 STEP header.`);
    }
    summary = `Imported STEP "${cleanName}" (${(bytes.byteLength / 1024).toFixed(1)} KB)`;
  }

  const node: ImportedMeshNode = {
    id,
    type: "imported_mesh",
    name: cleanName,
    visible: true,
    transform: IDENTITY_TRANSFORM,
    materialId: DEFAULT_MATERIAL_ID,
    assetHash,
    sourceFormat: format,
    metadata: { originalFilename: filename, byteLength: bytes.byteLength },
  };

  return { node, bytes, displayMesh, summary };
}
