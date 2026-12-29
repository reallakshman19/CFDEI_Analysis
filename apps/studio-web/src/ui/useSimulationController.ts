import type {
  FeaResultPayload,
  FeaStudySpec,
  Generic3dDocument,
  ModalResultPayload,
  ThermalResultPayload,
  VolumeMeshPayload,
  WorkerProgress,
} from "@g3d/core-contracts";
import type { FeaAnimationMode, PinnedFeaProbe } from "@g3d/viewport-gpu";
import { useRef, useState } from "react";
import type { ViewportCanvasHandle } from "../viewport/ViewportCanvas";
import type { FeaDisplayControls } from "./FeaLegendHud";
import type { SimulationActions } from "./SimulateInspector";
import {
  buildMeshPreviewOverlay,
  buildModalOverlay,
  buildStaticViewportStyle,
  buildThermalOverlay,
  computeMeshInputSignature,
} from "./studioHelpers";

interface SimControllerDeps {
  doc: Generic3dDocument;
  study: FeaStudySpec;
  activeMesh: VolumeMeshPayload | null;
  feaDisplay: FeaDisplayControls;
  simulationActions?: SimulationActions;
  viewportRef: React.RefObject<ViewportCanvasHandle | null>;
  setActiveMesh: (m: VolumeMeshPayload | null) => void;
  setActiveResult: (r: FeaResultPayload | null) => void;
  setActiveModal: (m: ModalResultPayload | null) => void;
  setActiveThermal: (t: ThermalResultPayload | null) => void;
  setActiveModeIndex: (i: number) => void;
  setAnimationMode: (m: FeaAnimationMode) => void;
  setFeaDisplay: (d: FeaDisplayControls) => void;
  setLinearization: (l: null) => void;
  syncPins: (pins: PinnedFeaProbe[]) => void;
  setStatus: (msg: string) => void;
}

export function useSimulationController(deps: SimControllerDeps) {
  const [simRunning, setSimRunning] = useState(false);
  const [simProgress, setSimProgress] = useState<WorkerProgress | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const cachedMeshSigRef = useRef<string | null>(null);

  const currentMeshSig = computeMeshInputSignature(deps.doc, deps.study);
  const meshCached = Boolean(deps.activeMesh && cachedMeshSigRef.current === currentMeshSig);

  const invalidateMeshCache = () => {
    cachedMeshSigRef.current = null;
  };

  const handlePreviewMesh = async () => {
    if (!deps.simulationActions?.generateMeshOnly) return;
    setSimRunning(true); setSimError(null); deps.setLinearization(null);
    setSimProgress({ reqId: "ui", kind: "progress", progress: 2, stage: "mesh", detail: "Meshing CAD solid in Gmsh..." });
    try {
      const targets = deps.study.targetNodeIds.length > 0 ? deps.study.targetNodeIds : deps.doc.rootNodeIds.slice(-1);
      const studyReq = { ...deps.study, targetNodeIds: targets };
      const mesh = await deps.simulationActions.generateMeshOnly(deps.doc, studyReq, setSimProgress);
      cachedMeshSigRef.current = computeMeshInputSignature(deps.doc, studyReq);
      deps.setActiveMesh(mesh); deps.setActiveResult(null); deps.setActiveModal(null); deps.setActiveThermal(null);
      deps.syncPins([]); deps.setAnimationMode("off"); deps.viewportRef.current?.setFeaAnimationMode("off");
      const preview = buildMeshPreviewOverlay(deps.study.id, mesh);
      deps.setFeaDisplay({ ...deps.feaDisplay, field: "element_quality", showMeshWireframe: true, deformScale: 0 });
      deps.viewportRef.current?.setFeaResult(mesh, preview.result, preview.style);
      deps.setStatus(`Mesh preview: ${mesh.qualityStats.elementCount.toLocaleString()} ${mesh.elementType.toUpperCase()} elems (min Jac ${mesh.qualityStats.minScaledJacobian.toFixed(3)})`);
    } catch (err) { setSimError(err instanceof Error ? err.message : String(err)); }
    finally { setSimRunning(false); }
  };

  const handleRunSimulation = async () => {
    if (!deps.simulationActions) return;
    setSimRunning(true); setSimError(null); deps.setLinearization(null);
    setSimProgress({ reqId: "ui", kind: "progress", progress: 2, stage: "prepare", detail: meshCached ? "Reusing cached mesh..." : "Starting lazy WASM workers..." });
    try {
      const targets = deps.study.targetNodeIds.length > 0 ? deps.study.targetNodeIds : deps.doc.rootNodeIds.slice(-1);
      const studyReq = { ...deps.study, targetNodeIds: targets };
      const sig = computeMeshInputSignature(deps.doc, studyReq);
      const reusable = deps.activeMesh && cachedMeshSigRef.current === sig ? deps.activeMesh : null;
      const out = await deps.simulationActions.runStudy(deps.doc, studyReq, setSimProgress, reusable);
      cachedMeshSigRef.current = sig;
      deps.setActiveMesh(out.mesh); deps.syncPins([]);
      if (out.staticResult) {
        const nextDisp: FeaDisplayControls =
          deps.feaDisplay.field === "element_quality" || (deps.feaDisplay.field === "tresca" && !out.staticResult.nodalTrescaPaF32) || (deps.feaDisplay.field === "max_principal" && !out.staticResult.nodalPrincipalsPaF32) || (deps.feaDisplay.field === "stress_error" && !out.staticResult.nodalStressErrorPaF32) || (deps.feaDisplay.field === "shell_membrane_vm" && !out.staticResult.nodalShellMembraneVmPaF32) || (deps.feaDisplay.field === "shell_bending_vm" && !out.staticResult.nodalShellBendingVmPaF32)
            ? { ...deps.feaDisplay, field: "von_mises", deformScale: deps.feaDisplay.deformScale || 25, showMeshWireframe: false }
            : deps.feaDisplay;
        deps.setFeaDisplay(nextDisp);
        deps.setActiveResult(out.staticResult); deps.setActiveModal(null); deps.setActiveThermal(out.thermalResult ?? null);
        deps.setAnimationMode("off"); deps.viewportRef.current?.setFeaAnimationMode("off");
        deps.viewportRef.current?.setFeaResult(out.mesh, out.staticResult, buildStaticViewportStyle(deps.doc, nextDisp, out.staticResult));
      } else if (out.modalResult) {
        deps.setActiveModal(out.modalResult); deps.setActiveResult(null); deps.setActiveThermal(null); deps.setActiveModeIndex(0);
        const { result, style } = buildModalOverlay(deps.study.id, out.modalResult, 0);
        deps.viewportRef.current?.setFeaResult(out.mesh, result, style);
        deps.setAnimationMode("modal_harmonic"); deps.viewportRef.current?.setFeaAnimationMode("modal_harmonic");
      } else if (out.thermalResult) {
        deps.setActiveThermal(out.thermalResult); deps.setActiveResult(null); deps.setActiveModal(null);
        const { result, style } = buildThermalOverlay(deps.study.id, out.thermalResult);
        deps.viewportRef.current?.setFeaResult(out.mesh, result, style);
      }
    } catch (err) { setSimError(err instanceof Error ? err.message : String(err)); }
    finally { setSimRunning(false); }
  };

  return {
    simRunning, simProgress, simError, meshCached,
    invalidateMeshCache, handlePreviewMesh, handleRunSimulation,
  };
}
