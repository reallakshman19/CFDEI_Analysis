# Phase D: 2D Constrained Workplane Sketcher & CAD/STL Importer (`v0.6.0`)

Completes the full CAD + FEA prototype workflow by adding an interactive 2D constrained sketch editor (feeding OCCT `extrude` and `revolve`) and a drag-and-drop `.STL` / `.STEP` / `.BREP` importer.

## What Changed in Phase D
- **2D Constrained Sketch Solver & Editor (`sketchSolver.ts`, `SketchEditorModal.tsx`)**:
  - Nonlinear 2D constraint projection solver supporting `Horizontal`, `Vertical`, `Distance`, and `Fixed` constraints with live residual/convergence badge and CCW winding enforcement.
  - Interactive SVG canvas with grid snapping (in active `mm`/`cm`/`m`/`in` units), vertex dragging, double-click vertex insertion, quick profile presets (`Rect`, `L-Shape`, `Circle`), and one-click `Extrude` or `Revolve` into `kernel-occt`.
- **Binary + ASCII STL & STEP/BREP Importer (`packages/viewport-gpu/src/stlParser.ts`, `cadImporter.ts`)**:
  - Zero-dependency binary + ASCII STL parser (`mm` -> `m` scaling + automatic face normal fallback).
  - Drag-and-drop onto the 3D viewport or click `Import` in the top ribbon to create undoable `ImportedMeshNode` entries.

## Apply & Verify
1. Unzip over your monorepo root (after `Part1`, `Part2`, `PhaseA`, `PhaseB`, and `PhaseC`).
2. Run `npm test` (validates `archBoundaries.test.ts` <= 450 LOC & Port Inversion + `phaseDSketchImport.test.ts`).
3. Run `npm run build && node scripts/check_dist_gates.mjs`.
