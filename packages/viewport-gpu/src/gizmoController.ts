import type { Transform3D } from "@g3d/core-contracts";
import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { extractTransformFromObject } from "./cadMeshLayer";
import type { GizmoMode, GizmoSpace } from "./types";

export interface GizmoCallbacks {
  onRenderNeeded: () => void;
  onTransient?: (nodeId: string, transform: Transform3D) => void;
  onCommit?: (nodeId: string, transform: Transform3D) => void;
}

export class CadGizmoController {
  private readonly controls: TransformControls;
  private readonly helperObj: THREE.Object3D;
  private mode: GizmoMode = "off";
  private attachedNodeId: string | null = null;
  private dragging = false;

  constructor(
    camera: THREE.Camera,
    canvas: HTMLCanvasElement,
    private readonly orbitControls: OrbitControls,
    scene: THREE.Scene,
    private readonly callbacks: GizmoCallbacks
  ) {
    this.controls = new TransformControls(camera, canvas);
    this.controls.setSize(0.85);
    this.controls.enabled = false;
    this.helperObj = this.controls.getHelper();
    this.helperObj.visible = false;
    scene.add(this.helperObj);

    this.controls.addEventListener("dragging-changed", (ev) => {
      const isDragging = Boolean((ev as { value?: unknown }).value);
      this.dragging = isDragging;
      this.orbitControls.enabled = !isDragging;
      if (!isDragging && this.attachedNodeId && this.controls.object) {
        this.callbacks.onCommit?.(
          this.attachedNodeId,
          extractTransformFromObject(this.controls.object)
        );
      }
      this.callbacks.onRenderNeeded();
    });

    this.controls.addEventListener("objectChange", () => {
      if (this.dragging && this.attachedNodeId && this.controls.object) {
        this.callbacks.onTransient?.(
          this.attachedNodeId,
          extractTransformFromObject(this.controls.object)
        );
      }
      this.callbacks.onRenderNeeded();
    });
  }

  get isDragging(): boolean {
    return this.dragging;
  }

  get currentMode(): GizmoMode {
    return this.mode;
  }

  setCamera(camera: THREE.Camera): void {
    this.controls.camera = camera;
  }

  setMode(mode: GizmoMode): void {
    this.mode = mode;
    if (mode === "off") {
      this.controls.enabled = false;
      this.helperObj.visible = false;
      this.controls.detach();
    } else {
      this.controls.setMode(mode);
      this.controls.enabled = Boolean(this.controls.object);
      this.helperObj.visible = Boolean(this.controls.object);
    }
    this.callbacks.onRenderNeeded();
  }

  setSpace(space: GizmoSpace): void {
    this.controls.setSpace(space);
    this.callbacks.onRenderNeeded();
  }

  setSnap(translationStepM: number | null, rotationDeg: number | null): void {
    this.controls.setTranslationSnap(translationStepM);
    this.controls.setRotationSnap(
      rotationDeg !== null ? THREE.MathUtils.degToRad(rotationDeg) : null
    );
  }

  attach(nodeId: string | null, targetObject: THREE.Object3D | null): void {
    this.attachedNodeId = nodeId;
    if (!nodeId || !targetObject || this.mode === "off") {
      this.controls.detach();
      this.controls.enabled = false;
      this.helperObj.visible = false;
    } else {
      this.controls.attach(targetObject);
      this.controls.setMode(this.mode);
      this.controls.enabled = true;
      this.helperObj.visible = true;
    }
    this.callbacks.onRenderNeeded();
  }

  dispose(): void {
    this.controls.detach();
    this.helperObj.removeFromParent();
    this.controls.dispose();
  }
}
