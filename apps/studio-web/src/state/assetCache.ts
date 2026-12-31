import {
  cloneMeshBufferPayload,
  toClonedTransferableBuffer,
  type MeshBufferPayload,
} from "@g3d/core-contracts";

export interface CachedMeshEntry {
  nodeId: string;
  contentHash: string;
  mesh: MeshBufferPayload;
  byteLength: number;
  lastAccessSeq: number;
}

export type EvictListener = (nodeId: string, contentHash: string) => void;

function measureMeshBytes(mesh: MeshBufferPayload): number {
  return (
    mesh.positions.byteLength +
    mesh.normals.byteLength +
    mesh.indices.byteLength +
    (mesh.uvs?.byteLength ?? 0) +
    (mesh.faceGroupIds?.byteLength ?? 0)
  );
}

/**
 * Non-reactive binary asset cache kept strictly outside Zustand.
 * Indexed by (nodeId, contentHash) for evaluated solid meshes and by
 * content-addressed assetHash for imported binary blobs.
 */
export class AssetCache {
  private readonly maxMeshEntries: number;
  private readonly meshes = new Map<string, CachedMeshEntry>();
  private readonly blobs = new Map<string, Uint8Array>();
  private readonly evictListeners = new Set<EvictListener>();
  private accessSeq = 0;

  constructor(maxMeshEntries = 256) {
    this.maxMeshEntries = Math.max(1, maxMeshEntries);
  }

  setMesh(nodeId: string, contentHash: string, mesh: MeshBufferPayload): void {
    const existing = this.meshes.get(nodeId);
    if (existing && existing.contentHash !== contentHash) {
      this.notifyEvict(nodeId, existing.contentHash);
    }
    this.accessSeq += 1;
    this.meshes.set(nodeId, {
      nodeId,
      contentHash,
      mesh,
      byteLength: measureMeshBytes(mesh),
      lastAccessSeq: this.accessSeq,
    });
    this.enforceMeshCap();
  }

  getMesh(nodeId: string): CachedMeshEntry | undefined {
    const entry = this.meshes.get(nodeId);
    if (!entry) return undefined;
    this.accessSeq += 1;
    entry.lastAccessSeq = this.accessSeq;
    return entry;
  }

  hasMeshHash(nodeId: string, contentHash: string): boolean {
    const entry = this.meshes.get(nodeId);
    return entry !== undefined && entry.contentHash === contentHash;
  }

  getMeshClone(nodeId: string): {
    contentHash: string;
    mesh: MeshBufferPayload;
    transferables: ArrayBuffer[];
  } | null {
    const entry = this.getMesh(nodeId);
    if (!entry) return null;
    const { cloned, transferables } = cloneMeshBufferPayload(entry.mesh);
    return { contentHash: entry.contentHash, mesh: cloned, transferables };
  }

  evictNode(nodeId: string): boolean {
    const existing = this.meshes.get(nodeId);
    if (!existing) return false;
    this.meshes.delete(nodeId);
    this.notifyEvict(nodeId, existing.contentHash);
    return true;
  }

  putBlob(assetHash: string, bytes: Uint8Array): void {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    this.blobs.set(assetHash, copy);
  }

  getBlob(assetHash: string): Uint8Array | undefined {
    return this.blobs.get(assetHash);
  }

  getBlobClone(assetHash: string): { bytes: Uint8Array; transferable: ArrayBuffer } | null {
    const existing = this.blobs.get(assetHash);
    if (!existing) return null;
    const transferable = toClonedTransferableBuffer(existing);
    return { bytes: new Uint8Array(transferable), transferable };
  }

  hasBlob(assetHash: string): boolean {
    return this.blobs.has(assetHash);
  }

  listBlobHashes(): string[] {
    return Array.from(this.blobs.keys());
  }

  onEvict(listener: EvictListener): () => void {
    this.evictListeners.add(listener);
    return () => {
      this.evictListeners.delete(listener);
    };
  }

  getStats(): { meshCount: number; blobCount: number; meshBytes: number } {
    let meshBytes = 0;
    for (const entry of this.meshes.values()) {
      meshBytes += entry.byteLength;
    }
    return { meshCount: this.meshes.size, blobCount: this.blobs.size, meshBytes };
  }

  clear(): void {
    for (const entry of this.meshes.values()) {
      this.notifyEvict(entry.nodeId, entry.contentHash);
    }
    this.meshes.clear();
    this.blobs.clear();
  }

  private enforceMeshCap(): void {
    while (this.meshes.size > this.maxMeshEntries) {
      let oldest: CachedMeshEntry | null = null;
      for (const entry of this.meshes.values()) {
        if (!oldest || entry.lastAccessSeq < oldest.lastAccessSeq) {
          oldest = entry;
        }
      }
      if (!oldest) break;
      this.meshes.delete(oldest.nodeId);
      this.notifyEvict(oldest.nodeId, oldest.contentHash);
    }
  }

  private notifyEvict(nodeId: string, contentHash: string): void {
    for (const listener of this.evictListeners) {
      listener(nodeId, contentHash);
    }
  }
}

export const assetCache = new AssetCache();
