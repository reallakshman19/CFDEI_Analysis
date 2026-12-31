/**
 * Standard D3Q19 discrete lattice velocity set (c_i), weights (w_i), and bounce-back opposites.
 * Satisfies exact isotropy: sum(w_i) = 1, sum(w_i * c_ia * c_ib) = (1/3) * delta_ab, c_s^2 = 1/3.
 */
export const D3Q19_Q = 19;

export const D3Q19_CX = new Int8Array([
   0,  1, -1,  0,  0,  0,  0,  1, -1,  1, -1,  1, -1,  1, -1,  0,  0,  0,  0,
]);
export const D3Q19_CY = new Int8Array([
   0,  0,  0,  1, -1,  0,  0,  1, -1, -1,  1,  0,  0,  0,  0,  1, -1,  1, -1,
]);
export const D3Q19_CZ = new Int8Array([
   0,  0,  0,  0,  0,  1, -1,  0,  0,  0,  0,  1, -1, -1,  1,  1, -1, -1,  1,
]);

export const D3Q19_W = new Float32Array([
  1 / 3,
  1 / 18, 1 / 18, 1 / 18, 1 / 18, 1 / 18, 1 / 18,
  1 / 36, 1 / 36, 1 / 36, 1 / 36, 1 / 36, 1 / 36,
  1 / 36, 1 / 36, 1 / 36, 1 / 36, 1 / 36, 1 / 36,
]);

export const D3Q19_OPP = new Uint8Array([
  0,  2,  1,  4,  3,  6,  5,  8,  7, 10,  9, 12, 11, 14, 13, 16, 15, 18, 17,
]);

export function d3q19Equilibrium(i: number, rho: number, ux: number, uy: number, uz: number): number {
  const eu = D3Q19_CX[i] * ux + D3Q19_CY[i] * uy + D3Q19_CZ[i] * uz;
  const u2 = ux * ux + uy * uy + uz * uz;
  return D3Q19_W[i] * rho * (1 + 3 * eu + 4.5 * eu * eu - 1.5 * u2);
}
