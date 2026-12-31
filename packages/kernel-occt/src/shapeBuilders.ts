import type {
  BooleanNode,
  Generic3dDocument,
  ModifierOp,
  PrimitiveNode,
  PrimitiveOp,
  Transform3D,
  Vec2,
  Vec3,
  Workplane3D,
} from "@g3d/core-contracts";
import { draw, drawCircle, makeBox, makeCylinder, makeSphere, Plane, type AnyShape, type Shape3D } from "replicad";

function asShape3D(shape: AnyShape): Shape3D {
  if ("fuse" in shape) return shape;
  throw new Error("Expected a 3D solid/shell shape from OCCT operation.");
}

function safeDeleteSketch(sketch: { delete?: () => void }): void {
  try {
    sketch.delete?.();
  } catch {
    // replicad Sketch.extrude/revolve already disposes the sketch upon success
  }
}

function makeWorkplane(wp?: Workplane3D): Plane {
  if (!wp) return new Plane([0, 0, 0], [1, 0, 0], [0, 1, 0]);
  return new Plane(wp.origin, wp.xAxis, wp.normal);
}

function drawClosedPolygon2d(points: readonly Vec2[]) {
  if (points.length < 3) throw new Error("Extrude/revolve loop requires at least 3 2D points.");
  let pen = draw([points[0][0], points[0][1]]);
  for (let i = 1; i < points.length; i += 1) pen = pen.lineTo([points[i][0], points[i][1]]);
  return pen.close();
}

function buildPrimitiveRaw(doc: Generic3dDocument, op: PrimitiveOp): Shape3D {
  switch (op.kind) {
    case "box": {
      const [sx, sy, sz] = op.size;
      if (sx <= 0 || sy <= 0 || sz <= 0) throw new Error("Box dimensions must be positive.");
      const centered = op.centered ?? true;
      const x0 = centered ? -sx * 0.5 : 0;
      const y0 = centered ? -sy * 0.5 : 0;
      const z0 = centered ? -sz * 0.5 : 0;
      return makeBox([x0, y0, z0], [x0 + sx, y0 + sy, z0 + sz]);
    }
    case "cylinder": {
      const { radiusTop, radiusBottom, height } = op;
      if (height <= 0 || Math.max(radiusTop, radiusBottom) <= 0) {
        throw new Error("Cylinder height and radius must be positive.");
      }
      if (Math.abs(radiusTop - radiusBottom) < 1e-9) {
        return makeCylinder(radiusBottom, height, [0, -height * 0.5, 0], [0, 1, 0]);
      }
      const xy = new Plane([0, 0, 0], [1, 0, 0], [0, 0, 1]);
      const h2 = height * 0.5;
      let pen = draw([0, -h2]);
      if (radiusBottom > 1e-9) pen = pen.lineTo([radiusBottom, -h2]);
      if (radiusTop > 1e-9) pen = pen.lineTo([radiusTop, h2]);
      const sketch = pen.lineTo([0, h2]).close().sketchOnPlane(xy);
      try { return asShape3D(sketch.revolve([0, 1, 0])); } catch (err) { safeDeleteSketch(sketch as { delete?: () => void }); throw err; } finally { xy.delete(); }
    }
    case "sphere": {
      if (op.radius <= 0) throw new Error("Sphere radius must be positive.");
      return makeSphere(op.radius);
    }
    case "cone": {
      if (op.radius <= 0 || op.height <= 0) throw new Error("Cone radius and height must be positive.");
      const xy = new Plane([0, 0, 0], [1, 0, 0], [0, 0, 1]);
      const h2 = op.height * 0.5;
      const sketch = draw([0, -h2]).lineTo([op.radius, -h2]).lineTo([0, h2]).close().sketchOnPlane(xy);
      try { return asShape3D(sketch.revolve([0, 1, 0])); } catch (err) { safeDeleteSketch(sketch as { delete?: () => void }); throw err; } finally { xy.delete(); }
    }
    case "torus": {
      if (op.majorRadius <= op.minorRadius || op.minorRadius <= 0) {
        throw new Error("Torus requires majorRadius > minorRadius > 0.");
      }
      const xy = new Plane([0, 0, 0], [1, 0, 0], [0, 0, 1]);
      const sketch = drawCircle(op.minorRadius).translate(op.majorRadius, 0).sketchOnPlane(xy);
      try { return asShape3D(sketch.revolve([0, 1, 0])); } catch (err) { safeDeleteSketch(sketch as { delete?: () => void }); throw err; } finally { xy.delete(); }
    }
    case "extrude": {
      if (Math.abs(op.depth) < 1e-9) throw new Error("Extrude depth must be non-zero.");
      const plane = makeWorkplane(doc.workplanes[op.workplaneId]);
      const outerSketch = drawClosedPolygon2d(op.outerLoop2d).sketchOnPlane(plane);
      let solid: Shape3D;
      try { solid = asShape3D(outerSketch.extrude(op.depth)); } catch (err) { safeDeleteSketch(outerSketch as { delete?: () => void }); plane.delete(); throw err; }
      if (op.holes2d && op.holes2d.length > 0) {
        for (const hole of op.holes2d) {
          const holeSketch = drawClosedPolygon2d(hole).sketchOnPlane(plane);
          let cutter: Shape3D | null = null;
          try {
            cutter = asShape3D(holeSketch.extrude(op.depth * 1.02));
            const next = asShape3D(solid.cut(cutter));
            solid.delete();
            solid = next;
          } catch (err) {
            safeDeleteSketch(holeSketch as { delete?: () => void });
            throw err;
          } finally {
            cutter?.delete();
          }
        }
      }
      plane.delete();
      return solid;
    }
    case "revolve": {
      const plane = makeWorkplane(doc.workplanes[op.workplaneId]);
      const sketch = drawClosedPolygon2d(op.profile2d).sketchOnPlane(plane);
      try {
        const wp = doc.workplanes[op.workplaneId];
        const axis: Vec3 = wp
          ? [
              wp.normal[1] * wp.xAxis[2] - wp.normal[2] * wp.xAxis[1],
              wp.normal[2] * wp.xAxis[0] - wp.normal[0] * wp.xAxis[2],
              wp.normal[0] * wp.xAxis[1] - wp.normal[1] * wp.xAxis[0],
            ]
          : [0, 1, 0];
        return asShape3D(sketch.revolve(axis, { origin: wp?.origin ?? [0, 0, 0] }));
      } catch (err) {
        safeDeleteSketch(sketch as { delete?: () => void });
        throw err;
      } finally {
        plane.delete();
      }
    }
  }
}

function applyTransform(shape: Shape3D, transform: Transform3D): Shape3D {
  let current = shape;
  const [sx, sy, sz] = transform.scale;
  if (Math.abs(sx - 1) > 1e-9 || Math.abs(sy - 1) > 1e-9 || Math.abs(sz - 1) > 1e-9) {
    // replicad's scale/rotate/translate already delete the receiver shape internally
    current = current.scale((sx + sy + sz) / 3);
  }
  const [qx, qy, qz, qw] = transform.rotation;
  const qNorm = Math.hypot(qx, qy, qz, qw) || 1;
  const wClamped = Math.min(1, Math.max(-1, qw / qNorm));
  const angleRad = 2 * Math.acos(wClamped);
  const sinHalf = Math.sqrt(Math.max(0, 1 - wClamped * wClamped));
  if (angleRad > 1e-7 && sinHalf > 1e-7) {
    const axis: Vec3 = [qx / qNorm / sinHalf, qy / qNorm / sinHalf, qz / qNorm / sinHalf];
    current = current.rotate((angleRad * 180) / Math.PI, [0, 0, 0], axis);
  }
  const [px, py, pz] = transform.position;
  if (Math.abs(px) > 1e-9 || Math.abs(py) > 1e-9 || Math.abs(pz) > 1e-9) {
    current = current.translate(px, py, pz);
  }
  return current;
}

function applyModifiers(shape: Shape3D, modifiers: readonly ModifierOp[]): Shape3D {
  let current = shape;
  for (const mod of modifiers) {
    let next: Shape3D;
    if (mod.kind === "fillet") {
      if (mod.radius <= 0) continue;
      next = current.fillet(mod.radius);
    } else if (mod.kind === "chamfer") {
      if (mod.distance <= 0) continue;
      next = current.chamfer(mod.distance);
    } else if (mod.kind === "shell") {
      if (mod.thickness === 0) continue;
      const openFaceSet = new Set(mod.openTopoFaces?.map((r) => r.entityId) ?? []);
      next = current.shell(-Math.abs(mod.thickness), (f) => (openFaceSet.size === 0 ? f.inPlane("XY") : f));
    } else if (mod.kind === "mirror") {
      const origin: Vec3 = [
        mod.planeNormal[0] * mod.planeOffset,
        mod.planeNormal[1] * mod.planeOffset,
        mod.planeNormal[2] * mod.planeOffset,
      ];
      const mirrorPlane = new Plane(origin, undefined, mod.planeNormal);
      const mirrored = current.clone().mirror(mirrorPlane, origin);
      mirrorPlane.delete();
      try { next = asShape3D(current.fuse(mirrored)); } finally { mirrored.delete(); }
    } else if (mod.kind === "linearPattern") {
      const count = Math.max(1, Math.floor(mod.count));
      let acc = current.clone();
      for (let i = 1; i < count; i += 1) {
        const copy = current.clone().translate(mod.step[0] * i, mod.step[1] * i, mod.step[2] * i);
        try {
          const fused = acc.fuse(copy);
          acc.delete();
          acc = fused;
        } finally {
          copy.delete();
        }
      }
      next = acc;
    } else {
      continue;
    }
    current.delete();
    current = next;
  }
  return current;
}

export function buildPrimitiveShape(doc: Generic3dDocument, node: PrimitiveNode): Shape3D {
  const raw = buildPrimitiveRaw(doc, node.op);
  const modified = applyModifiers(raw, node.modifiers);
  return applyTransform(modified, node.transform);
}

export function buildBooleanShape(node: BooleanNode, operandShapes: readonly Shape3D[]): Shape3D {
  if (operandShapes.length < 2) throw new Error(`Boolean node "${node.id}" requires at least 2 operands.`);
  let current = operandShapes[0].clone();
  try {
    for (let i = 1; i < operandShapes.length; i += 1) {
      const rhs = operandShapes[i];
      const next = asShape3D(
        node.booleanOp === "union" ? current.fuse(rhs)
        : node.booleanOp === "subtract" ? current.cut(rhs)
        : current.intersect(rhs)
      );
      current.delete();
      current = next;
    }
    current = applyModifiers(current, node.modifiers);
    return applyTransform(current, node.transform);
  } catch (err) {
    current.delete();
    throw err;
  }
}
