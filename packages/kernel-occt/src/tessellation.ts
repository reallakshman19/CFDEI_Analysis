import type {
  AnalyticSurfaceKind,
  EdgeTopologyRecord,
  FaceTopologyRecord,
  MeshBufferPayload,
  SolidInvariants,
  TopologyMapPayload,
  Vec3,
} from "@g3d/core-contracts";
import { measureArea, measureShapeVolumeProperties, type Shape3D } from "replicad";
import { validateAndExpandFaceGroups, type RawFaceGroup } from "./invariants";

export interface TessellationSettings {
  tolerance: number;
  angularTolerance: number;
}

export interface MeasuredMassProperties {
  volumeM3: number;
  centroid: Vec3;
  surfaceAreaM2: number;
  boundsMin: Vec3;
  boundsMax: Vec3;
}

function normalizeSurfaceKind(rawType: string | undefined): AnalyticSurfaceKind {
  const t = (rawType ?? "").toLowerCase();
  if (t.includes("plane")) return "plane";
  if (t.includes("cyl")) return "cylinder";
  if (t.includes("cone")) return "cone";
  if (t.includes("sphere")) return "sphere";
  if (t.includes("torus")) return "torus";
  if (t.includes("bspline") || t.includes("bezier")) return "bspline";
  return "other";
}

export function measureSolidProperties(shape: Shape3D): MeasuredMassProperties {
  const props = measureShapeVolumeProperties(shape);
  let volumeM3 = 0;
  let centroid: Vec3 = [0, 0, 0];
  try {
    volumeM3 = props.volume;
    centroid = [props.centerOfMass[0], props.centerOfMass[1], props.centerOfMass[2]];
  } finally {
    props.delete();
  }
  if (!Number.isFinite(volumeM3) || volumeM3 <= 0 || !centroid.every(Number.isFinite)) {
    throw new Error("Kernel returned non-positive volume or invalid mass properties.");
  }
  let surfaceAreaM2 = 0;
  for (const face of shape.faces) surfaceAreaM2 += measureArea(face);
  const [[x0, y0, z0], [x1, y1, z1]] = shape.boundingBox.bounds;
  return { volumeM3, centroid, surfaceAreaM2, boundsMin: [x0, y0, z0], boundsMax: [x1, y1, z1] };
}

export function extractTopologyMap(shape: Shape3D): TopologyMapPayload {
  const faces: FaceTopologyRecord[] = shape.faces.map((face, idx) => {
    const c = face.center;
    const n = face.normalAt();
    const areaM2 = measureArea(face);
    return {
      faceId: idx + 1,
      surfaceKind: normalizeSurfaceKind(face.geomType),
      areaM2,
      centroid: [c.x, c.y, c.z],
      normalHint: [n.x, n.y, n.z],
      signature: `${normalizeSurfaceKind(face.geomType)}:${areaM2.toFixed(6)}`,
    };
  });

  const edges: EdgeTopologyRecord[] = shape.edges.map((edge, idx) => ({
    edgeId: idx + 1,
    lengthM: edge.length,
    isClosed: edge.isClosed,
    adjacentFaceIds: [],
    signature: `edge:${edge.length.toFixed(6)}`,
  }));
  return { faces, edges };
}

export function tessellateSolidForDisplay(
  shape: Shape3D,
  mass: MeasuredMassProperties,
  settings: TessellationSettings
): { mesh: MeshBufferPayload; invariants: SolidInvariants; topology: TopologyMapPayload; warnings: string[] } {
  const warnings: string[] = [];
  const rawMesh = shape.mesh({ tolerance: settings.tolerance, angularTolerance: settings.angularTolerance });
  if (!rawMesh.vertices.length || !rawMesh.triangles.length) {
    throw new Error("Kernel returned empty display tessellation.");
  }
  const positions = Float32Array.from(rawMesh.vertices);
  const normals = Float32Array.from(rawMesh.normals);
  const indices = Uint32Array.from(rawMesh.triangles);

  const rawGroups: RawFaceGroup[] = (rawMesh.faceGroups ?? []).map((g) => ({
    start: g.start, count: g.count, faceId: g.faceId,
  }));
  const faceCheck = validateAndExpandFaceGroups(rawGroups, indices.length);
  if (!faceCheck.ok && faceCheck.reason) warnings.push(`Face-group validation fallback: ${faceCheck.reason}`);

  let edgePositions: Float32Array | undefined;
  let edgeGroupIds: Uint32Array | undefined;
  try {
    const rawEdges = shape.meshEdges({ tolerance: settings.tolerance, angularTolerance: settings.angularTolerance });
    if (rawEdges.lines.length > 0) {
      edgePositions = Float32Array.from(rawEdges.lines);
      const segCount = Math.floor(rawEdges.lines.length / 6);
      edgeGroupIds = new Uint32Array(segCount);
      for (const eg of rawEdges.edgeGroups ?? []) {
        const segStart = Math.floor(eg.start / 2);
        const segEnd = Math.min(segCount, Math.floor((eg.start + eg.count) / 2));
        for (let s = segStart; s < segEnd; s += 1) edgeGroupIds[s] = eg.edgeId + 1;
      }
    }
  } catch (err) {
    warnings.push(`Edge tessellation unavailable: ${err instanceof Error ? err.message : String(err)}`);
  }

  return {
    mesh: { positions, normals, indices, faceGroupIds: faceCheck.ok ? faceCheck.triFaceIds : undefined, edgePositions, edgeGroupIds },
    invariants: {
      watertight: true, manifold: true, triangleCount: Math.floor(indices.length / 3),
      volumeM3: mass.volumeM3, surfaceAreaM2: mass.surfaceAreaM2, boundsMin: mass.boundsMin, boundsMax: mass.boundsMax,
    },
    topology: extractTopologyMap(shape),
    warnings,
  };
}
