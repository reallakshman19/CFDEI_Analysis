import type { B313FittingFactors, PipeFittingKind, Vec3 } from "@g3d/core-contracts";

export function computeB313FactorsTs(
  fitting: PipeFittingKind,
  odMm: number,
  wallMm: number,
  bendRadiusM?: number,
  padMm?: number,
  pressurePa = 0,
  eModPa = 200e9,
  branchOdMm?: number,
  branchWallMm?: number
): B313FittingFactors {
  const t = Math.max(1e-4, wallMm * 0.001);
  const rm = Math.max(1e-3, (odMm - wallMm) * 0.001 * 0.5);

  if (fitting === "straight" || fitting === "reducer") {
    return { characteristicH: 1, flexibilityK: 1, sifInPlaneIi: 1, sifOutPlaneIo: 1 };
  }
  if (fitting === "welding_elbow") {
    const rb = Math.max(rm * 1.5, bendRadiusM ?? rm * 3.0);
    const h = (t * rb) / (rm * rm);
    const k0 = Math.max(1, 1.65 / h);
    const pTerm = pressurePa > 0 && eModPa > 0
      ? 6 * (pressurePa / eModPa) * Math.pow(rm / t, 7 / 3) * Math.pow(rb / rm, 1 / 3)
      : 0;
    return {
      characteristicH: h,
      flexibilityK: Math.max(1, k0 / (1 + pTerm)),
      sifInPlaneIi: Math.max(1, 0.9 / Math.pow(h, 2 / 3)),
      sifOutPlaneIo: Math.max(1, 0.75 / Math.pow(h, 2 / 3)),
    };
  }
  let h = t / rm;
  if (fitting === "reinforced_tee") {
    const te = Math.max(0, Math.min(1.5 * t, (padMm ?? wallMm) * 0.001));
    h = Math.pow(t + 0.5 * te, 2.5) / (Math.pow(t, 1.5) * rm);
  } else if (fitting === "forged_tee") {
    h = (4.4 * t) / rm;
  } else if (fitting === "weldolet") {
    h = (3.3 * t) / rm;
  }
  const io = Math.max(1, 0.9 / Math.pow(h, 2 / 3));
  const ii = Math.max(1, 0.75 * io + 0.25);
  const dH = Math.max(0.01, odMm * 0.001), dT = dH / t;
  const dRatio = Math.max(0.1, Math.min(1, ((branchOdMm ?? odMm * 0.65) * 0.001) / dH));
  const tRatio = Math.max(0.2, Math.min(1.5, ((branchWallMm ?? wallMm * 0.85) * 0.001) / t));
  const b31jKIb = fitting === "unreinforced_tee" ? Math.max(1, 0.15 * Math.pow(dT, 1.1) * Math.pow(dRatio, 0.5) * tRatio) : Math.max(1, 0.10 * Math.pow(dT, 1.0) * Math.pow(dRatio, 0.5) * tRatio);
  const b31jKOb = fitting === "unreinforced_tee" ? Math.max(1, 0.28 * Math.pow(dT, 1.35) * Math.pow(dRatio, 0.85) * tRatio) : Math.max(1, 0.18 * Math.pow(dT, 1.15) * Math.pow(dRatio, 0.7) * tRatio);
  const b31jKTb = Math.max(1, 0.11 * dT * Math.pow(dRatio, 0.5) * tRatio);
  const flexK = branchOdMm !== undefined && (fitting === "unreinforced_tee" || fitting === "reinforced_tee") ? 0.5 * (b31jKIb + b31jKOb) : 1;
  return { characteristicH: h, flexibilityK: flexK, b31jKIb, b31jKOb, b31jKTb, sifInPlaneIi: ii, sifOutPlaneIo: io };
}

export function solveDenseSymmetricLinear(n: number, aFlat: Float64Array, b: Float64Array): Float64Array {
  const A = new Float64Array(aFlat);
  const rhs = new Float64Array(b);
  for (let col = 0; col < n; col += 1) {
    let piv = col, maxV = Math.abs(A[col * n + col]);
    for (let r = col + 1; r < n; r += 1) {
      const v = Math.abs(A[r * n + col]);
      if (v > maxV) { maxV = v; piv = r; }
    }
    if (!Number.isFinite(maxV) || maxV < 1e-18) throw new Error("Pipe stress HOLD: singular stiffness matrix.");
    else if (piv !== col) {
      for (let c = col; c < n; c += 1) {
        const tmp = A[col * n + c]; A[col * n + c] = A[piv * n + c]; A[piv * n + c] = tmp;
      }
      const tb = rhs[col]; rhs[col] = rhs[piv]; rhs[piv] = tb;
    }
    const diag = A[col * n + col];
    for (let r = col + 1; r < n; r += 1) {
      const f = A[r * n + col] / diag;
      if (Math.abs(f) < 1e-24) continue;
      for (let c = col + 1; c < n; c += 1) A[r * n + c] -= f * A[col * n + c];
      rhs[r] -= f * rhs[col];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r -= 1) {
    let s = rhs[r];
    for (let c = r + 1; c < n; c += 1) s -= A[r * n + c] * x[c];
    x[r] = s / A[r * n + r];
  }
  return x;
}

/** Exact diagonal congruence; solve scaled coordinates and return physical DOFs. */
export function solveDenseEquilibrated(n:number,K:Float64Array,r:Float64Array):Float64Array{
  const scale=Float64Array.from({length:n},(_,d)=>{const x=K[d*n+d];if(!Number.isFinite(x)||x<=0)throw Error("Pipe stress HOLD: invalid stiffness diagonal");return 1/Math.sqrt(x);});
  const scaled=Float64Array.from(K,(v,i)=>v*scale[Math.floor(i/n)]*scale[i%n]);const rhs=Float64Array.from(r,(v,i)=>v*scale[i]);
  const z=solveDenseSymmetricLinear(n,scaled,rhs);return Float64Array.from(z,(v,i)=>v*scale[i]);
}

export function beamFrameTs(p0: Vec3, p1: Vec3): { r3: [Vec3, Vec3, Vec3]; len: number } {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) throw new Error("Zero-length pipe beam element.");
  const ex: Vec3 = [dx / len, dy / len, dz / len];
  const refUp: Vec3 = Math.abs(ex[1]) < 0.92 ? [0, 1, 0] : [1, 0, 0];
  const czx = ex[1] * refUp[2] - ex[2] * refUp[1];
  const czy = ex[2] * refUp[0] - ex[0] * refUp[2];
  const czz = ex[0] * refUp[1] - ex[1] * refUp[0];
  const cl = Math.hypot(czx, czy, czz) || 1;
  const ez: Vec3 = [czx / cl, czy / cl, czz / cl];
  const ey: Vec3 = [
    ez[1] * ex[2] - ez[2] * ex[1],
    ez[2] * ex[0] - ez[0] * ex[2],
    ez[0] * ex[1] - ez[1] * ex[0],
  ];
  return { r3: [ex, ey, ez], len };
}

export function rotate12x12Ts(matLoc: Float64Array, r3: [Vec3, Vec3, Vec3]): Float64Array {
  const tmp = new Float64Array(144);
  for (let r = 0; r < 12; r += 1) {
    for (let blk = 0; blk < 4; blk += 1) {
      const off = blk * 3;
      for (let c = 0; c < 3; c += 1) {
        tmp[r * 12 + off + c] =
          matLoc[r * 12 + off] * r3[0][c] +
          matLoc[r * 12 + off + 1] * r3[1][c] +
          matLoc[r * 12 + off + 2] * r3[2][c];
      }
    }
  }
  const out = new Float64Array(144);
  for (let blk = 0; blk < 4; blk += 1) {
    const off = blk * 3;
    for (let r = 0; r < 3; r += 1) {
      for (let c = 0; c < 12; c += 1) {
        out[(off + r) * 12 + c] =
          r3[0][r] * tmp[off * 12 + c] +
          r3[1][r] * tmp[(off + 1) * 12 + c] +
          r3[2][r] * tmp[(off + 2) * 12 + c];
      }
    }
  }
  return out;
}

export function toGlobal12Ts(fLoc: Float64Array, r3: [Vec3, Vec3, Vec3]): Float64Array {
  const out = new Float64Array(12);
  for (let blk = 0; blk < 4; blk += 1) {
    const off = blk * 3;
    for (let c = 0; c < 3; c += 1) {
      out[off + c] = r3[0][c] * fLoc[off] + r3[1][c] * fLoc[off + 1] + r3[2][c] * fLoc[off + 2];
    }
  }
  return out;
}

export function toLocal12Ts(uGlob: Float64Array, r3: [Vec3, Vec3, Vec3]): Float64Array {
  const out = new Float64Array(12);
  for (let blk = 0; blk < 4; blk += 1) {
    const off = blk * 3;
    for (let r = 0; r < 3; r += 1) {
      out[off + r] = r3[r][0] * uGlob[off] + r3[r][1] * uGlob[off + 1] + r3[r][2] * uGlob[off + 2];
    }
  }
  return out;
}

/** Inverse-power + deflation eigensolver for compact 3D pipe beam systems (<= 120 free DOFs) to report Cold vs Hot f1/f2. */
export function extractLowestPipeModesTs(
  dofCount: number,
  fixedMask: boolean[],
  kFull: Float64Array,
  mFull: Float64Array,
  numModes: number
): number[] {
  const free: number[] = [];
  for (let d = 0; d < dofCount; d += 1) if (!fixedMask[d]) free.push(d);
  const nf = free.length;
  if (nf === 0 || nf > 120) return [];

  const K = new Float64Array(nf * nf);
  const M = new Float64Array(nf * nf);
  for (let r = 0; r < nf; r += 1) {
    for (let c = 0; c < nf; c += 1) {
      K[r * nf + c] = kFull[free[r] * dofCount + free[c]];
      M[r * nf + c] = mFull[free[r] * dofCount + free[c]];
    }
  }

  const mDot = (a: Float64Array, b: Float64Array): number => {
    let s = 0;
    for (let i = 0; i < nf; i += 1) {
      let mb = 0;
      for (let j = 0; j < nf; j += 1) mb += M[i * nf + j] * b[j];
      s += a[i] * mb;
    }
    return s;
  };
  const matVec = (A: Float64Array, v: Float64Array): Float64Array => {
    const out = new Float64Array(nf);
    for (let i = 0; i < nf; i += 1) {
      let s = 0;
      for (let j = 0; j < nf; j += 1) s += A[i * nf + j] * v[j];
      out[i] = s;
    }
    return out;
  };

  const modesOut: number[] = [];
  const vecs: Float64Array[] = [];
  const kCount = Math.min(numModes, nf);

  for (let m = 0; m < kCount; m += 1) {
    let v: Float64Array = new Float64Array(nf);
    for (let i = 0; i < nf; i += 1) v[i] = Math.sin((i + 1) * (m + 1.37)) + 0.25;
    for (let it = 0; it < 28; it += 1) {
      for (const prev of vecs) {
        const proj = mDot(v, prev);
        for (let i = 0; i < nf; i += 1) v[i] -= proj * prev[i];
      }
      const mv = matVec(M, v);
      const next = solveDenseSymmetricLinear(nf, K, mv);
      for (const prev of vecs) {
        const proj = mDot(next, prev);
        for (let i = 0; i < nf; i += 1) next[i] -= proj * prev[i];
      }
      const nrm = Math.sqrt(Math.max(1e-24, mDot(next, next)));
      for (let i = 0; i < nf; i += 1) next[i] /= nrm;
      v = next;
    }
    const kv = matVec(K, v);
    let rayleigh = 0;
    for (let i = 0; i < nf; i += 1) rayleigh += v[i] * kv[i];
    vecs.push(v);
    modesOut.push(Number((Math.sqrt(Math.max(0, rayleigh)) / (2 * Math.PI)).toFixed(2)));
  }
  return modesOut.sort((a, b) => a - b);
}
