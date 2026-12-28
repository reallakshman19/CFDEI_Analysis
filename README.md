# 3D Modeller (Sprint 1 — v0.1.0)

100% client-side, static-hostable, standalone generic 3D creation studio built with **TypeScript + React + Vite + Zustand + Tailwind CSS + Vitest**.

Completely isolated from `2.5_Editor` (zero shared imports, zero 2.5D elevation tiers, zero plant discipline loaders, zero Node.js sidecars).

## Sprint 1 Delivered Modules

- **Layer 0 (`packages/core-contracts/src/`):**
  - `M01` `version.ts` — App & schema version constants
  - `M02` `math3d.ts` — Float64 Vec3/Quat/Mat4 transforms, arbitrary `Workplane3D` basis math, unit conversions, Y-up ↔ CAD Z-up converters
  - `M03` `sceneModel.ts` — Immutable `.g3d.json` schema (`Generic3dDocument`, parametric `SolidNode` feature tree, `PrimitiveOp`, `ModifierOp`, PBR `MaterialSpec`)
  - `M04` `kernelPort.ts` — Kernel-agnostic `SolidKernelPort` & `MeshBufferPayload` (with `faceGroupIds`)
  - `M05` `exportPort.ts` — `ExportPort` for GLB 2.0 & 3D DWF / DWFX with fail-closed `ExportAuditReport`
  - `M06` `storagePort.ts` — `StoragePort`, `DeltaOp`, deterministic `applyDeltaOp` / `replayDeltas`
  - `M07` `workerRpc.ts` — Typed RPC envelopes & copy-on-transfer buffer cloning
- **Layer 1 (`apps/studio-web/src/state/`):**
  - `M20` `sceneStore.ts` — Pure JSON Zustand store + lightweight `geometryRevision` counters
  - `M21` `assetCache.ts` — Non-reactive binary mesh/blob cache with LRU cap & GPU eviction callbacks
  - `M22` `selectionStore.ts` — Multi-node selection, hover, picked face, and gizmo mode
  - `M23` `historyManager.ts` — Command-pattern Undo/Redo emitting compact `DeltaOp[]`
  - `M24` `storageWorker.ts` — Dedicated Persistence Worker (IndexedDB write-ahead delta log + 50-op atomic compaction + OPFS binary blobs with automatic IndexedDB fallback)
  - `M25` `persistenceClient.ts` — 350 ms coalescing delta coordinator, `.g3d.json` & `.g3d.zip` serialization (`fflate`), `visibilitychange` flush, and `FileSystemFileHandle` / Blob local save
- **Layer 6 (`apps/studio-web/tests/`, `scripts/`, `.github/`):**
  - `M38` `archBoundaries.test.ts` — TypeScript AST guard (≤ 450 LOC/file, zero cycles, strict downward DAG, zero Node built-ins in `src/`, version sync, zero skipped tests)
  - Unit tests: `math3d.test.ts`, `stateAndHistory.test.ts`, `incrementalPersistence.test.ts`
  - Static dist gate (`scripts/check_dist_gates.mjs`) & GitHub Actions CI (`.github/workflows/ci.yml`)

## Quick Start

```bash
npm install
npm run typecheck:src
npm run typecheck:test
npm test
npm run build
npm run check:dist
```
