import type { OpenFoamCaseSpec, Vec3 } from "@g3d/core-contracts";

export interface InternalPipeGeometry {
  stlName: string;
  stlFilename: string;
  stlText: string;
  domMin: Vec3;
  domMax: Vec3;
  locationInMesh: Vec3;
  probeLocations: Vec3[];
  wakeMin: Vec3;
  wakeMax: Vec3;
  charLen: number;
  aRef: number;
  cofr: Vec3;
  triangleCount: number;
}

function appendTri(out: string[], a: Vec3, b: Vec3, c: Vec3): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len; ny /= len; nz /= len;
  out.push(
    `  facet normal ${nx.toExponential(4)} ${ny.toExponential(4)} ${nz.toExponential(4)}`,
    "    outer loop",
    `      vertex ${a[0].toFixed(5)} ${a[1].toFixed(5)} ${a[2].toFixed(5)}`,
    `      vertex ${b[0].toFixed(5)} ${b[1].toFixed(5)} ${b[2].toFixed(5)}`,
    `      vertex ${c[0].toFixed(5)} ${c[1].toFixed(5)} ${c[2].toFixed(5)}`,
    "    endloop",
    "  endfacet"
  );
}

function appendDisk(out: string[], center: Vec3, uAxis: Vec3, vAxis: Vec3, radius: number, flip: boolean, segs = 20): void {
  for (let i = 0; i < segs; i += 1) {
    const a0 = (2 * Math.PI * i) / segs;
    const a1 = (2 * Math.PI * ((i + 1) % segs)) / segs;
    const p0: Vec3 = [
      center[0] + radius * (Math.cos(a0) * uAxis[0] + Math.sin(a0) * vAxis[0]),
      center[1] + radius * (Math.cos(a0) * uAxis[1] + Math.sin(a0) * vAxis[1]),
      center[2] + radius * (Math.cos(a0) * uAxis[2] + Math.sin(a0) * vAxis[2]),
    ];
    const p1: Vec3 = [
      center[0] + radius * (Math.cos(a1) * uAxis[0] + Math.sin(a1) * vAxis[0]),
      center[1] + radius * (Math.cos(a1) * uAxis[1] + Math.sin(a1) * vAxis[1]),
      center[2] + radius * (Math.cos(a1) * uAxis[2] + Math.sin(a1) * vAxis[2]),
    ];
    if (flip) appendTri(out, center, p1, p0);
    else appendTri(out, center, p0, p1);
  }
}

function appendTubeBetweenRings(out: string[], rA: Vec3[], rB: Vec3[]): void {
  const n = rA.length;
  for (let i = 0; i < n; i += 1) {
    const next = (i + 1) % n;
    appendTri(out, rA[i], rB[i], rB[next]);
    appendTri(out, rA[i], rB[next], rA[next]);
  }
}

function makeRing(center: Vec3, uAxis: Vec3, vAxis: Vec3, r: number, segs = 20): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i < segs; i += 1) {
    const ang = (2 * Math.PI * i) / segs;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    pts.push([
      center[0] + r * (ca * uAxis[0] + sa * vAxis[0]),
      center[1] + r * (ca * uAxis[1] + sa * vAxis[1]),
      center[2] + r * (ca * uAxis[2] + sa * vAxis[2]),
    ]);
  }
  return pts;
}

export function buildInternalPipeGeometry(spec: OpenFoamCaseSpec): InternalPipeGeometry {
  const dM = Math.max(0.025, (spec.pipeIdMm ?? 154.1) / 1000);
  const rMain = dM * 0.5;
  const segs = 20;
  const inletLines = ["solid inlet"];
  const outletLines = ["solid outlet"];
  const wallLines = ["solid pipeWall"];

  if (spec.domainMode === "internal_deadleg_tee") {
    const dBranch = Math.max(0.015, Math.min(dM, (spec.branchIdMm ?? 77.9) / 1000));
    const rBr = dBranch * 0.5;
    const stubLen = Math.max(0.05, spec.deadLegLengthM ?? 0.3048);
    const xIn = -4 * dM;
    const xOut = 5 * dM;
    const yTop = rMain + stubLen;

    appendDisk(inletLines, [xIn, 0, 0], [0, 1, 0], [0, 0, 1], rMain, true, segs);
    appendDisk(outletLines, [xOut, 0, 0], [0, 1, 0], [0, 0, 1], rMain, false, segs);

    const ringMainIn = makeRing([xIn, 0, 0], [0, 1, 0], [0, 0, 1], rMain, segs);
    const ringMainOut = makeRing([xOut, 0, 0], [0, 1, 0], [0, 0, 1], rMain, segs);
    appendTubeBetweenRings(wallLines, ringMainIn, ringMainOut);

    const ringBrBot = makeRing([0, 0.7 * rMain, 0], [1, 0, 0], [0, 0, 1], rBr, segs);
    const ringBrTop = makeRing([0, yTop, 0], [1, 0, 0], [0, 0, 1], rBr, segs);
    appendTubeBetweenRings(wallLines, ringBrBot, ringBrTop);
    appendDisk(wallLines, [0, yTop, 0], [1, 0, 0], [0, 0, 1], rBr, true, segs);

    inletLines.push("endsolid inlet");
    outletLines.push("endsolid outlet");
    wallLines.push("endsolid pipeWall");

    const pad = 0.25 * dM;
    return {
      stlName: "pipeInterior",
      stlFilename: "pipeInterior.stl",
      stlText: `${inletLines.join("\n")}\n${outletLines.join("\n")}\n${wallLines.join("\n")}\n`,
      domMin: [xIn - pad, -rMain - pad, -rMain - pad],
      domMax: [xOut + pad, yTop + pad, rMain + pad],
      locationInMesh: [0, 0, 0],
      probeLocations: [
        [0, yTop - Math.min(0.015, 0.2 * dBranch), 0],
        [0, rMain + 0.15 * dBranch, 0],
      ],
      wakeMin: [-1.5 * dBranch, 0.4 * rMain, -1.2 * rBr],
      wakeMax: [2.5 * dBranch, yTop + 0.2 * dBranch, 1.2 * rBr],
      charLen: dBranch,
      aRef: Math.PI * rMain * rMain,
      cofr: [0, rMain, 0],
      triangleCount: Math.round(inletLines.length / 7) + Math.round(outletLines.length / 7) + Math.round(wallLines.length / 7),
    };
  }

  // Default: 90-deg internal pipe elbow (upstream 3D along +X -> 90 deg bend -> downstream 4D along +Y)
  const bendRatio = Math.max(1.0, spec.bendRadiusRatio ?? 1.5);
  const rBend = bendRatio * dM;
  const xIn = -3 * dM;
  const yOut = rBend + 4 * dM;

  appendDisk(inletLines, [xIn, 0, 0], [0, 1, 0], [0, 0, 1], rMain, true, segs);
  appendDisk(outletLines, [rBend, yOut, 0], [1, 0, 0], [0, 0, 1], rMain, true, segs);

  const rings: Vec3[][] = [];
  rings.push(makeRing([xIn, 0, 0], [0, 1, 0], [0, 0, 1], rMain, segs));
  const bendSteps = 10;
  for (let i = 0; i <= bendSteps; i += 1) {
    const phi = -Math.PI / 2 + (Math.PI / 2) * (i / bendSteps);
    const cx = rBend * Math.cos(phi);
    const cy = rBend + rBend * Math.sin(phi);
    // Outward radial normal in XY plane
    rings.push(makeRing([cx, cy, 0], [Math.cos(phi), Math.sin(phi), 0], [0, 0, 1], rMain, segs));
  }
  rings.push(makeRing([rBend, yOut, 0], [1, 0, 0], [0, 0, 1], rMain, segs));
  for (let i = 0; i < rings.length - 1; i += 1) {
    appendTubeBetweenRings(wallLines, rings[i], rings[i + 1]);
  }

  inletLines.push("endsolid inlet");
  outletLines.push("endsolid outlet");
  wallLines.push("endsolid pipeWall");

  const pad = 0.25 * dM;
  const extR = rBend + 0.85 * rMain;
  return {
    stlName: "pipeInterior",
    stlFilename: "pipeInterior.stl",
    stlText: `${inletLines.join("\n")}\n${outletLines.join("\n")}\n${wallLines.join("\n")}\n`,
    domMin: [xIn - pad, -rMain - pad, -rMain - pad],
    domMax: [rBend + rMain + pad, yOut + pad, rMain + pad],
    locationInMesh: [-dM, 0, 0],
    probeLocations: [
      [extR * Math.SQRT1_2, rBend - extR * Math.SQRT1_2, 0],
      [rBend, rBend + dM, 0],
    ],
    wakeMin: [-0.5 * dM, -1.2 * rMain, -1.2 * rMain],
    wakeMax: [rBend + 1.2 * rMain, rBend + 2.5 * dM, 1.2 * rMain],
    charLen: dM,
    aRef: Math.PI * rMain * rMain,
    cofr: [0.5 * rBend, 0.5 * rBend, 0],
    triangleCount: Math.round(inletLines.length / 7) + Math.round(outletLines.length / 7) + Math.round(wallLines.length / 7),
  };
}
