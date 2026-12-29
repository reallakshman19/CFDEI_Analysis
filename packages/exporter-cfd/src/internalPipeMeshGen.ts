import type { OpenFoamCaseSpec, Vec3 } from "@g3d/core-contracts";
import {buildConformalInternalFlowSurface} from "./internalFlowSurface";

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

export function buildInternalPipeGeometry(spec: OpenFoamCaseSpec): InternalPipeGeometry {
  const dM = Math.max(0.025, (spec.pipeIdMm ?? 154.1) / 1000);
  const rMain = dM * 0.5;
  const segs = 64; // boundary tessellation only; FVM mesh density remains separately configured

  if (spec.domainMode === "internal_deadleg_tee") {
    const dBranch = Math.max(0.015, Math.min(dM, (spec.branchIdMm ?? 77.9) / 1000));
    const rBr = dBranch * 0.5;
    const stubLen = Math.max(0.05, spec.deadLegLengthM ?? 0.3048);
    const xIn = -4 * dM;
    const xOut = 5 * dM;
    const yTop = rMain + stubLen;

    const surface=buildConformalInternalFlowSurface({kind:"deadleg",diameterM:dM,secondaryDiameterM:dBranch,upstreamM:-xIn,downstreamM:xOut,branchTopM:yTop,nCirc:segs});

    const pad = 0.25 * dM;
    return {
      stlName: "pipeInterior",
      stlFilename: "pipeInterior.stl",
      stlText: surface.stlText,
      domMin: [xIn - pad, -rMain - pad, -rMain - pad],
      domMax: [xOut + pad, yTop + pad, rMain + pad],
      locationInMesh: surface.locationInMesh,
      probeLocations: [
        [0, yTop - Math.min(0.015, 0.2 * dBranch), 0],
        [0, rMain + 0.15 * dBranch, 0],
      ],
      wakeMin: [-1.5 * dBranch, 0.4 * rMain, -1.2 * rBr],
      wakeMax: [2.5 * dBranch, yTop + 0.2 * dBranch, 1.2 * rBr],
      charLen: dBranch,
      aRef: Math.PI * rMain * rMain,
      cofr: [0, rMain, 0],
      triangleCount: surface.faces.length,
    };
  }

  // Default: 90-deg internal pipe elbow (upstream 3D along +X -> 90 deg bend -> downstream 4D along +Y)
  const bendRatio = Math.max(1.0, spec.bendRadiusRatio ?? 1.5);
  const rBend = bendRatio * dM;
  const xIn = -3 * dM;
  const yOut = rBend + 4 * dM;

  const surface=buildConformalInternalFlowSurface({kind:"elbow",diameterM:dM,upstreamM:-xIn,downstreamM:yOut-rBend,bendRadiusM:rBend,nCirc:segs});

  const pad = 0.25 * dM;
  const extR = rBend + 0.85 * rMain;
  return {
    stlName: "pipeInterior",
    stlFilename: "pipeInterior.stl",
    stlText: surface.stlText,
    domMin: [xIn - pad, -rMain - pad, -rMain - pad],
    domMax: [rBend + rMain + pad, yOut + pad, rMain + pad],
    locationInMesh: surface.locationInMesh,
    probeLocations: [
      [extR * Math.SQRT1_2, rBend - extR * Math.SQRT1_2, 0],
      [rBend, rBend + dM, 0],
    ],
    wakeMin: [-0.5 * dM, -1.2 * rMain, -1.2 * rMain],
    wakeMax: [rBend + 1.2 * rMain, rBend + 2.5 * dM, 1.2 * rMain],
    charLen: dM,
    aRef: Math.PI * rMain * rMain,
    cofr: [0.5 * rBend, 0.5 * rBend, 0],
    triangleCount: surface.faces.length,
  };
}
