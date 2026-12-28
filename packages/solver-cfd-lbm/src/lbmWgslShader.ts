/**
 * WebGPU WGSL Compute Shader for 3D D3Q19 Lattice Boltzmann with Smagorinsky LES turbulence closure,
 * halfway bounce-back solid walls, Zou-He/equilibrium velocity inlet, and convective outlet.
 * Operates on ping-pong f32 storage buffers (fSrc -> fDst) of size (nx * ny * nz * 19).
 */
export const D3Q19_LES_WGSL = /* wgsl */ `
struct LbmParams {
  nx: u32,
  ny: u32,
  nz: u32,
  _pad0: u32,
  uInlet: f32,
  tau0: f32,
  smagCs2: f32,
  _pad1: f32,
};

@group(0) @binding(0) var<uniform> p: LbmParams;
@group(0) @binding(1) var<storage, read> fSrc: array<f32>;
@group(0) @binding(2) var<storage, read_write> fDst: array<f32>;
@group(0) @binding(3) var<storage, read> solidMask: array<u32>;
@group(0) @binding(4) var<storage, read_write> macroOut: array<vec4<f32>>;

const CX = array<i32, 19>(0, 1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0);
const CY = array<i32, 19>(0, 0, 0, 1, -1, 0, 0, 1, -1, -1, 1, 0, 0, 0, 0, 1, -1, 1, -1);
const CZ = array<i32, 19>(0, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, 1, -1, -1, 1, 1, -1, -1, 1);
const W = array<f32, 19>(
  0.33333334,
  0.055555556, 0.055555556, 0.055555556, 0.055555556, 0.055555556, 0.055555556,
  0.027777778, 0.027777778, 0.027777778, 0.027777778, 0.027777778, 0.027777778,
  0.027777778, 0.027777778, 0.027777778, 0.027777778, 0.027777778, 0.027777778
);
const OPP = array<u32, 19>(0u, 2u, 1u, 4u, 3u, 6u, 5u, 8u, 7u, 10u, 9u, 12u, 11u, 14u, 13u, 16u, 15u, 18u, 17u);

fn cellIndex(x: u32, y: u32, z: u32) -> u32 {
  return (z * p.ny + y) * p.nx + x;
}

fn feq(i: u32, rho: f32, ux: f32, uy: f32, uz: f32) -> f32 {
  let eu = f32(CX[i]) * ux + f32(CY[i]) * uy + f32(CZ[i]) * uz;
  let u2 = ux * ux + uy * uy + uz * uz;
  return W[i] * rho * (1.0 + 3.0 * eu + 4.5 * eu * eu - 1.5 * u2);
}

@compute @workgroup_size(4, 4, 4)
fn csLbmStep(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= p.nx || gid.y >= p.ny || gid.z >= p.nz) { return; }
  let idx = cellIndex(gid.x, gid.y, gid.z);
  let base = idx * 19u;

  if (solidMask[idx] != 0u) {
    macroOut[idx] = vec4<f32>(0.0, 0.0, 0.0, 1.0);
    return;
  }

  // Pull-streaming with halfway bounce-back on solid/boundary walls
  var f: array<f32, 19>;
  var rho: f32 = 0.0;
  var ux: f32 = 0.0;
  var uy: f32 = 0.0;
  var uz: f32 = 0.0;

  for (var i: u32 = 0u; i < 19u; i = i + 1u) {
    let sx = i32(gid.x) - CX[i];
    let sy = i32(gid.y) - CY[i];
    let sz = i32(gid.z) - CZ[i];

    var val: f32;
    if (sx < 0 || sx >= i32(p.nx) || sy < 0 || sy >= i32(p.ny) || sz < 0 || sz >= i32(p.nz)) {
      val = fSrc[base + OPP[i]];
    } else {
      let sIdx = cellIndex(u32(sx), u32(sy), u32(sz));
      if (solidMask[sIdx] != 0u) {
        val = fSrc[base + OPP[i]];
      } else {
        val = fSrc[sIdx * 19u + i];
      }
    }
    f[i] = val;
    rho = rho + val;
    ux = ux + val * f32(CX[i]);
    uy = uy + val * f32(CY[i]);
    uz = uz + val * f32(CZ[i]);
  }

  let invRho = 1.0 / max(rho, 1e-4);
  ux = ux * invRho;
  uy = uy * invRho;
  uz = uz * invRho;

  // Inlet (x == 0): prescribed velocity equilibrium
  if (gid.x == 0u) {
    rho = 1.0;
    ux = p.uInlet;
    uy = 0.0;
    uz = 0.0;
    for (var i: u32 = 0u; i < 19u; i = i + 1u) {
      fDst[base + i] = feq(i, rho, ux, uy, uz);
    }
    macroOut[idx] = vec4<f32>(ux, uy, uz, rho);
    return;
  }

  // Outlet (x == nx - 1): zero-gradient pressure outlet (rho = 1.0)
  if (gid.x == p.nx - 1u) {
    let prevIdx = cellIndex(gid.x - 1u, gid.y, gid.z);
    let prevM = macroOut[prevIdx];
    rho = 1.0;
    ux = clamp(prevM.x, -0.2, 0.25);
    uy = clamp(prevM.y, -0.2, 0.2);
    uz = clamp(prevM.z, -0.2, 0.2);
    for (var i: u32 = 0u; i < 19u; i = i + 1u) {
      fDst[base + i] = feq(i, rho, ux, uy, uz);
    }
    macroOut[idx] = vec4<f32>(ux, uy, uz, rho);
    return;
  }

  // Smagorinsky LES effective relaxation time from non-equilibrium stress tensor Pi_neq
  var piXX: f32 = 0.0; var piYY: f32 = 0.0; var piZZ: f32 = 0.0;
  var piXY: f32 = 0.0; var piYZ: f32 = 0.0; var piZX: f32 = 0.0;
  var eqArr: array<f32, 19>;

  for (var i: u32 = 0u; i < 19u; i = i + 1u) {
    let eq = feq(i, rho, ux, uy, uz);
    eqArr[i] = eq;
    let neq = f[i] - eq;
    let cx = f32(CX[i]); let cy = f32(CY[i]); let cz = f32(CZ[i]);
    piXX = piXX + cx * cx * neq;
    piYY = piYY + cy * cy * neq;
    piZZ = piZZ + cz * cz * neq;
    piXY = piXY + cx * cy * neq;
    piYZ = piYZ + cy * cz * neq;
    piZX = piZX + cz * cx * neq;
  }

  let qBar = sqrt(max(0.0, piXX*piXX + piYY*piYY + piZZ*piZZ + 2.0*(piXY*piXY + piYZ*piYZ + piZX*piZX)));
  let tauEff = 0.5 * (p.tau0 + sqrt(p.tau0 * p.tau0 + 18.0 * 1.41421356 * p.smagCs2 * qBar * invRho));
  let omega = 1.0 / max(0.515, tauEff);

  for (var i: u32 = 0u; i < 19u; i = i + 1u) {
    fDst[base + i] = f[i] - omega * (f[i] - eqArr[i]);
  }
  macroOut[idx] = vec4<f32>(ux, uy, uz, rho);
}
`;
