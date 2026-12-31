import type {
  OpenFoamCheckMeshAudit,
  OpenFoamForcePoint,
  OpenFoamProbePoint,
  OpenFoamResidualPoint,
  OpenFoamVtkSlicePayload,
} from "@g3d/core-contracts";

/**
 * Parses a full or partial OpenFOAM solver stdout log (simpleFoam, pimpleFoam, buoyantBoussinesqSimpleFoam)
 * into per-iteration residual convergence points.
 */
export function parseOpenFoamResidualsLog(logText: string): OpenFoamResidualPoint[] {
  const lines = logText.split(/\r?\n/);
  const points: OpenFoamResidualPoint[] = [];
  let current: OpenFoamResidualPoint | null = null;

  const timeRe = /^Time\s*=\s*([0-9eE.+\-]+)/;
  const solveRe = /Solving for\s+([A-Za-z0-9_.]+),\s*Initial residual\s*=\s*([0-9eE.+\-]+)/;

  const flush = () => {
    if (!current) return;
    if (
      current.ux !== undefined ||
      current.uy !== undefined ||
      current.p !== undefined ||
      current.k !== undefined ||
      current.t !== undefined ||
      current.alphaWater !== undefined ||
      current.enthalpy !== undefined
    ) {
      points.push(current);
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    const tm = timeRe.exec(line);
    if (tm) {
      flush();
      const t = Number(tm[1]);
      current = Number.isFinite(t) ? { timeStep: t } : null;
      continue;
    }
    if (!current) continue;
    const sm = solveRe.exec(line);
    if (!sm) continue;
    const field = sm[1];
    const val = Number(sm[2]);
    if (!Number.isFinite(val)) continue;
    if (field === "Ux") current.ux = val;
    else if (field === "Uy") current.uy = val;
    else if (field === "Uz") current.uz = val;
    else if (field === "p" || field === "p_rgh") current.p = val;
    else if (field === "k") current.k = val;
    else if (field === "omega") current.omega = val;
    else if (field === "epsilon") current.epsilon = val;
    else if (field === "T") current.t = val;
    else if (field === "alpha.water") current.alphaWater = val;
    else if (field === "h" || field === "e") current.enthalpy = val;
  }
  flush();
  return points;
}

/** Parses OpenFOAM `checkMesh` stdout into structured quality audit metrics. */
export function parseCheckMeshLog(logText: string): OpenFoamCheckMeshAudit {
  const grabNum = (re: RegExp, fallback = 0): number => {
    const m = re.exec(logText);
    if (!m) return fallback;
    const n = Number(m[1]);
    return Number.isFinite(n) ? n : fallback;
  };

  const cells = grabNum(/cells:\s*(\d+)/i);
  const points = grabNum(/points:\s*(\d+)/i);
  const faces = grabNum(/faces:\s*(\d+)/i);
  const nonOrthoMatch = /Mesh non-orthogonality Max:\s*([0-9eE.+\-]+)\s*average:\s*([0-9eE.+\-]+)/i.exec(logText);
  const maxNonOrthoDeg = nonOrthoMatch ? Number(nonOrthoMatch[1]) : 0;
  const avgNonOrthoDeg = nonOrthoMatch ? Number(nonOrthoMatch[2]) : 0;
  const maxSkewness = grabNum(/Max skewness\s*=\s*([0-9eE.+\-]+)/i);
  const maxAspectRatio = grabNum(/Max aspect ratio\s*=\s*([0-9eE.+\-]+)/i);
  const passed = /\bMesh OK\b/i.test(logText) && !/Failed\s+\d+\s+mesh checks/i.test(logText);

  return {
    cells,
    points,
    faces,
    maxNonOrthoDeg,
    avgNonOrthoDeg,
    maxSkewness,
    maxAspectRatio,
    passed,
  };
}

/**
 * Parses OpenFOAM `postProcessing/forceCoeffs1/0/coefficient.dat` or `forceCoeffs.dat`
 * into (timeStep, Cd, Cl, CmPitch) convergence series.
 */
export function parseForceCoeffsDat(datText: string): OpenFoamForcePoint[] {
  const lines = datText.split(/\r?\n/);
  const out: OpenFoamForcePoint[] = [];
  let cdCol = 1;
  let clCol = 2;
  let cmCol = 3;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      // Detect column positions from OpenFOAM header: "# Time  Cd  Cd(f)  Cd(r)  Cl ..."
      const cols = line.replace(/^#/, "").trim().split(/\s+/);
      const idxCd = cols.findIndex((c) => c === "Cd");
      const idxCl = cols.findIndex((c) => c === "Cl");
      const idxCm = cols.findIndex((c) => c === "CmPitch" || c === "Cm");
      if (idxCd > 0) cdCol = idxCd;
      if (idxCl > 0) clCol = idxCl;
      if (idxCm > 0) cmCol = idxCm;
      continue;
    }
    const vals = line.split(/\s+/).map(Number);
    if (vals.length > Math.max(cdCol, clCol) && Number.isFinite(vals[0])) {
      out.push({
        timeStep: vals[0],
        cd: Number.isFinite(vals[cdCol]) ? vals[cdCol] : 0,
        cl: Number.isFinite(vals[clCol]) ? vals[clCol] : 0,
        cmPitch: vals[cmCol] !== undefined && Number.isFinite(vals[cmCol]) ? vals[cmCol] : undefined,
      });
    }
  }
  return out;
}

/**
 * Parses an OpenFOAM ASCII Legacy VTK POLYDATA cutting-plane file (emitted by `surfaces` functionObject)
 * containing `POINTS`, `POLYGONS`, and `POINT_DATA` (or `CELL_DATA`) fields `U` and `p`.
 */
export function parseVtkPolyDataSlice(vtkText: string): OpenFoamVtkSlicePayload {
  const tokens = vtkText.trim().split(/\s+/);
  let i = 0;

  let pointCount = 0;
  let positions = new Float32Array(0);
  const triIndices: number[] = [];
  const polyVertCounts: number[] = [];
  const polyVertLists: number[][] = [];
  let speedArr: Float32Array | null = null;
  let pressArr: Float32Array | null = null;
  let dataMode: "point" | "cell" = "point";

  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok === "POINTS" && i + 2 < tokens.length) {
      pointCount = Number(tokens[i + 1]);
      i += 3; // skip POINTS <n> <type>
      positions = new Float32Array(pointCount * 3);
      for (let k = 0; k < pointCount * 3 && i < tokens.length; k += 1, i += 1) {
        positions[k] = Number(tokens[i]);
      }
      continue;
    }
    if (tok === "POLYGONS" && i + 2 < tokens.length) {
      const polyCount = Number(tokens[i + 1]);
      i += 3; // skip POLYGONS <nPolys> <size>
      for (let p = 0; p < polyCount && i < tokens.length; p += 1) {
        const nv = Number(tokens[i++]);
        const verts: number[] = [];
        for (let v = 0; v < nv && i < tokens.length; v += 1) verts.push(Number(tokens[i++]));
        polyVertCounts.push(nv);
        polyVertLists.push(verts);
        for (let v = 1; v + 1 < nv; v += 1) {
          triIndices.push(verts[0], verts[v], verts[v + 1]);
        }
      }
      continue;
    }
    if (tok === "POINT_DATA") { dataMode = "point"; i += 2; continue; }
    if (tok === "CELL_DATA") { dataMode = "cell"; i += 2; continue; }

    if (tok === "FIELD" && i + 2 < tokens.length) {
      i += 3; // skip FIELD attributes <numFields>
      continue;
    }

    // Match field blocks: "U 3 <count> float" or "VECTORS U float" or "p 1 <count> float" or "SCALARS p float"
    if (tok === "VECTORS" && i + 2 < tokens.length) {
      const name = tokens[i + 1];
      const count = dataMode === "point" ? pointCount : polyVertCounts.length;
      i += 3;
      const vals = new Float32Array(count);
      for (let k = 0; k < count && i + 2 < tokens.length; k += 1) {
        const ux = Number(tokens[i++]), uy = Number(tokens[i++]), uz = Number(tokens[i++]);
        vals[k] = Math.hypot(ux, uy, uz);
      }
      if (name === "U") speedArr = mapFieldToPoints(vals, dataMode, pointCount, polyVertLists);
      continue;
    }

    if (tok === "SCALARS" && i + 2 < tokens.length) {
      const name = tokens[i + 1];
      const count = dataMode === "point" ? pointCount : polyVertCounts.length;
      i += 3;
      if (tokens[i] === "LOOKUP_TABLE") i += 2;
      const vals = new Float32Array(count);
      for (let k = 0; k < count && i < tokens.length; k += 1) vals[k] = Number(tokens[i++]);
      if (name === "p" || name === "p_rgh") pressArr = mapFieldToPoints(vals, dataMode, pointCount, polyVertLists);
      continue;
    }

    if ((tok === "U" || tok === "p" || tok === "p_rgh") && i + 3 < tokens.length && Number.isInteger(Number(tokens[i + 1])) && Number.isInteger(Number(tokens[i + 2]))) {
      const comp = Number(tokens[i + 1]);
      const count = Number(tokens[i + 2]);
      i += 4;
      const vals = new Float32Array(count);
      if (comp === 3) {
        for (let k = 0; k < count && i + 2 < tokens.length; k += 1) {
          vals[k] = Math.hypot(Number(tokens[i++]), Number(tokens[i++]), Number(tokens[i++]));
        }
        if (tok === "U") speedArr = mapFieldToPoints(vals, dataMode, pointCount, polyVertLists);
      } else {
        for (let k = 0; k < count && i < tokens.length; k += 1) vals[k] = Number(tokens[i++]);
        if (tok === "p" || tok === "p_rgh") pressArr = mapFieldToPoints(vals, dataMode, pointCount, polyVertLists);
      }
      continue;
    }

    i += 1;
  }

  if (pointCount === 0 || triIndices.length < 3) {
    throw new Error("VTK slice contains no valid POINTS or POLYGONS.");
  }

  const speedMsF32 = speedArr ?? new Float32Array(pointCount);
  const pressureF32 = pressArr ?? new Float32Array(pointCount);

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let p = 0; p < pointCount; p += 1) {
    const x = positions[p * 3], y = positions[p * 3 + 1], z = positions[p * 3 + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }

  let maxSpeedMs = 0, minPressure = Infinity, maxPressure = -Infinity;
  for (let p = 0; p < pointCount; p += 1) {
    if (speedMsF32[p] > maxSpeedMs) maxSpeedMs = speedMsF32[p];
    if (pressureF32[p] < minPressure) minPressure = pressureF32[p];
    if (pressureF32[p] > maxPressure) maxPressure = pressureF32[p];
  }

  return {
    pointCount,
    triangleCount: triIndices.length / 3,
    positionsF32: positions,
    indicesU32: Uint32Array.from(triIndices),
    speedMsF32,
    pressureF32,
    boundsMin: [minX, minY, minZ],
    boundsMax: [maxX, maxY, maxZ],
    maxSpeedMs,
    minPressure: Number.isFinite(minPressure) ? minPressure : 0,
    maxPressure: Number.isFinite(maxPressure) ? maxPressure : 0,
  };
}

function mapFieldToPoints(
  vals: Float32Array,
  mode: "point" | "cell",
  pointCount: number,
  polyVerts: number[][]
): Float32Array {
  if (mode === "point" && vals.length === pointCount) return vals;
  const sum = new Float32Array(pointCount);
  const cnt = new Uint32Array(pointCount);
  for (let c = 0; c < Math.min(vals.length, polyVerts.length); c += 1) {
    const v = vals[c];
    for (const pIdx of polyVerts[c]) {
      if (pIdx >= 0 && pIdx < pointCount) { sum[pIdx] += v; cnt[pIdx] += 1; }
    }
  }
  for (let p = 0; p < pointCount; p += 1) {
    if (cnt[p] > 0) sum[p] /= cnt[p];
  }
  return sum;
}

/** Parses OpenFOAM `postProcessing/acousticProbes/<time>/p` scalar probe histories. */
export function parseProbePressureText(probeText: string): OpenFoamProbePoint[] {
  const out: OpenFoamProbePoint[] = [];
  for (const raw of probeText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const vals = line.split(/\s+/).map(Number);
    if (vals.length >= 2 && Number.isFinite(vals[0]) && Number.isFinite(vals[1])) {
      out.push({
        timeS: vals[0],
        probe0Pa: vals[1],
        probe1Pa: vals.length >= 3 && Number.isFinite(vals[2]) ? vals[2] : undefined,
      });
    }
  }
  return out;
}
