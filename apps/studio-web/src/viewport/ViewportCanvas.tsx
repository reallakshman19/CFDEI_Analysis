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
  type PickFilterMode,
  type PinnedFeaProbe,
  type PipingPickHit,
  type ShellSubmodelRenderData,
  type StandardViewPreset,
  type ViewportFeaStyle,
  type ViewportPickHit,
} from "@g3d/viewport-gpu";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { historyManager, useSceneStore } from "../state";
import { buildBoxPreviewMesh } from "./primitivePreview";
import { ViewCubeHud, type ViewCubeHandle } from "./ViewCubeHud";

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
  setGizmoMode: (mode: GizmoMode) => void;
  setPickFilter: (mode: PickFilterMode) => void;
  upsertImportedMesh: (nodeId: string, mesh: MeshBufferPayload) => void;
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
  hideViewCube?: boolean;
  onPickSelect?: (hit: ViewportPickHit | null, additive: boolean) => void;
  onFeaPinRequest?: (hit: FeaProbeHit, mesh: VolumeMeshPayload) => void;
  onPipingPick?: (hit: PipingPickHit | null) => void;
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
  function ViewportCanvas({ kernel, hideViewCube = false, onPickSelect, onFeaPinRequest, onPipingPick, onStatusMessage }, ref) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const engineRef = useRef<ViewportEngine | null>(null);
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
    const [pickFilter, setPickFilterState] = useState<PickFilterMode>("face");
    const [gridVisible, setGridVisible] = useState(true);

    const onPickRef = useRef(onPickSelect);
    const onFeaPinRef = useRef(onFeaPinRequest);
    const onPipingPickRef = useRef(onPipingPick);
    const onStatusRef = useRef(onStatusMessage);
    onPickRef.current = onPickSelect;
    onFeaPinRef.current = onFeaPinRequest;
    onPipingPickRef.current = onPipingPick;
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
            onPickClick: (hit, additive) => onPickRef.current?.(hit, additive),
            onPipingPickClick: (hit) => onPipingPickRef.current?.(hit),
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
            onFeaProbe: (hit, cssX, cssY) => {
              const box = probeBoxRef.current;
              const text = probeTextRef.current;
              if (!box || !text) return;
              if (!hit) { box.style.display = "none"; return; }
              const maxW = Math.max(0, (canvasRef.current?.clientWidth ?? 400) - 210);
              const maxH = Math.max(0, (canvasRef.current?.clientHeight ?? 300) - 105);
              box.style.display = "block";
              box.style.transform = `translate3d(${Math.min(maxW, Math.max(8, cssX + 16))}px, ${Math.min(maxH, Math.max(8, cssY + 16))}px, 0)`;
              text.textContent =
                `Von Mises: ${(hit.vonMisesPa / 1e6).toFixed(2)} MPa\n` +
                `Disp:      ${(hit.displacementMagM * 1000).toFixed(4)} mm\n` +
                `Safety F.: ${hit.safetyFactor.toFixed(2)}x\n` +
                `Elem #${hit.elementId} (J=${hit.elementQuality.toFixed(2)})`;
            },
            onFeaPinClick: (hit, mesh) => onFeaPinRef.current?.(hit, mesh),
            onPinnedProbesProject: (projected) => {
              const layer = pinsLayerRef.current;
              if (!layer) return;
              const pool = pinElementsRef.current;
              const liveIds = new Set<string>();
              for (const item of projected) {
                const { probe } = item;
                liveIds.add(probe.id);
                let el = pool.get(probe.id);
                if (!el) {
                  el = document.createElement("div");
                  el.className = "pointer-events-none absolute left-0 top-0 flex items-center gap-1.5 will-change-transform";
                  el.innerHTML =
                    `<span class="h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-amber-400 shadow"></span>` +
                    `<span class="rounded border border-amber-400/70 bg-slate-950/90 px-1.5 py-0.5 font-mono text-[10px] leading-tight text-amber-100 shadow-lg whitespace-nowrap"></span>`;
                  layer.appendChild(el);
                  pool.set(probe.id, el);
                }
                if (!item.visible) { el.style.display = "none"; continue; }
                el.style.display = "flex";
                el.style.transform = `translate3d(${item.cssX.toFixed(1)}px, ${item.cssY.toFixed(1)}px, 0)`;
                const badge = el.lastElementChild as HTMLSpanElement | null;
                if (badge) {
                  badge.textContent = `${probe.label} · ${(probe.vonMisesPa / 1e6).toFixed(1)} MPa · ${(probe.displacementMagM * 1000).toFixed(3)} mm`;
                }
              }
              for (const [id, el] of pool) {
                if (!liveIds.has(id)) { el.remove(); pool.delete(id); }
              }
            },
            onHotspotsProject: (hotspots) => {
              const layer = hotspotsLayerRef.current;
              if (!layer) return;
              const pool = hotspotElsRef.current;
              const live = new Set<string>();
              for (const h of hotspots) {
                live.add(h.kind);
                let el = pool.get(h.kind);
                if (!el) {
                  el = document.createElement("div");
                  layer.appendChild(el);
                  pool.set(h.kind, el);
                }
                if (!h.visible) { el.style.display = "none"; continue; }
                el.style.display = "block";
                el.style.transform = `translate3d(${h.cssX.toFixed(1)}px, ${(h.cssY - 6).toFixed(1)}px, 0)`;
                el.className = `pointer-events-none absolute left-0 top-0 -translate-x-1/2 -translate-y-full rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold shadow-lg whitespace-nowrap ${
                  h.kind === "max"
                    ? "border-rose-400 bg-rose-950/95 text-rose-200"
                    : "border-sky-400 bg-sky-950/95 text-sky-200"
                }`;
                el.textContent = `${h.kind.toUpperCase()}: ${h.value.toPrecision(3)}`;
              }
              for (const [k, el] of pool) {
                if (!live.has(k)) { el.remove(); pool.delete(k); }
              }
            },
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
        setClipPlane(enabled, offset = 0, normal = [0, 1, 0]) {
          engineRef.current?.setClipPlane({ enabled, normal, offset });
        },
        setSelection(nodeId, faceId = 0, edgeId = 0) { engineRef.current?.setSelection(nodeId, faceId, edgeId); },
        setFeaResult(mesh, result, style) { engineRef.current?.setFeaResult(mesh, result, style); },
        setVolumetricSliceCap(slice) { engineRef.current?.setVolumetricSliceCap(slice); },
        updateFeaStyle(style) { engineRef.current?.updateFeaStyle(style); },
        setFeaAnimationMode(mode) { engineRef.current?.setFeaAnimationMode(mode); },
        clearFeaResult() {
          if (probeBoxRef.current) probeBoxRef.current.style.display = "none";
          engineRef.current?.clearFeaResult();
        },
        setPinnedProbes(pins) { engineRef.current?.setPinnedProbes(pins); },
        setBoundaryConditionGlyphs(constraints, loads, visible = true) {
          engineRef.current?.setBoundaryConditionGlyphs(constraints, loads, visible);
        },
        snapToView(preset) { engineRef.current?.snapToView(preset); },
        fitToScene() { engineRef.current?.fitToScene(); },
        setGizmoMode(mode) { setGizmoModeState(mode); engineRef.current?.setGizmoMode(mode); },
        setPickFilter(mode) { setPickFilterState(mode); engineRef.current?.setPickFilter(mode); },
        upsertImportedMesh(nodeId, mesh) { engineRef.current?.upsertMesh(nodeId, mesh, { transform: IDENTITY_TRANSFORM, visible: true }); },
        setPipingNetwork(spec, report, selectedId = null) { engineRef.current?.setPipingNetwork(spec, report, selectedId); },
        clearPipingNetwork() { engineRef.current?.clearPipingNetwork(); },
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

    const toggleGizmo = (mode: GizmoMode) => {
      const next = gizmoMode === mode ? "off" : mode;
      setGizmoModeState(next);
      engineRef.current?.setGizmoMode(next);
    };

    const toggleProjection = () => {
      const eng = engineRef.current;
      if (!eng) return;
      const cur = eng.getCamera().projection;
      eng.setProjection(cur === "perspective" ? "orthographic" : "perspective");
    };

    return (
      <div className="relative h-full w-full overflow-hidden bg-slate-950">
        <canvas ref={canvasRef} className="block h-full w-full cursor-grab active:cursor-grabbing" />
        <div ref={pinsLayerRef} className="pointer-events-none absolute inset-0 z-20 overflow-hidden" />
        <div ref={hotspotsLayerRef} className="pointer-events-none absolute inset-0 z-20 overflow-hidden" />

        {!hideViewCube && (
          <ViewCubeHud
            ref={viewCubeRef}
            onSelectView={(p) => engineRef.current?.snapToView(p, true)}
            onFitView={() => engineRef.current?.fitToScene()}
            onToggleProjection={toggleProjection}
          />
        )}

        <div className="pointer-events-auto absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-950/90 px-2 py-1 font-mono text-[11px] text-slate-200 shadow-xl backdrop-blur">
          <button type="button" onClick={() => { setPickFilterState("face"); engineRef.current?.setPickFilter("face"); }}
            className={`rounded px-2 py-0.5 ${pickFilter === "face" ? "bg-sky-600 text-white" : "hover:bg-slate-800"}`}>Face</button>
          <button type="button" onClick={() => { setPickFilterState("edge"); engineRef.current?.setPickFilter("edge"); }}
            className={`rounded px-2 py-0.5 ${pickFilter === "edge" ? "bg-sky-600 text-white" : "hover:bg-slate-800"}`}>Edge</button>
          <span className="mx-1 h-3.5 w-px bg-slate-700" />
          <button type="button" onClick={() => toggleGizmo("translate")}
            className={`rounded px-2 py-0.5 ${gizmoMode === "translate" ? "bg-amber-600 text-white" : "hover:bg-slate-800"}`}>Move</button>
          <button type="button" onClick={() => toggleGizmo("rotate")}
            className={`rounded px-2 py-0.5 ${gizmoMode === "rotate" ? "bg-amber-600 text-white" : "hover:bg-slate-800"}`}>Rotate</button>
          <button type="button" onClick={() => toggleGizmo("scale")}
            className={`rounded px-2 py-0.5 ${gizmoMode === "scale" ? "bg-amber-600 text-white" : "hover:bg-slate-800"}`}>Scale</button>
          <span className="mx-1 h-3.5 w-px bg-slate-700" />
          <button type="button" onClick={() => { const n = !gridVisible; setGridVisible(n); engineRef.current?.setGridVisible(n); }}
            className={`rounded px-2 py-0.5 ${gridVisible ? "bg-slate-800 text-sky-300" : "text-slate-500 hover:bg-slate-800"}`}>Grid</button>
        </div>

        <div
          ref={probeBoxRef}
          style={{ display: "none" }}
          className="pointer-events-none absolute left-0 top-0 z-30 w-52 rounded border border-sky-500/60 bg-slate-950/92 px-2.5 py-2 font-mono text-[11px] leading-snug text-slate-100 shadow-xl backdrop-blur"
        >
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-sky-400">FEA Probe</div>
          <div ref={probeTextRef} className="whitespace-pre" />
        </div>

        <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded bg-slate-950/85 px-3 py-1.5 font-mono text-[11px] text-slate-300 ring-1 ring-slate-800">
          <div ref={statsHudRef}>Initializing Three.js viewport...</div>
          <span className="text-slate-600">|</span>
          <span ref={hoverHudRef} className="text-sky-300">Hover: —</span>
        </div>
      </div>
    );
  }
);
