import type { Vec3, VolumeMeshPayload } from "@g3d/core-contracts";
import type { FeaProbeHit } from "./feaProbe";
import type { PinnedFeaProbe, ProjectedPinnedProbe, ViewportClipPlane } from "./types";

export type { PinnedFeaProbe, ProjectedPinnedProbe };

export function createPinnedProbeFromHit(
  id: string,
  label: string,
  hit: FeaProbeHit,
  mesh: VolumeMeshPayload
): PinnedFeaProbe | null {
  const base = hit.boundaryTriIndex * 3;
  if (base < 0 || base + 2 >= mesh.boundaryTriIndices.length) return null;

  const n0 = mesh.boundaryTriIndices[base];
  const n1 = mesh.boundaryTriIndices[base + 1];
  const n2 = mesh.boundaryTriIndices[base + 2];
  const [w0, w1, w2] = hit.barycentric;
  const c = mesh.nodeCoordsF64;

  const undeformedPos: Vec3 = [
    w0 * c[n0 * 3] + w1 * c[n1 * 3] + w2 * c[n2 * 3],
    w0 * c[n0 * 3 + 1] + w1 * c[n1 * 3 + 1] + w2 * c[n2 * 3 + 1],
    w0 * c[n0 * 3 + 2] + w1 * c[n1 * 3 + 2] + w2 * c[n2 * 3 + 2],
  ];

  return {
    id,
    label,
    boundaryTriIndex: hit.boundaryTriIndex,
    elementId: hit.elementId,
    barycentric: [...hit.barycentric] as [number, number, number],
    undeformedPos,
    displacementVecM: [...hit.displacementVecM] as Vec3,
    displacementMagM: hit.displacementMagM,
    vonMisesPa: hit.vonMisesPa,
    safetyFactor: hit.safetyFactor,
    elementQuality: hit.elementQuality,
  };
}

export function computeDeformedPinPosition(
  pin: Pick<PinnedFeaProbe, "undeformedPos" | "displacementVecM">,
  deformScale: number
): Vec3 {
  return [
    pin.undeformedPos[0] + pin.displacementVecM[0] * deformScale,
    pin.undeformedPos[1] + pin.displacementVecM[1] * deformScale,
    pin.undeformedPos[2] + pin.displacementVecM[2] * deformScale,
  ];
}

export function projectWorldToCss(
  worldPos: Vec3,
  viewProj: Float32Array,
  cssWidth: number,
  cssHeight: number,
  depthZeroToOne: boolean
): { x: number; y: number; inFront: boolean; inDepth: boolean } {
  const [px, py, pz] = worldPos;
  const cx = viewProj[0] * px + viewProj[4] * py + viewProj[8] * pz + viewProj[12];
  const cy = viewProj[1] * px + viewProj[5] * py + viewProj[9] * pz + viewProj[13];
  const cz = viewProj[2] * px + viewProj[6] * py + viewProj[10] * pz + viewProj[14];
  const cw = viewProj[3] * px + viewProj[7] * py + viewProj[11] * pz + viewProj[15];

  if (cw <= 1e-6) return { x: -9999, y: -9999, inFront: false, inDepth: false };

  const invW = 1 / cw;
  const ndcX = cx * invW;
  const ndcY = cy * invW;
  const ndcZ = cz * invW;
  const inDepth = depthZeroToOne ? ndcZ >= 0 && ndcZ <= 1 : ndcZ >= -1 && ndcZ <= 1;

  return {
    x: (ndcX * 0.5 + 0.5) * cssWidth,
    y: (0.5 - ndcY * 0.5) * cssHeight,
    inFront: true,
    inDepth,
  };
}

export function projectPinnedProbes(
  pins: readonly PinnedFeaProbe[],
  viewProj: Float32Array,
  cssWidth: number,
  cssHeight: number,
  depthZeroToOne: boolean,
  deformScale: number,
  clipPlane: ViewportClipPlane
): ProjectedPinnedProbe[] {
  const out: ProjectedPinnedProbe[] = new Array(pins.length);
  const marginPx = 24;

  for (let i = 0; i < pins.length; i += 1) {
    const probe = pins[i];
    const deformedPos = computeDeformedPinPosition(probe, deformScale);

    const clipped =
      clipPlane.enabled &&
      deformedPos[0] * clipPlane.normal[0] +
        deformedPos[1] * clipPlane.normal[1] +
        deformedPos[2] * clipPlane.normal[2] <
        clipPlane.offset;

    const proj = projectWorldToCss(deformedPos, viewProj, cssWidth, cssHeight, depthZeroToOne);
    const inViewport =
      proj.x >= -marginPx &&
      proj.x <= cssWidth + marginPx &&
      proj.y >= -marginPx &&
      proj.y <= cssHeight + marginPx;

    out[i] = {
      probe,
      deformedPos,
      cssX: proj.x,
      cssY: proj.y,
      visible: !clipped && proj.inFront && proj.inDepth && inViewport,
      clipped,
    };
  }
  return out;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function exportPinnedProbesCsv(
  pins: readonly PinnedFeaProbe[],
  deformScale = 1,
  studyName?: string
): string {
  const headers = [
    "PinID", "Label", "Study", "ElementID", "BoundaryTriID",
    "X_m", "Y_m", "Z_m", "DeformedX_m", "DeformedY_m", "DeformedZ_m",
    "VonMises_Pa", "VonMises_MPa",
    "DispX_mm", "DispY_mm", "DispZ_mm", "DispMag_mm",
    "SafetyFactor", "ElementQuality",
  ];
  const rows: string[] = [headers.join(",")];
  const studyLabel = studyName ?? "FEA_Study";

  for (const pin of pins) {
    const def = computeDeformedPinPosition(pin, deformScale);
    const cells = [
      pin.id, pin.label, studyLabel, pin.elementId, pin.boundaryTriIndex,
      pin.undeformedPos[0].toFixed(6), pin.undeformedPos[1].toFixed(6), pin.undeformedPos[2].toFixed(6),
      def[0].toFixed(6), def[1].toFixed(6), def[2].toFixed(6),
      pin.vonMisesPa.toFixed(2), (pin.vonMisesPa / 1e6).toFixed(4),
      (pin.displacementVecM[0] * 1000).toFixed(5), (pin.displacementVecM[1] * 1000).toFixed(5),
      (pin.displacementVecM[2] * 1000).toFixed(5), (pin.displacementMagM * 1000).toFixed(5),
      pin.safetyFactor.toFixed(3), pin.elementQuality.toFixed(4),
    ];
    rows.push(cells.map(escapeCsvCell).join(","));
  }
  return `${rows.join("\r\n")}\r\n`;
}
