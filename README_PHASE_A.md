# Phase A: Modern Three.js CAD/CAE Viewport (`v0.3.0`)

Drop-in upgrade for `packages/viewport-gpu` and `apps/studio-web/src/viewport/` replacing the hand-rolled WebGPU/WebGL2 harness with a production Three.js CAD/CAE viewport while keeping **zero React re-renders during orbit/pan/zoom/probing**, strict **<= 450 LOC per file**, and Layer 0–6 Port Inversion.

## What Changed in Phase A
- **MSAA Studio Renderer & Environment (`cadEnvironment.ts`)**: Antialiased WebGL2 + ACES Filmic tone mapping, 3-point offline studio lighting + soft ground shadows, adaptive infinite shader grid that scales with camera zoom, and an XYZ origin triad.
- **Dual Perspective / Orthographic Camera + Interactive ViewCube (`cameraRig.ts`, `ViewCubeHud.tsx`)**: Seamless `Persp <-> Ortho` switching matching target framing, damped `OrbitControls`, `Fit to Scene`, smooth animated standard views (`ISO`, `FRONT`, `BACK`, `LEFT`, `RIGHT`, `TOP`, `BOTTOM`), and zero-React CSS3D ViewCube synchronization.
- **B-Rep Face + Edge Selection & Transform Gizmos (`cadMeshLayer.ts`, `gizmoController.ts`)**: Instant per-face & per-edge highlighting (`Face` / `Edge` pick modes), crisp CAD crease lines, and `TransformControls` (Move / Rotate / Scale) committing a single undoable `DeltaOp` on drag release.
- **3D Engineering BC & Load Glyphs (`bcGlyphLayer.ts`)**: Real 3D fixed cones, sliding roller discs, cylindrical collar rings, elastic springs, and directional force/pressure arrows auto-scaled to model bounds.
- **Solid Volumetric Slice Cap, Wireframe Overlay, Min/Max Hotspots & Animator (`feaRenderLayer.ts`, `feaHotspots.ts`)**: Renders solid interior cross-section triangles from Rust `slice_tet_mesh_by_plane`, toggleable deformed element wireframe, automatic 3D MAX/MIN hotspot callouts, static/modal sinusoidal animator, and exact cursor probing on both the deformed skin and the volumetric cut cap.

## Install & Verify
1. Unzip over your monorepo root (replaces `packages/viewport-gpu/` and updates `apps/studio-web/src/viewport/`).
2. Run `npm install` to pull `three` and `@types/three` into `packages/viewport-gpu`.
3. Run `npm test` (validates `archBoundaries.test.ts` <= 450 LOC + `viewportPhaseA.test.ts` + all prior suites).
