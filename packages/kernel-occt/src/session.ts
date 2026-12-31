import type { ClashPairResult, EvaluateNodeResult, Generic3dDocument, SolidNode } from "@g3d/core-contracts";
import type { AnyShape, Shape3D } from "replicad";
import { aabbOverlap, buildNodeCacheKey, checkBooleanVolumeConservation, hashStringHex } from "./invariants";
import {
  cleanShapeTessellation,
  getWasmHeapCapacityBytes,
  initializeOcct,
  writeWrappedShapeToBRepBytes,
  type OcctInstance,
} from "./occtRuntime";
import { buildBooleanShape, buildPrimitiveShape } from "./shapeBuilders";
import {
  measureSolidProperties,
  tessellateSolidForDisplay,
  type MeasuredMassProperties,
  type TessellationSettings,
} from "./tessellation";

interface CachedBodyEntry {
  cacheKey: string;
  contentHash: string;
  generation: number;
  shape: Shape3D;
  mass: MeasuredMassProperties;
  meshKey: string | null;
  lastEval: EvaluateNodeResult | null;
  brepBytes?: Uint8Array;
}

const DEFAULT_TESS: TessellationSettings = { tolerance: 0.002, angularTolerance: 0.25 };

export class OcctKernelSession {
  private readonly cache = new Map<string, CachedBodyEntry>();
  private generation = 0;
  private peakWasmHeapBytes: number | null = null;
  private oc: OcctInstance | null = null;

  async init(): Promise<void> {
    this.oc = await initializeOcct();
    this.sampleHeap();
  }

  private sampleHeap(): void {
    const cap = getWasmHeapCapacityBytes(this.oc);
    if (cap !== null) this.peakWasmHeapBytes = Math.max(this.peakWasmHeapBytes ?? 0, cap);
  }

  private ensureShapeEntry(
    doc: Generic3dDocument,
    nodeId: string,
    visiting = new Set<string>()
  ): CachedBodyEntry {
    if (visiting.has(nodeId)) throw new Error(`Circular dependency in scene graph at "${nodeId}".`);
    const node: SolidNode | undefined = doc.nodes[nodeId];
    if (!node) throw new Error(`Node "${nodeId}" not found in document.`);
    if (node.type !== "primitive" && node.type !== "boolean") {
      throw new Error(`OCCT kernel cannot evaluate node type "${node.type}".`);
    }

    visiting.add(nodeId);
    const depEntries: CachedBodyEntry[] = [];
    if (node.type === "boolean") {
      for (const opId of node.operandIds) depEntries.push(this.ensureShapeEntry(doc, opId, visiting));
    }
    visiting.delete(nodeId);

    const cacheKey = buildNodeCacheKey(doc, nodeId, depEntries.map((d) => d.generation));
    const existing = this.cache.get(nodeId);
    if (existing && existing.cacheKey === cacheKey) return existing;
    if (existing) { existing.shape.delete(); this.cache.delete(nodeId); }

    const shape =
      node.type === "primitive"
        ? buildPrimitiveShape(doc, node)
        : buildBooleanShape(node, depEntries.map((d) => d.shape));

    try {
      const mass = measureSolidProperties(shape);
      if (node.type === "boolean") {
        const check = checkBooleanVolumeConservation(
          node.booleanOp, depEntries.map((d) => d.mass.volumeM3), mass.volumeM3
        );
        if (!check.ok && check.warning) console.warn(`[kernel-occt] ${nodeId}: ${check.warning}`);
      }
      const entry: CachedBodyEntry = {
        cacheKey, contentHash: hashStringHex(cacheKey), generation: ++this.generation,
        shape, mass, meshKey: null, lastEval: null,
      };
      this.cache.set(nodeId, entry);
      this.sampleHeap();
      return entry;
    } catch (err) {
      shape.delete();
      throw err;
    }
  }

  private pruneUnused(doc: Generic3dDocument): void {
    for (const [id, entry] of this.cache) {
      if (!(id in doc.nodes)) { entry.shape.delete(); this.cache.delete(id); }
    }
  }

  async evaluateNode(
    doc: Generic3dDocument,
    nodeId: string,
    settings: TessellationSettings = DEFAULT_TESS,
    includeBRepBytes = false
  ): Promise<EvaluateNodeResult> {
    if (!this.oc) await this.init();
    this.pruneUnused(doc);
    const entry = this.ensureShapeEntry(doc, nodeId);
    const meshKey = `${settings.tolerance}:${settings.angularTolerance}`;

    if (entry.meshKey !== meshKey || !entry.lastEval) {
      if (entry.meshKey !== null) cleanShapeTessellation(this.oc, entry.shape.wrapped);
      const { mesh, invariants, topology } = tessellateSolidForDisplay(entry.shape, entry.mass, settings);
      entry.meshKey = meshKey;
      entry.lastEval = { mesh, invariants, contentHash: entry.contentHash, topology };
    }
    if (includeBRepBytes && !entry.brepBytes) {
      entry.brepBytes = writeWrappedShapeToBRepBytes(this.oc, entry.shape.wrapped);
    }
    this.sampleHeap();
    return { ...entry.lastEval, brepBytes: includeBRepBytes ? entry.brepBytes : undefined };
  }

  async exportBRep(doc: Generic3dDocument, nodeId: string, format: "brep" | "step"): Promise<Uint8Array> {
    if (!this.oc) await this.init();
    const entry = this.ensureShapeEntry(doc, nodeId);
    if (format === "brep") {
      entry.brepBytes ??= writeWrappedShapeToBRepBytes(this.oc, entry.shape.wrapped);
      if (!entry.brepBytes) throw new Error("OCCT .brep writer unavailable in current WASM build.");
      return entry.brepBytes;
    }
    const blob = entry.shape.blobSTEP();
    return new Uint8Array(await blob.arrayBuffer());
  }

  async checkClashes(doc: Generic3dDocument, nodeIds: readonly string[]): Promise<ClashPairResult[]> {
    if (!this.oc) await this.init();
    const entries = nodeIds.map((id) => ({ id, entry: this.ensureShapeEntry(doc, id) }));
    const results: ClashPairResult[] = [];
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        const a = entries[i], b = entries[j];
        if (!aabbOverlap(a.entry.mass.boundsMin, a.entry.mass.boundsMax, b.entry.mass.boundsMin, b.entry.mass.boundsMax)) {
          results.push({ nodeA: a.id, nodeB: b.id, classification: "clear", minDistanceM: 1 });
          continue;
        }
        let inter: AnyShape | null = null;
        try {
          inter = a.entry.shape.clone().intersect(b.entry.shape);
          if (!("fuse" in inter)) {
            results.push({ nodeA: a.id, nodeB: b.id, classification: "touching", minDistanceM: 0, interferenceVolumeM3: 0 });
            continue;
          }
          const props = measureSolidProperties(inter);
          const isInterference = props.volumeM3 > 1e-12;
          results.push({
            nodeA: a.id, nodeB: b.id,
            classification: isInterference ? "interference" : "touching",
            minDistanceM: 0, interferenceVolumeM3: isInterference ? props.volumeM3 : 0,
          });
        } catch {
          results.push({ nodeA: a.id, nodeB: b.id, classification: "clear", minDistanceM: 0 });
        } finally {
          inter?.delete();
        }
      }
    }
    this.sampleHeap();
    return results;
  }

  dispose(): void {
    for (const entry of this.cache.values()) entry.shape.delete();
    this.cache.clear();
  }
}
