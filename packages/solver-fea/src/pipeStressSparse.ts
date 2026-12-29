import { solveDenseSymmetricLinear } from "./pipeStressMath";

/**
 * Sparse symmetric variable-band (RCM skyline) LDL^T stiffness engine
 * for large piping networks (>180 DOFs), keeping O(N * bw^2) complexity
 * instead of O(N^3) dense elimination while remaining pure zero-dep TypeScript.
 */
export interface PipeSparseMatrix {
  readonly dofCount: number;
  readonly invPerm: Int32Array;
  readonly colTop: Int32Array;
  readonly diagPtr: Int32Array;
  readonly data: Float64Array;
}

/** Computes Reverse Cuthill-McKee node ordering for minimal symmetric skyline bandwidth. */
export function buildRcmNodePerm(nNodes: number, edges: Array<[number, number]>): Int32Array {
  const adj: number[][] = Array.from({ length: nNodes }, () => []);
  for (let i = 0; i < edges.length; i += 1) {
    const a = edges[i][0];
    const b = edges[i][1];
    if (a !== b && !adj[a].includes(b)) adj[a].push(b);
    if (a !== b && !adj[b].includes(a)) adj[b].push(a);
  }
  const visited = new Uint8Array(nNodes);
  const order = new Int32Array(nNodes);
  let cursor = nNodes;
  const nodesByDeg = Array.from({ length: nNodes }, (_, i) => i).sort((a, b) => adj[a].length - adj[b].length);
  for (const start of nodesByDeg) {
    if (visited[start]) continue;
    visited[start] = 1;
    const comp: number[] = [start];
    for (let h = 0; h < comp.length; h += 1) {
      const u = comp[h];
      const nbrs = adj[u].slice().sort((a, b) => adj[a].length - adj[b].length);
      for (const v of nbrs) {
        if (!visited[v]) {
          visited[v] = 1;
          comp.push(v);
        }
      }
    }
    for (let i = 0; i < comp.length; i += 1) {
      cursor -= 1;
      order[cursor] = comp[comp.length - 1 - i];
    }
  }
  // Convert new->old into old->new invPerm
  const invPerm = new Int32Array(nNodes);
  for (let newIdx = 0; newIdx < nNodes; newIdx += 1) invPerm[order[newIdx]] = newIdx;
  return invPerm;
}

export function allocateSkylineMatrix(
  nNodes: number,
  elements: Array<{ startNode: number; endNode: number }>
): PipeSparseMatrix {
  const edges: Array<[number, number]> = elements.map((e) => [e.startNode, e.endNode]);
  const nodeInvPerm = buildRcmNodePerm(nNodes, edges);
  const dofCount = nNodes * 6;
  const invPerm = new Int32Array(dofCount);
  for (let n = 0; n < nNodes; n += 1) {
    const newN = nodeInvPerm[n];
    for (let c = 0; c < 6; c += 1) invPerm[n * 6 + c] = newN * 6 + c;
  }

  const colTop = new Int32Array(dofCount);
  for (let j = 0; j < dofCount; j += 1) colTop[j] = Math.floor(j / 6) * 6;

  for (let i = 0; i < elements.length; i += 1) {
    const na = nodeInvPerm[elements[i].startNode] * 6;
    const nb = nodeInvPerm[elements[i].endNode] * 6;
    const minDof = Math.min(na, nb);
    const hiA = na + 5;
    const hiB = nb + 5;
    for (let c = 0; c < 6; c += 1) {
      if (minDof < colTop[hiA - c]) colTop[hiA - c] = minDof;
      if (minDof < colTop[hiB - c]) colTop[hiB - c] = minDof;
    }
  }

  const diagPtr = new Int32Array(dofCount);
  let total = 0;
  for (let j = 0; j < dofCount; j += 1) {
    total += j - colTop[j] + 1;
    diagPtr[j] = total - 1;
  }
  return { dofCount, invPerm, colTop, diagPtr, data: new Float64Array(total) };
}

export function cloneSkyline(src: PipeSparseMatrix): PipeSparseMatrix {
  return {
    dofCount: src.dofCount,
    invPerm: src.invPerm,
    colTop: src.colTop,
    diagPtr: src.diagPtr,
    data: new Float64Array(src.data),
  };
}

export function addSkylineEntry(m: PipeSparseMatrix, oldI: number, oldJ: number, val: number): void {
  const pi = m.invPerm[oldI];
  const pj = m.invPerm[oldJ];
  if (pi > pj) return; // stored upper triangle only (row <= col)
  const idx = m.diagPtr[pj] - (pj - pi);
  m.data[idx] += val;
}

export function addSkyline12x12(m: PipeSparseMatrix, startNode: number, endNode: number, ke: Float64Array): void {
  const dofs = [
    startNode * 6, startNode * 6 + 1, startNode * 6 + 2, startNode * 6 + 3, startNode * 6 + 4, startNode * 6 + 5,
    endNode * 6, endNode * 6 + 1, endNode * 6 + 2, endNode * 6 + 3, endNode * 6 + 4, endNode * 6 + 5,
  ];
  for (let r = 0; r < 12; r += 1) {
    const pi = m.invPerm[dofs[r]];
    for (let c = 0; c < 12; c += 1) {
      const pj = m.invPerm[dofs[c]];
      if (pi <= pj) {
        const idx = m.diagPtr[pj] - (pj - pi);
        m.data[idx] += ke[r * 12 + c];
      }
    }
  }
}

export function skylineMulVec(m: PipeSparseMatrix, uOld: Float64Array, outOld: Float64Array): void {
  const n = m.dofCount;
  const uPerm = new Float64Array(n);
  const yPerm = new Float64Array(n);
  for (let o = 0; o < n; o += 1) uPerm[m.invPerm[o]] = uOld[o];
  for (let j = 0; j < n; j += 1) {
    const top = m.colTop[j];
    const dp = m.diagPtr[j];
    const uj = uPerm[j];
    let sum = m.data[dp] * uj;
    for (let i = top; i < j; i += 1) {
      const aij = m.data[dp - (j - i)];
      if (aij !== 0) {
        sum += aij * uPerm[i];
        yPerm[i] += aij * uj;
      }
    }
    yPerm[j] += sum;
  }
  for (let o = 0; o < n; o += 1) outOld[o] = yPerm[m.invPerm[o]];
}

export function skylineDiagSum(m: PipeSparseMatrix): number {
  let s = 0;
  for (let j = 0; j < m.dofCount; j += 1) s += m.data[m.diagPtr[j]];
  return s;
}

/** Exact in-place symmetric Skyline LDL^T with Dirichlet fixedMask elimination. */
export function solveSkylineSymmetric(
  m: PipeSparseMatrix,
  fixedMask: ArrayLike<boolean | number>,
  rhsOld: Float64Array
): Float64Array {
  const n = m.dofCount;
  const fixedPerm = new Uint8Array(n);
  const bPerm = new Float64Array(n);
  for (let o = 0; o < n; o += 1) {
    const p = m.invPerm[o];
    fixedPerm[p] = fixedMask[o] ? 1 : 0;
    bPerm[p] = fixedMask[o] ? 0 : rhsOld[o];
  }

  const sky = m.data;
  const colTop = m.colTop;
  const diagPtr = m.diagPtr;

  // Zero fixed rows/cols in upper skyline & set diagonal = 1
  for (let j = 0; j < n; j += 1) {
    const top = colTop[j];
    const dp = diagPtr[j];
    if (fixedPerm[j]) {
      for (let i = top; i < j; i += 1) sky[dp - (j - i)] = 0;
      sky[dp] = 1;
    } else {
      for (let i = top; i < j; i += 1) {
        if (fixedPerm[i]) sky[dp - (j - i)] = 0;
      }
    }
  }

  // Factorize A = U^T * D * U (Crout skyline LDL^T)
  for (let j = 0; j < n; j += 1) {
    const topJ = colTop[j];
    const dpJ = diagPtr[j];
    let diagAcc = 0;
    for (let i = topJ; i < j; i += 1) {
      const topI = colTop[i];
      const dpI = diagPtr[i];
      const kStart = topJ > topI ? topJ : topI;
      let dot = sky[dpJ - (j - i)];
      for (let k = kStart; k < i; k += 1) {
        dot -= sky[dpI - (i - k)] * sky[dpJ - (j - k)];
      }
      sky[dpJ - (j - i)] = dot;
    }
    for (let i = topJ; i < j; i += 1) {
      const dpI = diagPtr[i];
      const uij = sky[dpJ - (j - i)];
      const lij = uij / sky[dpI];
      sky[dpJ - (j - i)] = lij;
      diagAcc += lij * uij;
    }
    let piv = sky[dpJ] - diagAcc;
    if (Math.abs(piv) < 1e-10) piv = piv >= 0 ? 1e-8 : -1e-8;
    sky[dpJ] = piv;
  }

  // Forward substitution: U^T y = b
  const xPerm = bPerm;
  for (let j = 0; j < n; j += 1) {
    const topJ = colTop[j];
    const dpJ = diagPtr[j];
    let s = xPerm[j];
    for (let i = topJ; i < j; i += 1) {
      s -= sky[dpJ - (j - i)] * xPerm[i];
    }
    xPerm[j] = s;
  }
  // Diagonal scaling: D z = y
  for (let j = 0; j < n; j += 1) xPerm[j] /= sky[diagPtr[j]];
  // Back substitution: U x = z
  for (let j = n - 1; j >= 0; j -= 1) {
    const xj = xPerm[j];
    if (xj === 0) continue;
    const topJ = colTop[j];
    const dpJ = diagPtr[j];
    for (let i = topJ; i < j; i += 1) {
      xPerm[i] -= sky[dpJ - (j - i)] * xj;
    }
  }

  const outOld = new Float64Array(n);
  for (let o = 0; o < n; o += 1) outOld[o] = fixedMask[o] ? 0 : xPerm[m.invPerm[o]];
  return outOld;
}

export interface PipeTangentHandle {
  addEntry(r: number, c: number, val: number): void;
  solve(fixedMask: ArrayLike<boolean | number>, rhs: Float64Array): Float64Array;
  denseRaw: Float64Array | null;
}

export interface PipeStiffnessHandle {
  readonly isSparse: boolean;
  add12x12(startNode: number, endNode: number, ke: Float64Array): void;
  diagSum(): number;
  mulVec(u: Float64Array, out: Float64Array): void;
  cloneKt(): PipeTangentHandle;
}

/** Creates dense (<=180 DOFs) or RCM skyline (>180 DOFs) stiffness operators transparently. */
export function createPipeStiffnessHandle(
  nNodes: number,
  elements: Array<{ startNode: number; endNode: number }>
): PipeStiffnessHandle {
  const dofCount = nNodes * 6;
  if (dofCount > 180) {
    const base = allocateSkylineMatrix(nNodes, elements);
    return {
      isSparse: true,
      add12x12: (s, e, ke) => addSkyline12x12(base, s, e, ke),
      diagSum: () => skylineDiagSum(base),
      mulVec: (u, out) => skylineMulVec(base, u, out),
      cloneKt: () => {
        const kt = cloneSkyline(base);
        return {
          denseRaw: null,
          addEntry: (r, c, val) => addSkylineEntry(kt, r, c, val),
          solve: (fixedMask, rhs) => solveSkylineSymmetric(kt, fixedMask, rhs),
        };
      },
    };
  }

  const base = new Float64Array(dofCount * dofCount);
  return {
    isSparse: false,
    add12x12: (s, e, ke) => {
      const d = [s * 6, s * 6 + 1, s * 6 + 2, s * 6 + 3, s * 6 + 4, s * 6 + 5, e * 6, e * 6 + 1, e * 6 + 2, e * 6 + 3, e * 6 + 4, e * 6 + 5];
      for (let i = 0; i < 12; i += 1) for (let j = 0; j < 12; j += 1) base[d[i] * dofCount + d[j]] += ke[i * 12 + j];
    },
    diagSum: () => {
      let s = 0;
      for (let i = 0; i < dofCount; i += 1) s += base[i * dofCount + i];
      return s;
    },
    mulVec: (u, out) => {
      out.fill(0);
      for (let r = 0; r < dofCount; r += 1) {
        let s = 0;
        for (let c = 0; c < dofCount; c += 1) s += base[r * dofCount + c] * u[c];
        out[r] = s;
      }
    },
    cloneKt: () => {
      const kt = new Float64Array(base);
      return {
        denseRaw: kt,
        addEntry: (r, c, val) => { kt[r * dofCount + c] += val; },
        solve: (fixedMask, rhs) => {
          const KSolv = new Float64Array(kt);
          const b = new Float64Array(rhs);
          for (let d = 0; d < dofCount; d += 1) {
            if (!fixedMask[d]) continue;
            for (let k = 0; k < dofCount; k += 1) { KSolv[d * dofCount + k] = 0; KSolv[k * dofCount + d] = 0; }
            KSolv[d * dofCount + d] = 1;
            b[d] = 0;
          }
          return solveDenseSymmetricLinear(dofCount, KSolv, b);
        },
      };
    },
  };
}
