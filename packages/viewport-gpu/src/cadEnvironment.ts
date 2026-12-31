import * as THREE from "three";

const GRID_VS = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const GRID_FS = /* glsl */ `
precision highp float;
varying vec3 vWorldPos;

uniform float uMinorStep;
uniform float uMajorStep;
uniform float uFadeDist;
uniform vec3 uCameraPos;

float gridFactor(vec2 coord, float stepSize) {
  vec2 p = coord / stepSize;
  vec2 g = abs(fract(p - 0.5) - 0.5) / max(fwidth(p), vec2(1e-5));
  float line = min(g.x, g.y);
  return 1.0 - min(line, 1.0);
}

void main() {
  vec2 xz = vWorldPos.xz;
  float dist = length(vWorldPos.xz - uCameraPos.xz);
  float fade = 1.0 - smoothstep(uFadeDist * 0.25, uFadeDist, dist);
  if (fade <= 0.002) discard;

  float minor = gridFactor(xz, uMinorStep);
  float major = gridFactor(xz, uMajorStep);

  vec2 fw = max(fwidth(xz), vec2(1e-5));
  float xAxis = 1.0 - min(abs(xz.y) / (fw.y * 1.6), 1.0);
  float zAxis = 1.0 - min(abs(xz.x) / (fw.x * 1.6), 1.0);

  vec3 col = vec3(0.24, 0.29, 0.36);
  float alpha = minor * 0.22;

  if (major > 0.01) {
    col = mix(col, vec3(0.36, 0.43, 0.53), major);
    alpha = max(alpha, major * 0.42);
  }
  if (xAxis > 0.01) {
    col = mix(col, vec3(0.92, 0.30, 0.32), xAxis);
    alpha = max(alpha, xAxis * 0.85);
  }
  if (zAxis > 0.01) {
    col = mix(col, vec3(0.24, 0.56, 0.96), zAxis);
    alpha = max(alpha, zAxis * 0.85);
  }

  alpha *= fade;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export class CadStudioEnvironment {
  readonly group = new THREE.Group();
  private readonly gridMesh: THREE.Mesh;
  private readonly gridMat: THREE.ShaderMaterial;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly triadGroup: THREE.Group;
  private readonly shadowPlane: THREE.Mesh;

  constructor() {
    this.group.name = "__cad_studio_env__";

    // 3-point neutral engineering studio lighting (zero network HDR dependencies)
    const hemi = new THREE.HemisphereLight(0xeef4ff, 0x1e293b, 0.95);
    hemi.position.set(0, 20, 0);
    this.group.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.35);
    key.position.set(8, 14, 10);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 60;
    key.shadow.camera.left = -10;
    key.shadow.camera.right = 10;
    key.shadow.camera.top = 10;
    key.shadow.camera.bottom = -10;
    key.shadow.bias = -0.0004;
    this.keyLight = key;
    this.group.add(key, key.target);

    const fill = new THREE.DirectionalLight(0xbad6ff, 0.55);
    fill.position.set(-10, 6, -8);
    this.group.add(fill);

    const rim = new THREE.DirectionalLight(0xffe7c2, 0.35);
    rim.position.set(0, -8, -10);
    this.group.add(rim);

    // Subtle ground shadow receiver
    const shadowGeo = new THREE.PlaneGeometry(80, 80);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.ShadowMaterial({ opacity: 0.22 });
    this.shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowPlane.position.y = -0.0005;
    this.shadowPlane.receiveShadow = true;
    this.group.add(this.shadowPlane);

    // Adaptive infinite CAD ground grid
    const gridGeo = new THREE.PlaneGeometry(400, 400);
    gridGeo.rotateX(-Math.PI / 2);
    this.gridMat = new THREE.ShaderMaterial({
      vertexShader: GRID_VS,
      fragmentShader: GRID_FS,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uMinorStep: { value: 0.1 },
        uMajorStep: { value: 1.0 },
        uFadeDist: { value: 28.0 },
        uCameraPos: { value: new THREE.Vector3(4, 3, 4) },
      },
    });
    this.gridMesh = new THREE.Mesh(gridGeo, this.gridMat);
    this.gridMesh.renderOrder = -1;
    this.gridMesh.frustumCulled = false;
    this.group.add(this.gridMesh);

    // Crisp origin axis triad (X=red, Y=green, Z=blue)
    this.triadGroup = new THREE.Group();
    const len = 0.65;
    const makeAxis = (dir: THREE.Vector3, color: number) =>
      new THREE.ArrowHelper(dir, new THREE.Vector3(0, 0, 0), len, color, 0.12, 0.055);
    this.triadGroup.add(makeAxis(new THREE.Vector3(1, 0, 0), 0xef4444));
    this.triadGroup.add(makeAxis(new THREE.Vector3(0, 1, 0), 0x22c55e));
    this.triadGroup.add(makeAxis(new THREE.Vector3(0, 0, 1), 0x3b82f6));
    this.group.add(this.triadGroup);
  }

  private showGrid=true;
  private reduced=false;
  setMotionPreview(enabled:boolean){
    if(this.reduced===enabled)return false;
    this.reduced=enabled;
    this.setGridVisible(this.showGrid);
    return true;
  }

  setGridVisible(visible: boolean): void {
    this.showGrid=visible;
    visible=visible&&!this.reduced;
    this.gridMesh.visible = visible;
    this.shadowPlane.visible = visible;
  }

  setTriadVisible(visible: boolean): void {
    this.triadGroup.visible = visible;
  }

  /** Adapts grid density smoothly to camera distance so lines never alias or disappear */
  updateForCamera(cameraPos: THREE.Vector3, target: THREE.Vector3): void {
    const dist = Math.max(0.05, cameraPos.distanceTo(target));
    const power = Math.floor(Math.log10(dist));
    const major = Math.pow(10, power);
    const minor = major * 0.1;

    this.gridMat.uniforms.uMinorStep.value = minor;
    this.gridMat.uniforms.uMajorStep.value = major;
    this.gridMat.uniforms.uFadeDist.value = Math.max(12, dist * 7.5);
    this.gridMat.uniforms.uCameraPos.value.copy(cameraPos);

    this.gridMesh.position.set(
      Math.round(target.x / major) * major,
      0,
      Math.round(target.z / major) * major
    );
    this.shadowPlane.position.set(target.x, -0.0005, target.z);
    const shadowHalf = Math.max(8, dist * 1.15);
    this.keyLight.position.set(target.x + dist * 0.9, target.y + dist * 1.6, target.z + dist * 1.1);
    this.keyLight.target.position.copy(target);
    this.keyLight.target.updateMatrixWorld();
    this.keyLight.shadow.camera.left = -shadowHalf;
    this.keyLight.shadow.camera.right = shadowHalf;
    this.keyLight.shadow.camera.top = shadowHalf;
    this.keyLight.shadow.camera.bottom = -shadowHalf;
    this.keyLight.shadow.camera.far = Math.max(60, dist * 6);
    this.keyLight.shadow.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.gridMesh.geometry.dispose();
    this.gridMat.dispose();
    this.shadowPlane.geometry.dispose();
    (this.shadowPlane.material as THREE.Material).dispose();
    this.triadGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  }
}
