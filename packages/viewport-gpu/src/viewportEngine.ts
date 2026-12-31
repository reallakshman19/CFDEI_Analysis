import {WebglContextGuard} from "./webglContextGuard";
import type {
  CameraState,
  FeaConstraint,
  FeaLoad,
  FeaResultPayload,
  MeshBufferPayload,
  Transform3D,
  VolumeMeshPayload,
  NonlinearPipeStressResult,
  NonlinearPipeStressSpec,
  OpenFoamVtkSlicePayload,
  PipingNetworkSpec,
  PipingScreeningReport,
  VolumetricSlicePayload,
} from "@g3d/core-contracts";
import * as THREE from "three";
import { BcGlyphLayer } from "./bcGlyphLayer";
import { CadStudioEnvironment } from "./cadEnvironment";
import { CadMeshLayer } from "./cadMeshLayer";
import { CadCameraRig } from "./cameraRig";
import { extractFeaHotspots, type FeaHotspotPair } from "./feaHotspots";
import type { PinnedFeaProbe } from "./feaPinnedProbes";
import type { FeaProbeHit } from "./feaProbe";
import { aggregateSceneTriangles, emitFeaAnnotationsHelper, resolveHitFocusPoint, syncBcGlyphsHelper } from "./feaOverlayHelper";
import { FeaRenderLayer } from "./feaRenderLayer";
import { CadGizmoController } from "./gizmoController";
import { intersectGroundPlane, PipingDrawTool, resolvePipingFocusPoint } from "./pipingDrawTool";
import { PipingOverlayLayer } from "./pipingOverlayLayer";
import { extractActiveCadMeshFromGroup, MultiPhysicsOverlayLayer } from "./multiPhysicsOverlayLayer";
import { ShellSubmodelLayer, type ShellSubmodelRenderData } from "./shellSubmodelLayer";
import { ViewportPointerDispatcher } from "./pointerDispatcher";
import type {
  FeaAnimationMode, GizmoMode, GizmoSpace, PickFilterMode, PipingDrawOptions, PipingToolMode,
  StandardViewPreset, ViewportBackendKind, ViewportCallbacks, ViewportClipPlane,
  ViewportFeaStyle, ViewportMeshOptions, ViewportPickHit, ViewportSelectionHighlight,
} from "./types";

export class ViewportEngine {
  readonly backendKind: ViewportBackendKind = "three-webgl2";

  private readonly renderer: THREE.WebGLRenderer;
  private contextGuard?:WebglContextGuard;
  private readonly scene = new THREE.Scene();
  private readonly cameraRig: CadCameraRig;
  private readonly env = new CadStudioEnvironment();
  private readonly cadLayer = new CadMeshLayer();
  private readonly feaLayer = new FeaRenderLayer();
  private readonly bcLayer = new BcGlyphLayer();
  private readonly pipingLayer = new PipingOverlayLayer();
  private readonly pipingDraw = new PipingDrawTool();
  private readonly shellSubLayer = new ShellSubmodelLayer();
  private readonly multiPhysLayer = new MultiPhysicsOverlayLayer();
  private readonly gizmo: CadGizmoController;
  private readonly pointer: ViewportPointerDispatcher;
  private readonly raycaster = new THREE.Raycaster();
  private readonly resizeObserver: ResizeObserver;
  private readonly viewProjScratch = new Float32Array(16);
  private readonly ndcPointer = new THREE.Vector2();
  private clipPlane: ViewportClipPlane = { enabled: false, normal: [0, 1, 0], offset: 0 };
  private pickFilter: PickFilterMode = "face";
  private pipingToolMode: PipingToolMode = "select";
  private activePipingSpec: PipingNetworkSpec | null = null;
  private activePipingNetId: string | null = null;
  private pipingSelectedId: string | null = null;
  private highlight: ViewportSelectionHighlight = {
    selectedNodeId: null, selectedFaceId: 0, selectedEdgeId: 0,
    hoveredNodeId: null, hoveredFaceId: 0, hoveredEdgeId: 0,
  };

  private pinnedProbes: PinnedFeaProbe[] = [];
  private hotspots: FeaHotspotPair | null = null;
  private activeConstraints: readonly FeaConstraint[] = [];
  private activeLoads: readonly FeaLoad[] = [];

  private rafId: number | null = null;
  private benchmarkRafId: number | null = null;
  private dirty = true;
  private disposed = false;
  private lastFrameMs = 0;
  private lastPickMs = 0;
  private smoothedFps = 60;
  private lastFrameTimestamp = 0;
  private lastStatsEmit = 0;

  private constructor(private readonly canvas: HTMLCanvasElement, private readonly callbacks: ViewportCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.renderer.localClippingEnabled = true;
    this.scene.background = new THREE.Color(0x0f172a);
    this.scene.add(this.env.group, this.cadLayer.root, this.feaLayer.root, this.bcLayer.root, this.pipingLayer.root, this.pipingDraw.root, this.shellSubLayer.root, this.multiPhysLayer.root);

    this.cameraRig = new CadCameraRig(canvas, () => this.requestRender(), (s) => this.callbacks.onCameraCommit?.(s));
    this.gizmo = new CadGizmoController(this.cameraRig.activeCamera, canvas, this.cameraRig.controls, this.scene, {
      onRenderNeeded: () => this.requestRender(),
      onTransient: (id, t) => { if (!id.startsWith("__piping_node__:")) this.callbacks.onTransformTransient?.(id, t); },
      onCommit: (id, t) => {
        if (id.startsWith("__piping_node__:")) { this.callbacks.onPipingNodeMoveCommit?.(id.slice("__piping_node__:".length), [...t.position] as [number, number, number]); return; }
        this.refreshBcGlyphs(); this.callbacks.onTransformCommit?.(id, t);
      },
    });
    this.pointer = new ViewportPointerDispatcher(canvas, {
      isInteractionBlocked: () => this.gizmo.isDragging||Boolean(this.contextGuard?.isContextLost),
      onHoverCss: (cx, cy) => this.handleHover(cx, cy),
      onClickCss: (cx, cy, additive) => this.handleClick(cx, cy, additive),
      onDoubleClickCss: (cx, cy) => this.handleDoubleClick(cx, cy),
    });
    this.resizeObserver = new ResizeObserver(() => this.syncCanvasSize());
    this.resizeObserver.observe(canvas);
    this.contextGuard=new WebglContextGuard(canvas,this.renderer,this.scene,{
      onLost:()=>{if(this.rafId!==null)cancelAnimationFrame(this.rafId);this.rafId=null;this.startOrbitBenchmark(false);this.callbacks.onContextLost?.(true);},
      onRestored:()=>{this.callbacks.onContextLost?.(false);this.syncCanvasSize();this.requestRender();}
    });
    this.syncCanvasSize();
  }

  static async create(canvas: HTMLCanvasElement, callbacks: ViewportCallbacks = {}): Promise<ViewportEngine> { return new ViewportEngine(canvas, callbacks); }
  setCamera(state: CameraState): void { this.cameraRig.setState(state); this.gizmo.setCamera(this.cameraRig.activeCamera); }
  getCamera(): CameraState { return this.cameraRig.getState(); }
  setProjection(projection: "perspective" | "orthographic"): void { this.cameraRig.setProjection(projection); this.gizmo.setCamera(this.cameraRig.activeCamera); this.requestRender(); }
  snapToView(preset: StandardViewPreset, instant = false): void { this.cameraRig.snapToView(preset, instant); }
  focusPoint(pt: [number, number, number], radiusM = 1.6): void { this.cameraRig.focusPoint(pt, radiusM); }
  fitToScene(): void {
    const box = this.shellSubLayer.isActive ? this.shellSubLayer.computeBounds()
      : this.multiPhysLayer.isActive ? this.multiPhysLayer.computeBounds()
      : this.pipingLayer.isActive ? this.pipingLayer.computeBounds()
      : this.cadLayer.computeSceneBounds();
    if (!box.isEmpty()) this.cameraRig.fitToBox(box);
  }

  setPipingNetwork(spec: PipingNetworkSpec | null, report: PipingScreeningReport | null, selectedId: string | null = null): void {
    const isNewNet = Boolean(spec && spec.id !== this.activePipingNetId);
    this.activePipingSpec = spec;
    this.activePipingNetId = spec?.id ?? null;
    this.pipingSelectedId = selectedId;
    this.pipingLayer.setNetwork(spec, report, selectedId);
    this.cadLayer.setSolidsVisible(!spec, false);
    this.syncPipingNodeGizmo();
    if (isNewNet) {
      const box = this.pipingLayer.computeBounds();
      if (!box.isEmpty()) this.cameraRig.fitToBox(box);
    }
    this.requestRender();
  }

  setPipingToolMode(mode: PipingToolMode): void {
    this.pipingToolMode = mode;
    if (mode !== "draw") { this.pipingDraw.hidePreview(); this.callbacks.onPipingDrawPreview?.(null); }
    this.syncPipingNodeGizmo();
    this.requestRender();
  }

  setPipingDrawOptions(opts: Partial<PipingDrawOptions>): void {
    this.pipingDraw.setOptions(opts);
    this.requestRender();
  }

  private syncPipingNodeGizmo(): void {
    if (this.pipingToolMode !== "move_node" || !this.activePipingSpec) {
      if (this.pipingToolMode !== "select" && !this.highlight.selectedNodeId) this.gizmo.attach(null, null);
      return;
    }
    const pivot = this.pipingDraw.syncNodePivot(this.activePipingSpec, this.pipingSelectedId);
    if (pivot && this.pipingSelectedId) {
      this.gizmo.setMode("translate");
      this.gizmo.attach(`__piping_node__:${this.pipingSelectedId}`, pivot);
    } else {
      this.gizmo.attach(null, null);
    }
  }

  clearPipingNetwork(): void {
    this.pipingLayer.clear();
    this.pipingDraw.hidePreview();
    this.activePipingSpec = null;
    this.activePipingNetId = null;
    this.gizmo.attach(null, null);
    if (!this.feaLayer.isActive && !this.shellSubLayer.isActive) this.cadLayer.setSolidsVisible(true, false);
    this.requestRender();
  }

  setShellSubmodel(data: ShellSubmodelRenderData | null): void {
    this.pipingLayer.root.visible=!data;
    this.shellSubLayer.setSubmodel(data);
    this.cadLayer.setSolidsVisible(!data && !this.pipingLayer.isActive && !this.feaLayer.isActive && !this.multiPhysLayer.hasPipeStress, false);
    this.requestRender();
  }
  setPipeStressOverlay(spec: NonlinearPipeStressSpec | null, res: NonlinearPipeStressResult | null, deformScale = 25): void {
    this.pipingLayer.root.visible=!(spec&&res)&&!this.shellSubLayer.isActive;
    this.multiPhysLayer.setPipeStressResult(spec, res, deformScale);
    this.cadLayer.setSolidsVisible(!spec && !this.pipingLayer.isActive && !this.feaLayer.isActive && !this.shellSubLayer.isActive, false);
    this.requestRender();
  }
  setOpenFoamSliceOverlay(slice: OpenFoamVtkSlicePayload | null, field: "velocity" | "pressure" = "velocity"): void {
    this.multiPhysLayer.setOpenFoamVtkSlice(slice, field); this.requestRender();
  }
  getActiveCadMesh(preferredNodeId?: string): MeshBufferPayload | null {
    return extractActiveCadMeshFromGroup(this.cadLayer.root, preferredNodeId);
  }
  setGridVisible(visible: boolean): void { this.env.setGridVisible(visible); this.requestRender(); }
  setTriadVisible(visible: boolean): void { this.env.setTriadVisible(visible); this.requestRender(); }
  setPickFilter(mode: PickFilterMode): void { this.pickFilter = mode; }

  setGizmoMode(mode: GizmoMode): void {
    this.gizmo.setMode(mode);
    const targetObj = this.highlight.selectedNodeId ? this.cadLayer.getBodyGroup(this.highlight.selectedNodeId) : null;
    this.gizmo.attach(this.highlight.selectedNodeId, targetObj);
  }
  setGizmoSpace(space: GizmoSpace): void { this.gizmo.setSpace(space); }
  setGizmoSnap(translationStepM: number | null, rotationDeg: number | null): void {
    this.gizmo.setSnap(translationStepM, rotationDeg);
  }

  setSelection(nodeId: string | null, faceId = 0, edgeId = 0): void {
    this.highlight = { ...this.highlight, selectedNodeId: nodeId, selectedFaceId: faceId, selectedEdgeId: edgeId };
    this.cadLayer.applyHighlight(this.highlight);
    this.gizmo.attach(nodeId, nodeId ? this.cadLayer.getBodyGroup(nodeId) : null);
    this.requestRender();
  }

  upsertMesh(nodeId: string, mesh: MeshBufferPayload, options: ViewportMeshOptions): void {
    this.cadLayer.upsertMesh(nodeId, mesh, options);
    if (this.feaLayer.isActive) this.cadLayer.setSolidsVisible(false, this.feaLayer.showUndeformedEdges);
    this.refreshBcGlyphs();
    this.requestRender();
  }

  setMeshTransformTransient(nodeId: string, transform: Transform3D): void {
    this.cadLayer.setMeshTransform(nodeId, transform);
    this.requestRender();
  }

  setMeshVisibility(nodeId: string, visible: boolean): void {
    this.cadLayer.setMeshVisibility(nodeId, visible);
    this.requestRender();
  }

  removeMesh(nodeId: string): void {
    if (this.highlight.selectedNodeId === nodeId) this.gizmo.attach(null, null);
    this.cadLayer.removeMesh(nodeId);
    this.refreshBcGlyphs();
    this.requestRender();
  }

  setClipPlane(clipPlane: ViewportClipPlane): void {
    this.clipPlane = { ...clipPlane, normal: [...clipPlane.normal] };
    const threePlane = clipPlane.enabled ? new THREE.Plane(new THREE.Vector3(...clipPlane.normal).normalize(), -clipPlane.offset) : null;
    this.cadLayer.setClipPlane(threePlane); this.feaLayer.setClipPlane(this.clipPlane); this.requestRender();
  }
  setBoundaryConditionGlyphs(constraints: readonly FeaConstraint[], loads: readonly FeaLoad[], visible = true): void {
    this.activeConstraints = constraints; this.activeLoads = loads;
    this.bcLayer.setVisible(visible); this.refreshBcGlyphs(); this.requestRender();
  }
  private refreshBcGlyphs(): void { syncBcGlyphsHelper(this.cadLayer, this.bcLayer, this.activeConstraints, this.activeLoads); }

  setFeaResult(mesh: VolumeMeshPayload, result: FeaResultPayload, style: ViewportFeaStyle): void {
    this.feaLayer.setResult(mesh, result, style); this.feaLayer.setClipPlane(this.clipPlane);
    this.cadLayer.setSolidsVisible(false, style.showUndeformedEdges); this.gizmo.attach(null, null);
    this.hotspots = extractFeaHotspots(mesh, result, style.field); this.requestRender();
  }
  setVolumetricSliceCap(slice: VolumetricSlicePayload | null): void { this.feaLayer.setVolumetricSliceCap(slice); this.requestRender(); }
  updateFeaStyle(style: ViewportFeaStyle): void {
    const prevField = this.feaLayer.currentStyle?.field;
    this.feaLayer.updateStyle(style);
    if (this.feaLayer.isActive) {
      this.cadLayer.setSolidsVisible(false, style.showUndeformedEdges);
      if (prevField !== style.field && this.feaLayer.currentMesh && this.feaLayer.currentResult) {
        this.hotspots = extractFeaHotspots(this.feaLayer.currentMesh, this.feaLayer.currentResult, style.field);
      }
    }
    this.requestRender();
  }
  setFeaAnimationMode(mode: FeaAnimationMode): void { this.feaLayer.setAnimationMode(mode); this.requestRender(); }
  clearFeaResult(): void {
    this.feaLayer.clear(); this.cadLayer.setSolidsVisible(true, false);
    this.pinnedProbes = []; this.hotspots = null;
    this.callbacks.onPinnedProbesProject?.([]); this.callbacks.onHotspotsProject?.([]); this.requestRender();
  }
  setPinnedProbes(pins: readonly PinnedFeaProbe[]): void { this.pinnedProbes = [...pins]; this.requestRender(); }
  startOrbitBenchmark(active: boolean): void {
    if (!active) { if (this.benchmarkRafId !== null) { cancelAnimationFrame(this.benchmarkRafId); this.benchmarkRafId = null; } return; }
    if (this.benchmarkRafId !== null) return;
    const step = () => { if (!this.disposed) { this.cameraRig.nudgeOrbit(0.015); this.benchmarkRafId = requestAnimationFrame(step); } };
    this.benchmarkRafId = requestAnimationFrame(step);
  }
  private setRayFromCss(cssX: number, cssY: number): void {
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    this.ndcPointer.set((cssX / w) * 2 - 1, 1 - (cssY / h) * 2);
    this.raycaster.setFromCamera(this.ndcPointer, this.cameraRig.activeCamera);
  }
  private linesOnly=false;
  centerlines(enabled:boolean,ratio=.5,combine=false,solid?:number){
    this.linesOnly=enabled||combine||solid!==undefined;this.renderer.shadowMap.enabled=!enabled&&solid===undefined;this.pipingLayer.centerlines(enabled,combine,solid===.25);
    this.renderer.setPixelRatio(enabled?ratio:solid??Math.min(window.devicePixelRatio || 1,2));
    this.requestRender();
  }
  private arrow?:THREE.ArrowHelper;
  studyArrow(pos:readonly number[]|null,dir:readonly number[],moment:boolean){
    if(this.arrow){this.scene.remove(this.arrow);this.arrow.dispose();this.arrow=undefined;}
    if(pos&&Math.hypot(...dir)){
      const arrow=new THREE.ArrowHelper(new THREE.Vector3(...dir),new THREE.Vector3(...pos),1.15,moment?0xffac45:0x2cffee,.23,.16);
      for(const obj of [arrow.line,arrow.cone]){
        (obj.material as THREE.Material).depthTest=false;obj.renderOrder=999;
      }
      this.scene.add(arrow);this.arrow=arrow;
    }
    this.requestRender();
  }
  pipeAt(clientX:number,clientY:number){
    const b=this.canvas.getBoundingClientRect();
    this.setRayFromCss(clientX-b.left,clientY-b.top);
    return this.pipingLayer.pickRay(this.raycaster);
  }
  pickAtSync(cssX: number, cssY: number): ViewportPickHit | null {
    const t0 = performance.now(); this.setRayFromCss(cssX, cssY);
    const hit = this.cadLayer.pickRay(this.raycaster, this.pickFilter); this.lastPickMs = performance.now() - t0; return hit;
  }
  probeFeaAtSync(cssX: number, cssY: number): FeaProbeHit | null {
    if (!this.feaLayer.isActive) return null;
    const t0 = performance.now(); this.setRayFromCss(cssX, cssY);
    const o = this.raycaster.ray.origin, d = this.raycaster.ray.direction;
    const hit = this.feaLayer.probeRay([o.x, o.y, o.z], [d.x, d.y, d.z]); this.lastPickMs = performance.now() - t0; return hit;
  }

  private handleHover(cx: number, cy: number): void {
    if (this.pipingLayer.isActive) {
      this.setRayFromCss(cx, cy);
      if (this.pipingToolMode === "draw") {
        const info = this.pipingDraw.updateHover(this.raycaster, this.cameraRig.activeCamera.position, this.activePipingSpec, true);
        this.callbacks.onPipingDrawPreview?.(info);
        if (info) this.callbacks.onHoverWorldPoint?.(info.endM);
        this.requestRender();
      } else {
        this.callbacks.onHoverWorldPoint?.(intersectGroundPlane(this.raycaster));
      }
      return;
    }
    if (this.feaLayer.isActive) { this.callbacks.onFeaProbe?.(this.probeFeaAtSync(cx, cy), cx, cy); return; }
    const hit = this.pickAtSync(cx, cy);
    this.highlight = { ...this.highlight, hoveredNodeId: hit?.nodeId ?? null, hoveredFaceId: hit?.faceId ?? 0, hoveredEdgeId: hit?.edgeId ?? 0 };
    this.cadLayer.applyHighlight(this.highlight);
    this.callbacks.onHoverChange?.(hit);
    if (hit?.worldPoint) this.callbacks.onHoverWorldPoint?.(hit.worldPoint);
    this.requestRender();
  }

  private handleDoubleClick(cx: number, cy: number): void {
    this.setRayFromCss(cx, cy);
    const res = resolveHitFocusPoint(
      this.pipingLayer.isActive, this.activePipingSpec,
      () => this.pipingLayer.pickRay(this.raycaster),
      () => this.pickAtSync(cx, cy),
      resolvePipingFocusPoint
    );
    if (res) this.cameraRig.focusPoint(res.pt, res.radius);
  }

  private handleClick(cx: number, cy: number, additive: boolean): void {
    if(this.shellSubLayer.isActive)return;
    if (this.pipingLayer.isActive) {
      this.setRayFromCss(cx, cy);
      if (this.pipingToolMode === "draw") {
        const commit = this.pipingDraw.buildCommitPayload(this.activePipingSpec);
        if (commit) { this.callbacks.onPipingDrawCommit?.(commit); return; }
      }
      const hit = this.pipingLayer.pickRay(this.raycaster);
      this.callbacks.onPipingPickClick?.(hit);
      return;
    }
    if (this.feaLayer.isActive) {
      const probe = this.probeFeaAtSync(cx, cy);
      if (probe && this.feaLayer.currentMesh) this.callbacks.onFeaPinClick?.(probe, this.feaLayer.currentMesh);
      return;
    }
    const hit = this.pickAtSync(cx, cy);
    this.setSelection(hit?.nodeId ?? null, hit?.faceId ?? 0, hit?.edgeId ?? 0);
    this.callbacks.onPickClick?.(hit, additive);
  }

  requestRender(): void {
    this.dirty = true;
    if (this.rafId !== null || this.disposed || this.contextGuard?.isContextLost) return;
    this.rafId = requestAnimationFrame(this.renderFrame);
  }

  private readonly renderFrame = (now: number): void => {
    this.rafId = null;
    if (this.disposed||this.contextGuard?.isContextLost) return;

    const camMoving = this.cameraRig.tick(now);
    const feaAnimating = this.feaLayer.tickAnimation(now);
    if(this.env.setMotionPreview(this.linesOnly&&camMoving))this.dirty=true;
    if (!this.dirty && !camMoving && !feaAnimating) return;
    this.dirty = false;

    const t0 = performance.now();
    const cam = this.cameraRig.activeCamera;
    this.env.updateForCamera(cam.position, this.cameraRig.controls.target);
    this.renderer.render(this.scene, cam);
    this.lastFrameMs = performance.now() - t0;

    this.callbacks.onCameraOrientation?.(this.cameraRig.getInverseQuaternion(), this.cameraRig.currentProjection);

    if (this.feaLayer.isActive && (this.pinnedProbes.length > 0 || this.hotspots)) {
      emitFeaAnnotationsHelper(
        this.feaLayer, this.pinnedProbes, this.hotspots,
        this.cameraRig.getViewProjectionMatrix(this.viewProjScratch),
        this.canvas.clientWidth, this.canvas.clientHeight, this.clipPlane, this.callbacks
      );
    }

    if (this.lastFrameTimestamp > 0) {
      const dt = now - this.lastFrameTimestamp;
      if (dt > 0 && dt < 500) this.smoothedFps = this.smoothedFps * 0.85 + (1000 / dt) * 0.15;
    }
    this.lastFrameTimestamp = now;

    if (this.callbacks.onStats && now - this.lastStatsEmit > 250) {
      this.lastStatsEmit = now;
      const stats = aggregateSceneTriangles(this.cadLayer, [
        { active: this.shellSubLayer.isActive, root: this.shellSubLayer.root },
        { active: this.multiPhysLayer.isActive, root: this.multiPhysLayer.root },
        { active: this.pipingLayer.isActive, root: this.pipingLayer.root },
        { active: this.feaLayer.isActive, root: this.feaLayer.root },
      ]);
      this.callbacks.onStats({
        backend: this.backendKind, fps: Math.round(this.smoothedFps), frameTimeMs: Number(this.lastFrameMs.toFixed(2)),
        triangleCount: stats.triangleCount, meshCount: stats.meshCount,
        lastPickMs: Number(this.lastPickMs.toFixed(2)), projection: this.cameraRig.currentProjection,
      });
    }

    if (camMoving || feaAnimating) this.requestRender();
  };

  private syncCanvasSize(): void {
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    this.renderer.setSize(w, h, false); this.cameraRig.resize(w, h); this.requestRender();
  }

  dispose(): void {
    this.arrow?.dispose();this.disposed = true; this.contextGuard?.dispose(); this.startOrbitBenchmark(false);
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.pointer.dispose(); this.resizeObserver.disconnect(); this.gizmo.dispose(); this.cameraRig.dispose();
    for (const d of [this.cadLayer, this.feaLayer, this.bcLayer, this.pipingLayer, this.pipingDraw, this.shellSubLayer, this.multiPhysLayer, this.env, this.renderer]) d.dispose();
  }
}
