import {
  IDENTITY_TRANSFORM,
  type CameraState,
  type FeaConstraint,
  type FeaLoad,
  type FeaResultPayload,
  type Generic3dDocument,
  type MeshBufferPayload,
  type NonlinearPipeStressResult,
  type NonlinearPipeStressSpec,
  type OpenFoamVtkSlicePayload,
  type PipingNetworkSpec,
  type PipingScreeningReport,
  type SolidKernelPort,
  type SolidNode,
  type Transform3D,
  type VolumeMeshPayload,
  type VolumetricSlicePayload,
} from "@g3d/core-contracts";
import {
  generateBenchmarkMeshOffThread,
  ViewportEngine,
  type FeaAnimationMode,
  type FeaProbeHit,
  type GizmoMode,
  type GizmoSpace,
  type PickFilterMode,
  type PinnedFeaProbe,
  type PipingDrawCommit,
  type PipingDrawOptions,
  type PipingDrawPreviewInfo,
  type PipingPickHit,
  type PipingToolMode,
  type ShellSubmodelRenderData,
  type StandardViewPreset,
  type ViewportFeaStyle,
  type ViewportPickHit,
} from "@g3d/viewport-gpu";
import type { Vec3 } from "@g3d/core-contracts";
import { forwardRef, lazy, Suspense, useEffect, useImperativeHandle, useRef, useState } from "react";
import { historyManager, useSceneStore } from "../state";
import { buildBoxPreviewMesh } from "./primitivePreview";
import { ViewCubeHud, type ViewCubeHandle } from "./ViewCubeHud";
import { projectHotspotBadgesDom, projectPinnedProbeBadgesDom, updateFeaProbeOverlayDom } from "./viewportOverlayDom";
const ViewportToolbars = lazy(() => import("./ViewportToolbars").then((m) => ({ default: m.ViewportToolbars })));
const ViewportPipingHud = lazy(() => import("./ViewportPipingHud").then((m) => ({ default: m.ViewportPipingHud })));

export interface ViewportCanvasHandle {
  loadBenchmark1M: () => Promise<{ triangleCount: number; buildTimeMs: number }>;
  clearBenchmark: () => void;
  setOrbitBenchmark: (active: boolean) => void;
  setClipPlane: (enabled: boolean, offset?: number, normal?: [number, number, number]) => void;
  setSelection: (nodeId: string | null, faceId?: number, edgeId?: number) => void;
  setFeaResult: (mesh: VolumeMeshPayload, result: FeaResultPayload, style: ViewportFeaStyle) => void;
  setVolumetricSliceCap: (slice: VolumetricSlicePayload | null) => void;
  updateFeaStyle: (style: ViewportFeaStyle) => void;
  setFeaAnimationMode: (mode: FeaAnimationMode) => void;
  clearFeaResult: () => void;
  setPinnedProbes: (pins: readonly PinnedFeaProbe[]) => void;
  setBoundaryConditionGlyphs: (constraints: readonly FeaConstraint[], loads: readonly FeaLoad[], visible?: boolean) => void;
  snapToView: (preset: StandardViewPreset) => void;
  fitToScene: () => void;
  focusPoint: (pt: Vec3, radiusM?: number) => void;
  setGizmoMode: (mode: GizmoMode) => void;
  setPickFilter: (mode: PickFilterMode) => void;
  setPipingToolMode: (mode: PipingToolMode) => void;
  upsertImportedMesh: (nodeId: string, mesh: MeshBufferPayload) => void;
  centerlines:(enabled:boolean,ratio?:number,combine?:boolean,solid?:number)=>void;
  studyArrow:(pos:Vec3|null,dir:Vec3,moment:boolean)=>void;
  pipeAt:(x:number,y:number)=>PipingPickHit|null;
  setPipingNetwork: (spec: PipingNetworkSpec | null, report: PipingScreeningReport | null, selectedId?: string | null) => void;
  clearPipingNetwork: () => void;
  setShellSubmodel: (data: ShellSubmodelRenderData | null) => void;
  setPipeStressOverlay: (spec: NonlinearPipeStressSpec | null, res: NonlinearPipeStressResult | null, deformScale?: number) => void;
  setOpenFoamSliceOverlay: (slice: OpenFoamVtkSlicePayload | null, field?: "velocity" | "pressure") => void;
  getActiveCadMesh: (preferredNodeId?: string) => MeshBufferPayload | null;
  captureScreenshotDataUrl: () => string | null;
  setCamera: (camera: CameraState) => void;
  resetCamera: () => void;
}

export interface ViewportCanvasProps {
  kernel?: SolidKernelPort;
  workspaceMode?: "model" | "simulate" | "piping";
  hideViewCube?: boolean;
  pipingSpec?: PipingNetworkSpec | null;
  pipingSelection?: PipingPickHit | null;
  canvasFocused?: boolean;
  onToggleCanvasFocus?: () => void;
  onPickSelect?: (hit: ViewportPickHit | null, additive: boolean) => void;
  onFeaPinRequest?: (hit: FeaProbeHit, mesh: VolumeMeshPayload) => void;
  onPipingPick?: (hit: PipingPickHit | null) => void;
  onPipingDrawCommit?: (commit: PipingDrawCommit) => void;
  onPipingNodeMoveCommit?: (nodeId: string, pos: Vec3) => void;
  onPipingToggleKind?: (kind: "anchor" | "guide" | "valve" | "flange") => void;
  onPipingDeleteSelected?: () => void;
  onStatusMessage?: (msg: string) => void;
}

const BENCHMARK_NODE_ID = "__benchmark_1m_solid__";

async function syncDocumentToViewport(
  engine: ViewportEngine,
  kernel: SolidKernelPort | undefined,
  doc: Generic3dDocument,
  syncedIds: Set<string>,
  nodeSignatures: Map<string, string>,
  signal: AbortSignal,
  onStatus?: (msg: string) => void
): Promise<void> {
  const activeIds = new Set<string>();
  const hiddenOperands = new Set<string>();
  for (const node of Object.values(doc.nodes)) {
    if (node.type === "boolean") for (const opId of node.operandIds) hiddenOperands.add(opId);
  }

  for (const node of Object.values(doc.nodes) as SolidNode[]) {
    if (node.type !== "primitive" && node.type !== "boolean") continue;
    const isVisible = node.visible && !hiddenOperands.has(node.id);
    activeIds.add(node.id);
    const mat = doc.materials[node.materialId];
    const sig = JSON.stringify({ node, mat, isVisible });
    if (nodeSignatures.get(node.id) === sig) continue;

    if (!isVisible) {
      engine.setMeshVisibility(node.id, false);
      nodeSignatures.set(node.id, sig);
      continue;
    }

    if (kernel) {
      try {
        const evaluated = await kernel.evaluateNode(doc, node.id, signal);
        if (signal.aborted) return;
        engine.upsertMesh(node.id, evaluated.mesh, {
          transform: IDENTITY_TRANSFORM,
          visible: true,
          material: mat ? { baseColorHex: mat.baseColorHex, opacity: mat.opacity, metallic: mat.metallic, roughness: mat.roughness } : undefined,
          topology: evaluated.topology,
        });
        syncedIds.add(node.id);
        nodeSignatures.set(node.id, sig);
      } catch (err) {
        if (!signal.aborted) {
          onStatus?.(`Kernel error on ${node.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } else if (node.type === "primitive") {
      engine.upsertMesh(node.id, buildBoxPreviewMesh(node), {
        transform: node.transform,
        visible: true,
        material: mat ? { baseColorHex: mat.baseColorHex, opacity: mat.opacity, metallic: mat.metallic, roughness: mat.roughness } : undefined,
      });
      syncedIds.add(node.id);
      nodeSignatures.set(node.id, sig);
    }
  }

  for (const prevId of [...syncedIds]) {
    if (!activeIds.has(prevId)) {
      engine.removeMesh(prevId);
      syncedIds.delete(prevId);
      nodeSignatures.delete(prevId);
    }
  }
}

export const ViewportCanvas = forwardRef<ViewportCanvasHandle, ViewportCanvasProps>(
  function ViewportCanvas(
    {
      kernel, workspaceMode = "model", hideViewCube = false, pipingSpec = null, pipingSelection = null,
      canvasFocused = false, onToggleCanvasFocus, onPickSelect, onFeaPinRequest, onPipingPick,
      onPipingDrawCommit, onPipingNodeMoveCommit, onPipingToggleKind, onPipingDeleteSelected, onStatusMessage,
    },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const engineRef = useRef<ViewportEngine | null>(null);
    const pendingPipingRef=useRef<Parameters<ViewportEngine["setPipingNetwork"]>|null>(null); // Parent may supply model before async GPU initialization.
    const viewCubeRef = useRef<ViewCubeHandle | null>(null);
    const statsHudRef = useRef<HTMLDivElement | null>(null);
    const hoverHudRef = useRef<HTMLSpanElement | null>(null);
    const probeBoxRef = useRef<HTMLDivElement | null>(null);
    const probeTextRef = useRef<HTMLDivElement | null>(null);
    const pinsLayerRef = useRef<HTMLDivElement | null>(null);
    const hotspotsLayerRef = useRef<HTMLDivElement | null>(null);
    const pinElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
    const hotspotElsRef = useRef<Map<string, HTMLDivElement>>(new Map());

    const [gizmoMode, setGizmoModeState] = useState<GizmoMode>("off");
    const [gizmoSpace, setGizmoSpaceState] = useState<GizmoSpace>("world");
    const [snapEnabled, setSnapEnabled] = useState(false);
    const [pickFilter, setPickFilterState] = useState<PickFilterMode>("face");
    const [gridVisible, setGridVisible] = useState(true);
    const [contextLost,setContextLost]=useState(false);
    const [pipingToolMode, setPipingToolModeState] = useState<PipingToolMode>("select");
    const [drawPreview, setDrawPreview] = useState<PipingDrawPreviewInfo | null>(null);
    const [drawOptions, setDrawOptions] = useState<PipingDrawOptions>({
      fromNodeId: null, outerDiameterMm: 219.1, gridSnapM: 0.25, planeMode: "horizontal", axisLock: "auto",
    });

    const onPickRef = useRef(onPickSelect);
    const onFeaPinRef = useRef(onFeaPinRequest);
    const onPipingPickRef = useRef(onPipingPick);
    const onDrawCommitRef = useRef(onPipingDrawCommit);
    const onNodeMoveRef = useRef(onPipingNodeMoveCommit);
    const onStatusRef = useRef(onStatusMessage);
    onPickRef.current = onPickSelect;
    onFeaPinRef.current = onFeaPinRequest;
    onPipingPickRef.current = onPipingPick;
    onDrawCommitRef.current = onPipingDrawCommit;
    onNodeMoveRef.current = onPipingNodeMoveCommit;
    onStatusRef.current = onStatusMessage;

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      let disposed = false;
      const syncedIds = new Set<string>();
      const nodeSignatures = new Map<string, string>();
      let unsubStore: (() => void) | null = null;
      let syncAbort = new AbortController();

      void (async () => {
        try {
          const engine = await ViewportEngine.create(canvas, {
            onContextLost:lost=>{setContextLost(lost);onStatusRef.current?.(lost?"WebGL context lost; model retained. Waiting for browser restore.":"WebGL context restored.");},
            onCameraCommit: (camera) => {
              useSceneStore.getState().applyDelta({ type: "setDocMeta", patch: { activeCamera: camera } }, false);
            },
            onCameraOrientation: (invQuat, proj) => {
              viewCubeRef.current?.setOrientation(invQuat, proj);
            },
            onHoverChange: (hit) => {
              if (!hoverHudRef.current) return;
              if (!hit) hoverHudRef.current.textContent = "Hover: —";
              else if (hit.edgeId) hoverHudRef.current.textContent = `Hover: ${hit.nodeId} · Edge #${hit.edgeId}`;
              else hoverHudRef.current.textContent = `Hover: ${hit.nodeId} · Face #${hit.faceId}`;
            },
            onHoverWorldPoint: (pt) => {
              if (!hoverHudRef.current || !pt) return;
              hoverHudRef.current.textContent = `XYZ: (${pt[0].toFixed(2)}, ${pt[1].toFixed(2)}, ${pt[2].toFixed(2)}) m`;
            },
            onPickClick: (hit, additive) => onPickRef.current?.(hit, additive),
            onPipingPickClick: (hit) => onPipingPickRef.current?.(hit),
            onPipingDrawPreview: (info) => setDrawPreview(info),
            onPipingDrawCommit: (commit) => onDrawCommitRef.current?.(commit),
            onPipingNodeMoveCommit: (id, pos) => onNodeMoveRef.current?.(id, pos),
            onTransformCommit: (nodeId, nextTransform: Transform3D) => {
              const prevNode = useSceneStore.getState().document.nodes[nodeId];
              if (!prevNode) return;
              historyManager.execute({
                id: `xform_${nodeId}_${Date.now().toString(36)}`,
                label: `Transform ${prevNode.name}`,
                forwardOps: [{ type: "setTransform", nodeId, transform: nextTransform }],
                inverseOps: [{ type: "setTransform", nodeId, transform: prevNode.transform }],
              });
            },
            onFeaProbe: (hit, cssX, cssY) => updateFeaProbeOverlayDom(probeBoxRef.current, probeTextRef.current, canvasRef.current, hit, cssX, cssY),
            onFeaPinClick: (hit, mesh) => onFeaPinRef.current?.(hit, mesh),
            onPinnedProbesProject: (projected) => projectPinnedProbeBadgesDom(pinsLayerRef.current, pinElementsRef.current, projected),
            onHotspotsProject: (hotspots) => projectHotspotBadgesDom(hotspotsLayerRef.current, hotspotElsRef.current, hotspots),
            onStats: (stats) => {
              if (!statsHudRef.current) return;
              statsHudRef.current.textContent =
                `THREE-MSAA · ${stats.projection.toUpperCase()} · ${stats.fps} FPS (${stats.frameTimeMs} ms) · ` +
                `${stats.triangleCount.toLocaleString()} tris`;
            },
          });

          if (disposed) { engine.dispose(); return; }
          engineRef.current = engine;
          const initialDoc = useSceneStore.getState().document;
          if (initialDoc.activeCamera) engine.setCamera(initialDoc.activeCamera);
          if(pendingPipingRef.current)engine.setPipingNetwork(...pendingPipingRef.current);
          void syncDocumentToViewport(engine, kernel, initialDoc, syncedIds, nodeSignatures, syncAbort.signal, onStatusRef.current);

          unsubStore = useSceneStore.subscribe((state, prev) => {
            if (state.document !== prev.document) {
              syncAbort.abort();
              syncAbort = new AbortController();
              void syncDocumentToViewport(engine, kernel, state.document, syncedIds, nodeSignatures, syncAbort.signal, onStatusRef.current);
            }
          });
          onStatusRef.current?.("Three.js CAD Viewport Ready (MSAA)");
        } catch (err) {
          onStatusRef.current?.(err instanceof Error ? err.message : "Failed to initialize viewport");
        }
      })();

      return () => {
        disposed = true;
        syncAbort.abort();
        unsubStore?.();
        for (const el of pinElementsRef.current.values()) el.remove();
        pinElementsRef.current.clear();
        for (const el of hotspotElsRef.current.values()) el.remove();
        hotspotElsRef.current.clear();
        engineRef.current?.dispose();
        engineRef.current = null;
      };
    }, [kernel]);

    useEffect(() => {
      const fromId = pipingSelection?.kind === "node"
        ? pipingSelection.id
        : pipingSelection?.kind === "segment"
          ? pipingSpec?.segments.find((s) => s.id === pipingSelection.id)?.endNodeId ?? null
          : pipingSpec?.nodes[pipingSpec.nodes.length - 1]?.id ?? null;
      const od = pipingSpec?.segments[pipingSpec.segments.length - 1]?.outerDiameterMm ?? 219.1;
      setDrawOptions((prev) => ({ ...prev, fromNodeId: fromId, outerDiameterMm: od }));
      engineRef.current?.setPipingDrawOptions({ fromNodeId: fromId, outerDiameterMm: od });
    }, [pipingSelection, pipingSpec]);

    useImperativeHandle(
      ref,
      () => ({
        async loadBenchmark1M() {
          const engine = engineRef.current;
          if (!engine) throw new Error("Viewport engine is not initialized yet.");
          onStatusRef.current?.("Generating 1M-triangle solid in worker...");
          const res = await generateBenchmarkMeshOffThread(1_000_000, 2.2);
          engine.upsertMesh(BENCHMARK_NODE_ID, res.mesh, {
            transform: IDENTITY_TRANSFORM, visible: true, material: { baseColorHex: "#7c93ad", opacity: 1 },
          });
          onStatusRef.current?.(`Loaded ${res.triangleCount.toLocaleString()} tris in ${res.buildTimeMs.toFixed(0)} ms`);
          return { triangleCount: res.triangleCount, buildTimeMs: res.buildTimeMs };
        },
        clearBenchmark() { engineRef.current?.removeMesh(BENCHMARK_NODE_ID); },
        setOrbitBenchmark(active) { engineRef.current?.startOrbitBenchmark(active); },
        setClipPlane(enabled, offset = 0, normal = [0, 1, 0]) { engineRef.current?.setClipPlane({ enabled, normal, offset }); },
        setSelection(nodeId, faceId = 0, edgeId = 0) { engineRef.current?.setSelection(nodeId, faceId, edgeId); },
        setFeaResult(mesh, result, style) { engineRef.current?.setFeaResult(mesh, result, style); },
        setVolumetricSliceCap(slice) { engineRef.current?.setVolumetricSliceCap(slice); },
        updateFeaStyle(style) { engineRef.current?.updateFeaStyle(style); },
        setFeaAnimationMode(mode) { engineRef.current?.setFeaAnimationMode(mode); },
        clearFeaResult() { if (probeBoxRef.current) probeBoxRef.current.style.display = "none"; engineRef.current?.clearFeaResult(); },
        setPinnedProbes(pins) { engineRef.current?.setPinnedProbes(pins); },
        setBoundaryConditionGlyphs(constraints, loads, visible = true) { engineRef.current?.setBoundaryConditionGlyphs(constraints, loads, visible); },
        snapToView(preset) { engineRef.current?.snapToView(preset); },
        fitToScene() { engineRef.current?.fitToScene(); },
        focusPoint(pt, r = 1.6) { engineRef.current?.focusPoint(pt, r); },
        setGizmoMode(mode) { setGizmoModeState(mode); engineRef.current?.setGizmoMode(mode); },
        setPickFilter(mode) { setPickFilterState(mode); engineRef.current?.setPickFilter(mode); },
        setPipingToolMode(mode) { setPipingToolModeState(mode); engineRef.current?.setPipingToolMode(mode); },
        upsertImportedMesh(nodeId, mesh) { engineRef.current?.upsertMesh(nodeId, mesh, { transform: IDENTITY_TRANSFORM, visible: true }); },
        centerlines(enabled,ratio,combine,solid){engineRef.current?.centerlines(enabled,ratio,combine,solid);},
        studyArrow(pos,d,m){engineRef.current?.studyArrow(pos,d,m);},
        pipeAt(x,y){return engineRef.current?.pipeAt(x,y)??null;},
        setPipingNetwork(spec, report, selectedId = null) { pendingPipingRef.current=[spec,report,selectedId]; engineRef.current?.setPipingNetwork(spec, report, selectedId); },
        clearPipingNetwork() { pendingPipingRef.current=null; engineRef.current?.clearPipingNetwork(); },
        setShellSubmodel(data) { engineRef.current?.setShellSubmodel(data); },
        setPipeStressOverlay(spec, res, sc = 25) { engineRef.current?.setPipeStressOverlay(spec, res, sc); },
        setOpenFoamSliceOverlay(slice, f = "velocity") { engineRef.current?.setOpenFoamSliceOverlay(slice, f); },
        getActiveCadMesh(id) { return engineRef.current?.getActiveCadMesh(id) ?? null; },
        captureScreenshotDataUrl() { try { return canvasRef.current?.toDataURL("image/png") ?? null; } catch { return null; } },
        setCamera(camera) { engineRef.current?.setCamera(camera); },
        resetCamera() { engineRef.current?.snapToView("iso"); },
      }),
      []
    );

    const toggleGizmo = (mode: GizmoMode) => { const next = gizmoMode === mode ? "off" : mode; setGizmoModeState(next); engineRef.current?.setGizmoMode(next); };
    const toggleProjection = () => { const eng = engineRef.current; if (eng) eng.setProjection(eng.getCamera().projection === "perspective" ? "orthographic" : "perspective"); };
    const setPipingMode = (m: PipingToolMode) => { if(m!=="select"&&pipingSpec&&(pipingSpec.structuralSource||pipingSpec.uxmlMeta||pipingSpec.nodes.some(n=>n.sourceAnchorIds?.length)||pipingSpec.segments.some(s=>s.sourceBinding))){onStatusRef.current?.("Source-bound model: direct edits held. Use source review or new blank piping.");return;}setPipingToolModeState(m); engineRef.current?.setPipingToolMode(m); };
    const updateDrawOpts = (patch: Partial<PipingDrawOptions>) => {
      setDrawOptions((prev) => { const next = { ...prev, ...patch }; engineRef.current?.setPipingDrawOptions(next); return next; });
    };
    const commitTypedRun = (lengthM: number) => {
      if (!pipingSpec || !drawOptions.fromNodeId) return;
      const from = pipingSpec.nodes.find((n) => n.id === drawOptions.fromNodeId);
      if (!from) return;
      const dirMap: Record<string, Vec3> = { auto: [1, 0, 0], free: [1, 0, 0], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
      const d = dirMap[drawOptions.axisLock] ?? [1, 0, 0];
      const deltaM: Vec3 = [d[0] * lengthM, d[1] * lengthM, d[2] * lengthM];
      onDrawCommitRef.current?.({
        fromNodeId: from.id, startM: from.positionM,
        endM: [from.positionM[0] + deltaM[0], from.positionM[1] + deltaM[1], from.positionM[2] + deltaM[2]],
        deltaM, snapNodeId: null,
      });
    };

    return (
      <div className="relative h-full w-full overflow-hidden bg-slate-950">
        <canvas ref={canvasRef} className={`block h-full w-full ${pipingToolMode === "draw" && workspaceMode === "piping" ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"}`} />
        {contextLost&&<div role="status" className="absolute inset-0 z-50 grid place-items-center bg-slate-950/90 text-amber-200">WebGL context lost. Model and inputs remain retained; waiting for browser restoration.</div>}
        <div ref={pinsLayerRef} className="pointer-events-none absolute inset-0 z-20 overflow-hidden" />
        <div ref={hotspotsLayerRef} className="pointer-events-none absolute inset-0 z-20 overflow-hidden" />

        {!hideViewCube && (
          <ViewCubeHud ref={viewCubeRef} onSelectView={(p) => engineRef.current?.snapToView(p)} onFitView={() => engineRef.current?.fitToScene()} onToggleProjection={toggleProjection} />
        )}

        <Suspense fallback={null}><ViewportToolbars
          workspaceMode={workspaceMode}
          pickFilter={pickFilter} gizmoMode={gizmoMode} gizmoSpace={gizmoSpace} snapEnabled={snapEnabled}
          gridVisible={gridVisible} canvasFocused={canvasFocused}
          pipingToolMode={pipingToolMode} drawOptions={drawOptions} drawPreview={drawPreview}
          onSetPickFilter={(m) => { setPickFilterState(m); engineRef.current?.setPickFilter(m); }}
          onToggleGizmo={toggleGizmo}
          onToggleGizmoSpace={() => { const n: GizmoSpace = gizmoSpace === "world" ? "local" : "world"; setGizmoSpaceState(n); engineRef.current?.setGizmoSpace(n); }}
          onToggleSnap={() => { const n = !snapEnabled; setSnapEnabled(n); engineRef.current?.setGizmoSnap(n ? 0.05 : null, n ? 15 : null); }}
          onToggleGrid={() => { const n = !gridVisible; setGridVisible(n); engineRef.current?.setGridVisible(n); }}
          onFitView={() => engineRef.current?.fitToScene()}
          onToggleCanvasFocus={onToggleCanvasFocus}
          onSetPipingToolMode={setPipingMode}
          onChangeDrawOptions={updateDrawOpts}
          onCommitTypedLength={commitTypedRun}
        /></Suspense>

        {workspaceMode === "piping" && pipingSpec && (
          <Suspense fallback={null}>
            <ViewportPipingHud
              network={pipingSpec} selection={pipingSelection} toolMode={pipingToolMode}
              onStartDrawFrom={(id) => { updateDrawOpts({ fromNodeId: id }); setPipingMode("draw"); }}
              onDragNode={(id) => { onPipingPickRef.current?.({ kind: "node", id }); setPipingMode(pipingToolMode === "move_node" ? "select" : "move_node"); }}
              onToggleKind={(k) => onPipingToggleKind?.(k)}
              onFocusSelected={() => {
                if (!pipingSelection) return;
                const n = pipingSelection.kind === "node"
                  ? pipingSpec.nodes.find((x) => x.id === pipingSelection.id)
                  : (() => {
                    const s = pipingSpec.segments.find((x) => x.id === pipingSelection.id);
                    const a = s ? pipingSpec.nodes.find((x) => x.id === s.startNodeId) : undefined;
                    const b = s ? pipingSpec.nodes.find((x) => x.id === s.endNodeId) : undefined;
                    return a && b ? { positionM: [(a.positionM[0] + b.positionM[0]) * 0.5, (a.positionM[1] + b.positionM[1]) * 0.5, (a.positionM[2] + b.positionM[2]) * 0.5] as Vec3 } : undefined;
                  })();
                if (n) engineRef.current?.focusPoint(n.positionM, 2.4);
              }}
              onDeleteSelected={() => onPipingDeleteSelected?.()}
            />
          </Suspense>
        )}

        <div ref={probeBoxRef} style={{ display: "none" }} className="pointer-events-none absolute left-0 top-0 z-30 w-52 rounded border border-sky-500/60 bg-slate-950/92 px-2.5 py-2 font-mono text-[11px] leading-snug text-slate-100 shadow-xl backdrop-blur">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-sky-400">FEA Probe</div>
          <div ref={probeTextRef} className="whitespace-pre" />
        </div>

        <div className="pointer-events-none absolute bottom-2 left-2.5 z-10 flex max-w-[calc(100%-20px)] flex-wrap items-center gap-2 rounded bg-slate-950/85 px-2.5 py-1 font-mono text-[10px] text-slate-300 ring-1 ring-slate-800/80">
          <div ref={statsHudRef}>Initializing Three.js viewport...</div>
          <span className="text-slate-600">|</span>
          <span ref={hoverHudRef} className="text-sky-300">Hover: —</span>
        </div>
      </div>
    );
  }
);
