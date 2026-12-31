import * as THREE from "three";
import { midpoint, normalize, orthogonal, scale, sub, vecLength, type Vec3Tuple } from "./pipingGraphicMath";
import type { GraphicColorRole, GraphicPrimitive, SupportGraphicIR } from "./pipingSupportProtocol";
import type { ComponentGraphicIR } from "./pipingComponentProtocol";

export const THREE_COLOR_PALETTE: Readonly<Record<GraphicColorRole, number>> = Object.freeze({
  pipe: 0xf0f4f8,
  bend: 0x67d4ef,
  fitting: 0x94a3b8,
  flange: 0xcbd5e1,
  flange_face: 0xf1f5f9,
  gasket: 0x334155,
  valve: 0x21d4c4,
  bolt: 0xf8fafc,
  rigid: 0x8fb2d8,
  rest: 0xf8c34a,
  holddown: 0xf05ab9,
  guide: 0x18d5c0,
  axial: 0xf2a93b,
  spring: 0xd273ff,
  warning: 0xff8c73,
});

export interface ThreeGraphicBuildOptions {
  sceneScale?: number;
  pickTag?: unknown;
  paletteOverride?: Partial<Record<GraphicColorRole, number>>;
}

function createMaterialForRole(role: GraphicColorRole, palette: Readonly<Record<GraphicColorRole, number>>): THREE.MeshStandardMaterial {
  const color = palette[role] ?? palette.pipe;
  const metallic = role === "flange" || role === "flange_face" || role === "bolt" || role === "fitting";
  return new THREE.MeshStandardMaterial({
    color,
    roughness: metallic ? 0.34 : 0.45,
    metalness: metallic ? 0.58 : 0.22,
    side: THREE.DoubleSide,
  });
}

function cylinderBetween(start: Vec3Tuple, end: Vec3Tuple, radius: number, mat: THREE.Material, radialSegs: number): THREE.Mesh {
  const delta = sub(end, start);
  const len = Math.max(vecLength(delta), 0.001);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, radialSegs, 1, false), mat);
  mesh.position.set(...midpoint(start, end));
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...normalize(delta)));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function applyTopEndShear(posAttr: THREE.BufferAttribute, topHalf: number, offX: number, offY: number): void {
  for (let i = 0; i < posAttr.count; i += 1) {
    if (posAttr.getY(i) > topHalf - 1e-5) {
      posAttr.setX(i, posAttr.getX(i) + offX);
      posAttr.setZ(i, posAttr.getZ(i) + offY);
    }
  }
  posAttr.needsUpdate = true;
}

function buildPrimitiveObject(
  p: GraphicPrimitive,
  s: number,
  getMat: (role: GraphicColorRole) => THREE.MeshStandardMaterial,
  pickTag: unknown,
  pickTargets: THREE.Object3D[]
): THREE.Object3D | null {
  const mat = getMat(p.colorRole);
  const register = (obj: THREE.Object3D): THREE.Object3D => {
    obj.name = p.role || p.kind;
    if (pickTag !== undefined) {
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.userData.pipingPick = pickTag;
          pickTargets.push(child);
        }
      });
    }
    return obj;
  };

  if (p.kind === "cylinder") {
    return register(cylinderBetween(scale(p.startMm, s), scale(p.endMm, s), Math.max(p.radiusMm * s, 0.002), mat, 20));
  }

  if (p.kind === "frustum") {
    const start = scale(p.startMm, s);
    const end = scale(p.endMm, s);
    const delta = sub(end, start);
    const len = Math.max(vecLength(delta), 0.001);
    const geom = new THREE.CylinderGeometry(Math.max(p.radiusEndMm * s, 0.001), Math.max(p.radiusStartMm * s, 0.001), len, 20, 1, false);
    if ((p.offsetXMm || p.offsetYMm) && geom.attributes.position) {
      applyTopEndShear(geom.attributes.position as THREE.BufferAttribute, len * 0.5, (p.offsetXMm || 0) * s, (p.offsetYMm || 0) * s);
      geom.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(...midpoint(start, end));
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...normalize(delta)));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return register(mesh);
  }

  if (p.kind === "sphere") {
    const c = scale(p.centerMm, s);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(Math.max(p.radiusMm * s, 0.002), 18, 12), mat);
    mesh.position.set(c[0], c[1], c[2]);
    mesh.castShadow = true;
    return register(mesh);
  }

  if (p.kind === "torus_ring") {
    const c = scale(p.centerMm, s);
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(Math.max(p.majorRadiusMm * s, 0.01), Math.max(p.tubeRadiusMm * s, 0.003), 10, 24), mat);
    mesh.position.set(c[0], c[1], c[2]);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...normalize(p.normalDir)));
    mesh.castShadow = true;
    return register(mesh);
  }

  if (p.kind === "arc_elbow") {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(...scale(p.ep1Mm, s)),
      new THREE.Vector3(...scale(p.cpMm, s)),
      new THREE.Vector3(...scale(p.ep2Mm, s))
    );
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(10, p.segments || 16), Math.max(p.radiusMm * s, 0.003), 14, false), mat);
    mesh.castShadow = true;
    return register(mesh);
  }

  if (p.kind === "arrow") {
    const g = new THREE.Group();
    const base = scale(p.baseMm, s);
    const tip = scale(p.tipMm, s);
    const dir = normalize(p.dir);
    const headLen = (p.headLengthMm || p.lengthMm * 0.34) * s;
    const shaftEnd = sub(tip, scale(dir, headLen));
    g.add(cylinderBetween(base, shaftEnd, Math.max((p.stemRadiusMm || 4) * s, 0.003), mat, 12));
    const head = new THREE.Mesh(new THREE.ConeGeometry(Math.max((p.headRadiusMm || 12) * s, 0.008), Math.max(headLen, 0.012), 14), mat);
    const headCenter = sub(tip, scale(dir, headLen * 0.5));
    head.position.set(headCenter[0], headCenter[1], headCenter[2]);
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir));
    head.castShadow = true;
    g.add(head);
    return register(g);
  }

  if (p.kind === "coil") {
    const g = new THREE.Group();
    const center = new THREE.Vector3(...scale(p.centerMm, s));
    const axis = new THREE.Vector3(...normalize(p.axisDir));
    const ref = new THREE.Vector3(...normalize(orthogonal(p.axisDir)));
    const bi = new THREE.Vector3().crossVectors(axis, ref).normalize();
    const len = p.lengthMm * s;
    const rad = p.coilRadiusMm * s;
    const steps = p.coilCount * 12;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const theta = t * p.coilCount * Math.PI * 2;
      pts.push(center.clone().addScaledVector(axis, (t - 0.5) * len).addScaledVector(ref, Math.cos(theta) * rad).addScaledVector(bi, Math.sin(theta) * rad));
    }
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), steps, Math.max(p.wireRadiusMm * s, 0.004), 8, false), mat));
    if (p.bracketStartMm && p.bracketEndMm) {
      g.add(cylinderBetween(scale(p.bracketStartMm, s), scale(p.bracketEndMm, s), Math.max(p.wireRadiusMm * s * 0.7, 0.003), mat, 10));
    }
    return register(g);
  }

  if (p.kind === "warning_badge") {
    const sz = Math.max(p.sizeMm * s, 0.04);
    const shape = new THREE.Shape();
    shape.moveTo(0, sz * 0.65);
    shape.lineTo(-sz * 0.55, -sz * 0.45);
    shape.lineTo(sz * 0.55, -sz * 0.45);
    shape.closePath();
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
    mesh.position.set(...scale(p.centerMm, s));
    return register(mesh);
  }

  if (p.kind === "axis_cue") {
    const geom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(...scale(p.startMm, s)),
      new THREE.Vector3(...scale(p.endMm, s)),
    ]);
    return new THREE.Line(geom, new THREE.LineBasicMaterial({ color: THREE_COLOR_PALETTE[p.colorRole] ?? THREE_COLOR_PALETTE.warning }));
  }

  return null;
}

export function buildThreeGroupFromGraphicIR(
  ir: SupportGraphicIR | ComponentGraphicIR,
  options: ThreeGraphicBuildOptions,
  pickTargets: THREE.Object3D[]
): THREE.Group {
  const s = options.sceneScale ?? 0.001;
  const palette = { ...THREE_COLOR_PALETTE, ...(options.paletteOverride || {}) };
  const matCache = new Map<GraphicColorRole, THREE.MeshStandardMaterial>();
  const getMat = (role: GraphicColorRole) => {
    let m = matCache.get(role);
    if (!m) {
      m = createMaterialForRole(role, palette);
      matCache.set(role, m);
    }
    return m;
  };
  const group = new THREE.Group();
  group.name = `${ir.kind}_${ir.id}`;
  for (const p of ir.primitives) {
    const obj = buildPrimitiveObject(p, s, getMat, options.pickTag, pickTargets);
    if (obj) group.add(obj);
  }
  return group;
}

export function disposeGroupTree(root: THREE.Object3D, preserveMaterials: Set<THREE.Material>): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && !preserveMaterials.has(m)) m.dispose();
      }
    }
  });
}
