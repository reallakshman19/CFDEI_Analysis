import type { CameraState, Vec3 } from "@g3d/core-contracts";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { StandardViewPreset } from "./types";

const VIEW_PRESET_DIRS: Record<StandardViewPreset, { dir: Vec3; up: Vec3 }> = {
  iso:    { dir: [1, 0.85, 1],  up: [0, 1, 0] },
  front:  { dir: [0, 0, 1],     up: [0, 1, 0] },
  back:   { dir: [0, 0, -1],    up: [0, 1, 0] },
  right:  { dir: [1, 0, 0],     up: [0, 1, 0] },
  left:   { dir: [-1, 0, 0],    up: [0, 1, 0] },
  top:    { dir: [0, 1, 0],     up: [0, 0, -1] },
  bottom: { dir: [0, -1, 0],    up: [0, 0, 1] },
};

export function getStandardViewVectors(preset: StandardViewPreset): { dir: Vec3; up: Vec3 } {
  const raw = VIEW_PRESET_DIRS[preset];
  const len = Math.hypot(raw.dir[0], raw.dir[1], raw.dir[2]) || 1;
  return {
    dir: [raw.dir[0] / len, raw.dir[1] / len, raw.dir[2] / len],
    up: [...raw.up] as Vec3,
  };
}

export class CadCameraRig {
  readonly perspCamera: THREE.PerspectiveCamera;
  readonly orthoCamera: THREE.OrthographicCamera;
  readonly controls: OrbitControls;

  private projection: "perspective" | "orthographic" = "perspective";
  private aspect = 1;
  private readonly fovDeg = 42;
  private orthoFrustumHeight = 4;

  // Smooth camera transition state
  private animActive = false;
  private animStartMs = 0;
  private readonly animDurationMs = 240;
  private readonly startPos = new THREE.Vector3();
  private readonly endPos = new THREE.Vector3();
  private readonly startTarget = new THREE.Vector3();
  private readonly endTarget = new THREE.Vector3();
  private readonly startUp = new THREE.Vector3(0, 1, 0);
  private readonly endUp = new THREE.Vector3(0, 1, 0);

  private readonly tmpInvQuat = new THREE.Quaternion();
  private readonly tmpViewProj = new THREE.Matrix4();

  constructor(
    canvas: HTMLCanvasElement,
    private readonly onMutate: () => void,
    private readonly onCommit?: (state: CameraState) => void
  ) {
    this.perspCamera = new THREE.PerspectiveCamera(this.fovDeg, 1, 0.005, 500);
    this.perspCamera.position.set(4, 3, 4);

    this.orthoCamera = new THREE.OrthographicCamera(-2, 2, 2, -2, -500, 500);
    this.orthoCamera.position.set(4, 3, 4);

    this.controls = new OrbitControls(this.perspCamera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.rotateSpeed = 0.85;
    this.controls.panSpeed = 0.85;
    this.controls.zoomSpeed = 1.1;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 0.02;
    this.controls.maxDistance = 400;

    this.controls.addEventListener("change", this.handleControlsChange);
    this.controls.addEventListener("end", this.handleControlsEnd);
  }

  get activeCamera(): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    return this.projection === "orthographic" ? this.orthoCamera : this.perspCamera;
  }

  get currentProjection(): "perspective" | "orthographic" {
    return this.projection;
  }

  private readonly handleControlsChange = (): void => {
    this.syncClipPlanes();
    this.onMutate();
  };

  private readonly handleControlsEnd = (): void => {
    this.onCommit?.(this.getState());
  };

  resize(widthPx: number, heightPx: number): void {
    this.aspect = Math.max(1e-4, widthPx / Math.max(1, heightPx));
    this.perspCamera.aspect = this.aspect;
    this.perspCamera.updateProjectionMatrix();
    this.updateOrthoFrustum();
  }

  private updateOrthoFrustum(): void {
    const halfH = this.orthoFrustumHeight * 0.5;
    const halfW = halfH * this.aspect;
    this.orthoCamera.left = -halfW;
    this.orthoCamera.right = halfW;
    this.orthoCamera.top = halfH;
    this.orthoCamera.bottom = -halfH;
    this.orthoCamera.updateProjectionMatrix();
  }

  private syncClipPlanes(): void {
    const cam = this.activeCamera;
    const dist = Math.max(0.05, cam.position.distanceTo(this.controls.target));
    if (this.projection === "perspective") {
      this.perspCamera.near = Math.max(0.002, dist * 0.002);
      this.perspCamera.far = Math.max(200, dist * 120);
      this.perspCamera.updateProjectionMatrix();
    } else {
      this.orthoCamera.near = -Math.max(100, dist * 40);
      this.orthoCamera.far = Math.max(200, dist * 80);
      this.orthoCamera.updateProjectionMatrix();
    }
  }

  setProjection(next: "perspective" | "orthographic"): void {
    if (next === this.projection) return;
    const prevCam = this.activeCamera;
    const target = this.controls.target.clone();
    const dist = Math.max(0.05, prevCam.position.distanceTo(target));

    if (next === "orthographic") {
      // Match apparent size at target plane seamlessly
      this.orthoFrustumHeight = 2 * dist * Math.tan(THREE.MathUtils.degToRad(this.fovDeg * 0.5));
      this.orthoCamera.position.copy(prevCam.position);
      this.orthoCamera.up.copy(prevCam.up);
      this.orthoCamera.zoom = 1;
      this.orthoCamera.lookAt(target);
      this.updateOrthoFrustum();
    } else {
      const effectiveHeight = this.orthoFrustumHeight / Math.max(0.01, this.orthoCamera.zoom);
      const newDist = effectiveHeight / (2 * Math.tan(THREE.MathUtils.degToRad(this.fovDeg * 0.5)));
      const dir = prevCam.position.clone().sub(target).normalize();
      this.perspCamera.position.copy(target).addScaledVector(dir, Math.max(0.05, newDist));
      this.perspCamera.up.copy(prevCam.up);
      this.perspCamera.lookAt(target);
    }

    this.projection = next;
    this.controls.object = this.activeCamera;
    this.syncClipPlanes();
    this.controls.update();
    this.onMutate();
    this.onCommit?.(this.getState());
  }

  setState(state: CameraState): void {
    this.animActive = false;
    if (state.projection !== this.projection) {
      this.setProjection(state.projection);
    }
    const cam = this.activeCamera;
    cam.position.set(state.position[0], state.position[1], state.position[2]);
    cam.up.set(0, 1, 0);
    this.controls.target.set(state.target[0], state.target[1], state.target[2]);
    this.syncClipPlanes();
    this.controls.update();
    this.onMutate();
  }

  getState(): CameraState {
    const cam = this.activeCamera;
    const t = this.controls.target;
    return {
      position: [cam.position.x, cam.position.y, cam.position.z],
      target: [t.x, t.y, t.z],
      projection: this.projection,
    };
  }

  snapToView(preset: StandardViewPreset, instant = false): void {
    const cam = this.activeCamera;
    const target = this.controls.target.clone();
    const dist = Math.max(0.2, cam.position.distanceTo(target));
    const { dir, up } = getStandardViewVectors(preset);
    const destPos = target.clone().addScaledVector(new THREE.Vector3(dir[0], dir[1], dir[2]), dist);
    const destUp = new THREE.Vector3(up[0], up[1], up[2]);

    if (instant) {
      cam.position.copy(destPos);
      cam.up.copy(destUp);
      cam.lookAt(target);
      this.controls.update();
      this.onMutate();
      this.onCommit?.(this.getState());
      return;
    }

    this.startPos.copy(cam.position);
    this.endPos.copy(destPos);
    this.startTarget.copy(target);
    this.endTarget.copy(target);
    this.startUp.copy(cam.up);
    this.endUp.copy(destUp);
    this.animStartMs = performance.now();
    this.animActive = true;
    this.onMutate();
  }

  fitToBox(box: THREE.Box3, paddingFactor = 1.45): void {
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const radius = Math.max(0.05, sphere.radius);
    const fovRad = THREE.MathUtils.degToRad(this.fovDeg);
    const fitDist = (radius * paddingFactor) / Math.sin(fovRad * 0.5);

    const cam = this.activeCamera;
    const dir = cam.position.clone().sub(this.controls.target);
    if (dir.lengthSq() < 1e-8) dir.set(1, 0.85, 1);
    dir.normalize();

    this.startPos.copy(cam.position);
    this.endPos.copy(center).addScaledVector(dir, fitDist);
    this.startTarget.copy(this.controls.target);
    this.endTarget.copy(center);
    this.startUp.copy(cam.up);
    this.endUp.set(0, 1, 0);

    if (this.projection === "orthographic") {
      this.orthoFrustumHeight = radius * 2 * paddingFactor;
      this.orthoCamera.zoom = 1;
      this.updateOrthoFrustum();
    }

    this.animStartMs = performance.now();
    this.animActive = true;
    this.onMutate();
  }

  /** Smoothly orbits/frames a selected 3D point without changing viewing direction. */
  focusPoint(point: Vec3, radiusM = 1.6): void {
    const cam = this.activeCamera;
    const center = new THREE.Vector3(point[0], point[1], point[2]);
    const dir = cam.position.clone().sub(this.controls.target);
    if (dir.lengthSq() < 1e-8) dir.set(1, 0.85, 1);
    const curDist = dir.length();
    dir.normalize();
    const nextDist = Math.max(0.6, Math.min(curDist, radiusM * 3.5));

    this.startPos.copy(cam.position);
    this.endPos.copy(center).addScaledVector(dir, nextDist);
    this.startTarget.copy(this.controls.target);
    this.endTarget.copy(center);
    this.startUp.copy(cam.up);
    this.endUp.copy(cam.up);
    this.animStartMs = performance.now();
    this.animActive = true;
    this.onMutate();
  }

  nudgeOrbit(deltaTheta: number): void {
    const cam = this.activeCamera;
    const offset = cam.position.clone().sub(this.controls.target);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), deltaTheta);
    cam.position.copy(this.controls.target).add(offset);
    cam.lookAt(this.controls.target);
    this.onMutate();
  }

  /** Advances smooth transitions & OrbitControls damping; returns true if another frame is needed */
  tick(nowMs: number): boolean {
    let keepAnimating = false;
    if (this.animActive) {
      const tRaw = Math.min(1, (nowMs - this.animStartMs) / this.animDurationMs);
      const t = 1 - Math.pow(1 - tRaw, 3); // Cubic ease-out
      const cam = this.activeCamera;
      cam.position.lerpVectors(this.startPos, this.endPos, t);
      this.controls.target.lerpVectors(this.startTarget, this.endTarget, t);
      cam.up.lerpVectors(this.startUp, this.endUp, t).normalize();
      cam.lookAt(this.controls.target);
      this.syncClipPlanes();

      if (tRaw >= 1) {
        this.animActive = false;
        this.onCommit?.(this.getState());
      } else {
        keepAnimating = true;
      }
    }
    if (this.controls.update()) {
      keepAnimating = true;
    }
    return keepAnimating;
  }

  getInverseQuaternion(): [number, number, number, number] {
    this.tmpInvQuat.copy(this.activeCamera.quaternion).invert();
    return [this.tmpInvQuat.x, this.tmpInvQuat.y, this.tmpInvQuat.z, this.tmpInvQuat.w];
  }

  getViewProjectionMatrix(out = new Float32Array(16)): Float32Array {
    const cam = this.activeCamera;
    cam.updateMatrixWorld();
    this.tmpViewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    out.set(this.tmpViewProj.elements);
    return out;
  }

  dispose(): void {
    this.controls.removeEventListener("change", this.handleControlsChange);
    this.controls.removeEventListener("end", this.handleControlsEnd);
    this.controls.dispose();
  }
}
