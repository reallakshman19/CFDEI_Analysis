import type {
  NonlinearPipeStressSpec,
  NonlinearPipeSupportSpec,
  PipeFittingKind,
  PipeStressElementSpec,
  Vec3,
} from "@g3d/core-contracts";

export interface ParsedCaesarCiiMetadata {
  rigidElementCount: number;
  reducerCount: number;
  nozzleNodes: Array<{ nodeIndex: number; tag: string; npsHint: string }>;
  thermalScaleCases: number[];
}

/** Extracts all signed integer/floating/Fortran-E/D numbers, including adjacent minus signs. */
export function parseCiiFloats(line: string): number[] {
  const matches = line.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?/g);
  if (!matches) return [];
  const out: number[] = [];
  for (let i = 0; i < matches.length; i += 1) {
    const token = matches[i].replace(/[dD]/, "e");
    const v = Number(token);
    if (Number.isFinite(v)) out.push(v);
  }
  return out;
}

/** Detects multi-line CAESAR II Neutral File format (#$ CONTROL + 15-line #$ ELEMENTS blocks). */
export function isNeutralCiiFormat(lines: string[]): boolean {
  let inElements = false;
  for (let i = 0; i < lines.length; i += 1) {
    const up = lines[i].trim().toUpperCase();
    if (up.startsWith("#$ CONTROL")) return true;
    if (up.startsWith("#$ ELEMENTS")) { inElements = true; continue; }
    if (inElements) {
      if (up.startsWith("#$")) break;
      if (!up) continue;
      const nums = parseCiiFloats(up);
      // 15-line neutral elements always put 6 floats per line across rows 0..7; simplified cards have >=7 per line
      return nums.length === 6 && /[eEdD]/.test(up);
    }
  }
  return false;
}

interface UnitFactors {
  lenToM: number;
  diamToMm: number;
  pressToPa: number;
  stressToPa: number;
  densToKgM3: number;
  stiffToNm: number;
  massToKg: number;
  tempScale: number;
  tAmbient: number;
}

function splitSections(lines: string[]): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let curKey = "";
  let curBuf: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    if (raw.trimStart().startsWith("#$")) {
      if (curKey) sections.set(curKey, curBuf);
      curKey = raw.trim().slice(2).trim().toUpperCase();
      curBuf = [];
    } else if (curKey) {
      curBuf.push(raw);
    }
  }
  if (curKey) sections.set(curKey, curBuf);
  return sections;
}

function decodeUnits(unitLines: string[] | undefined, upperAll: string): UnitFactors {
  if (unitLines && unitLines.length >= 4) {
    const factors = parseCiiFloats(unitLines.slice(0, 4).join(" "));
    if (factors.length >= 16) {
      const f0 = factors[0] || 25.4;
      const f2 = factors[2] || 0.453592;
      const f5 = factors[5] || 6.89476;
      const f6 = factors[6] || 5 / 9;
      const f7 = factors[7] ?? -17.7778;
      const f8 = factors[8] || f5;
      const f10 = factors[10] || 0.02768;
      const f13 = factors[13] || 1.75127;
      const f19 = factors[19] || f0;
      return {
        lenToM: 0.0254 / f0,
        diamToMm: 25.4 / f19,
        pressToPa: 6894.757 / f8,
        stressToPa: 6894.757 / f5,
        densToKgM3: 27679.9 / f10,
        stiffToNm: 175.1268 / f13,
        massToKg: 0.45359237 / f2,
        tempScale: (5 / 9) / f6,
        tAmbient: f7 < -1 ? 21.0 : 70.0,
      };
    }
  }
  const isImp = upperAll.includes("ENGLISH") || upperAll.includes("LB.") || upperAll.includes("PSI");
  return {
    lenToM: isImp ? 0.0254 : 0.001,
    diamToMm: isImp ? 25.4 : 1.0,
    pressToPa: isImp ? 6894.757 : 1000,
    stressToPa: isImp ? 6894.757 : 1000,
    densToKgM3: isImp ? 27679.9 : 1e6,
    stiffToNm: isImp ? 175.1268 : 100,
    massToKg: isImp ? 0.45359237 : 1.0,
    tempScale: isImp ? 5 / 9 : 1.0,
    tAmbient: isImp ? 70.0 : 21.0,
  };
}

interface RawNeutralElem {
  fromId: number;
  toId: number;
  dxyzM: Vec3;
  odMm: number;
  wallMm: number;
  corrAllowMm: number;
  deltaTempC: number;
  t2Scale: number;
  t3Scale: number;
  pressurePa: number;
  fluidDensityKgM3: number;
  compName: string;
  iel: number[];
}

export function decodeNeutralCii(
  lines: string[],
  name: string,
  upperAll: string
): NonlinearPipeStressSpec & { ciiMeta?: ParsedCaesarCiiMetadata } {
  const secs = splitSections(lines);
  const u = decodeUnits(secs.get("UNITS"), upperAll);
  const ctrlNums = parseCiiFloats((secs.get("CONTROL") ?? []).join(" ")).map(Math.round);

  const elLines = secs.get("ELEMENTS") ?? [];
  const numElt = ctrlNums[0] > 0 ? Math.min(ctrlNums[0], Math.floor(elLines.length / 15)) : Math.floor(elLines.length / 15);
  const rawElems: RawNeutralElem[] = [];
  for (let i = 0; i < numElt; i += 1) {
    const b = i * 15;
    const f = parseCiiFloats(elLines.slice(b, b + 9).join(" "));
    if (f.length < 32) continue;
    const fromId = Math.round(f[0]);
    const toId = Math.round(f[1]);
    if (fromId <= 0 || toId <= 0) continue;
    const t1 = f[9] || 0;
    const dT1 = t1 !== 0 ? (t1 - u.tAmbient) * u.tempScale : 0;
    const dT2 = (f[10] || 0) !== 0 && Math.abs(dT1) > 1e-3 ? ((f[10] - u.tAmbient) * u.tempScale) / dT1 : 1;
    const dT3 = (f[11] || 0) !== 0 && Math.abs(dT1) > 1e-3 ? ((f[11] - u.tAmbient) * u.tempScale) / dT1 : 1;
    const rawName = (elLines[b + 9] ?? "").trim().replace(/^\d+\s*/, "");
    const iel = parseCiiFloats(elLines.slice(b + 12, b + 15).join(" ")).map(Math.round);
    rawElems.push({
      fromId, toId,
      dxyzM: [f[2] * u.lenToM, f[3] * u.lenToM, f[4] * u.lenToM],
      odMm: Math.max(5, f[5] * u.diamToMm),
      wallMm: Math.max(0.5, f[6] * u.diamToMm),
      corrAllowMm: Math.max(0, (f[7] || 0) * u.diamToMm),
      deltaTempC: dT1, t2Scale: dT2, t3Scale: dT3,
      pressurePa: Math.max(0, (f[18] || 0) * u.pressToPa),
      fluidDensityKgM3: Math.max(0, (f[31] || 0) * u.densToKgM3),
      compName: rawName, iel,
    });
  }
  if (rawElems.length === 0) {
    throw new Error("CAESAR II .cii file contains no recognizable #$ ELEMENTS records.");
  }

  // Decode auxiliary sections referenced by 1-based IEL pointers
  const bendLines = secs.get("BEND") ?? [];
  const bends: number[] = [];
  for (let i = 0; i + 2 < bendLines.length; i += 3) {
    const bf = parseCiiFloats(bendLines.slice(i, i + 3).join(" "));
    bends.push((bf[0] || 0) * u.lenToM);
  }

  const rigidLines = secs.get("RIGID") ?? [];
  const rigids = rigidLines.map((l) => {
    const rf = parseCiiFloats(l);
    return { massKg: Math.max(0, (rf[0] || 0) * u.massToKg), rType: Math.round(rf[1] || 0) };
  });

  const sifLines = secs.get("SIF&TEES") ?? [];
  const sifMap = new Map<number, number>();
  for (let i = 0; i + 13 < sifLines.length; i += 14) {
    const sf = parseCiiFloats(sifLines[i]);
    if (sf.length >= 2 && sf[0] > 0) sifMap.set(Math.round(sf[0]), Math.round(sf[1]));
  }

  // Allowable stresses (Sc / Sh) from #$ ALLOWBLS (ignore integer material-code entries < 20 MPa)
  const allowLines = secs.get("ALLOWBLS") ?? [];
  const allowValsPa: number[] = [];
  for (let i = 0; i + 27 < allowLines.length; i += 28) {
    const af = parseCiiFloats(allowLines.slice(i, i + 3).join(" "));
    for (let k = 3; k < Math.min(af.length, 15); k += 1) {
      const pa = af[k] * u.stressToPa;
      if (Math.abs(af[k] - 9999.99) > 0.1 && pa >= 20e6 && pa <= 600e6) {
        allowValsPa.push(pa);
      }
    }
  }
  const allowableScPa = allowValsPa.length > 0 ? allowValsPa[0] : 137.9e6;
  const allowableShPa = allowValsPa.length > 1 ? allowValsPa[1] : allowableScPa;

  // Explicit coordinates (#$ COORDS)
  const coordMap = new Map<number, Vec3>();
  const coordLines = secs.get("COORDS") ?? [];
  for (let i = 1; i < coordLines.length; i += 1) {
    const cf = parseCiiFloats(coordLines[i]);
    if (cf.length >= 4) coordMap.set(Math.round(cf[0]), [cf[1] * u.lenToM, cf[2] * u.lenToM, cf[3] * u.lenToM]);
  }

  // Pipe node set and restraints (#$ RESTRANT: 24-line blocks = 6 slots x 4 lines)
  const pipeNodeIds = new Set<number>();
  for (const e of rawElems) { pipeNodeIds.add(e.fromId); pipeNodeIds.add(e.toId); }

  const restLines = secs.get("RESTRANT") ?? [];
  interface RawRest { node: number; code: number; kNm: number; gapM: number; mu: number; cnode: number; dir: Vec3 }
  const rawRests: RawRest[] = [];
  for (let i = 0; i + 23 < restLines.length; i += 24) {
    for (let s = 0; s < 6; s += 1) {
      const b = i + s * 4;
      const rf = parseCiiFloats(restLines[b]);
      if (rf.length < 2 || rf[0] <= 0 || rf[1] <= 0) continue;
      const df = parseCiiFloats(restLines[b + 1]);
      const dl = Math.hypot(df[0] || 0, df[1] || 0, df[2] || 0) || 1;
      rawRests.push({
        node: Math.round(rf[0]),
        code: Math.round(rf[1]),
        kNm: Math.min(1e9, Math.max(1e3, (rf[2] || 0) * u.stiffToNm)),
        gapM: Math.max(0, (rf[3] || 0) * u.diamToMm * 1e-3),
        mu: Math.max(0, Math.min(1.0, rf[4] || 0)),
        cnode: Math.round(rf[5] || 0),
        dir: [(df[0] || 0) / dl, (df[1] || 1) / dl, (df[2] || 0) / dl],
      });
    }
  }

  // Union-Find merge for rigidly anchored node <-> cnode pipe-to-pipe couplings (e.g. 10 <-> 11)
  const parent = new Map<number, number>();
  const findCanon = (id: number): number => {
    let cur = id;
    while (parent.has(cur) && parent.get(cur) !== cur) cur = parent.get(cur)!;
    return cur;
  };
  const tiedIndices = new Set<number>();
  rawRests.forEach((r, idx) => {
    if (r.code === 1 && r.cnode > 0 && pipeNodeIds.has(r.cnode) && pipeNodeIds.has(r.node)) {
      const ra = findCanon(r.node), rb = findCanon(r.cnode);
      if (ra !== rb && !(coordMap.has(ra) && coordMap.has(rb))) {
        const keep = coordMap.has(rb) ? rb : ra;
        const drop = keep === rb ? ra : rb;
        parent.set(drop, keep);
      }
      tiedIndices.add(idx);
    }
  });

  // Build adjacency and resolve 3D node positions across all components via BFS
  const adj = new Map<number, Array<{ next: number; delta: Vec3 }>>();
  const addAdj = (a: number, b: number, d: Vec3) => {
    const arr = adj.get(a);
    if (arr) arr.push({ next: b, delta: d });
    else adj.set(a, [{ next: b, delta: d }]);
  };
  for (const e of rawElems) {
    const ca = findCanon(e.fromId), cb = findCanon(e.toId);
    if (ca === cb) continue;
    addAdj(ca, cb, e.dxyzM);
    addAdj(cb, ca, [-e.dxyzM[0], -e.dxyzM[1], -e.dxyzM[2]]);
  }

  const posMap = new Map<number, Vec3>();
  const nodeIds: number[] = [];
  const nodeIndexMap = new Map<number, number>();
  const ensureNode = (id: number, pos: Vec3) => {
    if (!nodeIndexMap.has(id)) {
      nodeIndexMap.set(id, nodeIds.length);
      nodeIds.push(id);
      posMap.set(id, pos);
    }
  };
  const bfsFrom = (seedId: number, seedPos: Vec3) => {
    ensureNode(seedId, seedPos);
    const q = [seedId];
    for (let h = 0; h < q.length; h += 1) {
      const uId = q[h];
      const up = posMap.get(uId)!;
      for (const edge of adj.get(uId) ?? []) {
        if (!nodeIndexMap.has(edge.next)) {
          ensureNode(edge.next, [up[0] + edge.delta[0], up[1] + edge.delta[1], up[2] + edge.delta[2]]);
          q.push(edge.next);
        }
      }
    }
  };

  for (const [cid, cpos] of coordMap.entries()) {
    const c = findCanon(cid);
    if (!nodeIndexMap.has(c)) bfsFrom(c, cpos);
  }
  for (const e of rawElems) {
    const ca = findCanon(e.fromId);
    if (!nodeIndexMap.has(ca)) bfsFrom(ca, [0, 0, 0]);
  }

  // Convert elements & supports
  const elements: PipeStressElementSpec[] = [];
  const nozzleNodes: Array<{ nodeIndex: number; tag: string; npsHint: string }> = [];
  let rigidCount = 0;
  let reducerCount = 0;

  rawElems.forEach((e, idx) => {
    const len = Math.hypot(e.dxyzM[0], e.dxyzM[1], e.dxyzM[2]);
    const sIdx = nodeIndexMap.get(findCanon(e.fromId));
    const eIdx = nodeIndexMap.get(findCanon(e.toId));
    if (sIdx === undefined || eIdx === undefined || sIdx === eIdx || len <= 1e-6) return;

    const bendIdx = (e.iel[0] || 0) - 1;
    const rigidIdx = (e.iel[1] || 0) - 1;
    const sifIdx = (e.iel[10] || 0) - 1;
    const redIdx = (e.iel[12] || 0) - 1;

    let fittingKind: PipeFittingKind = "straight";
    let bendRadiusM: number | undefined;
    if (bendIdx >= 0 && bends[bendIdx] > 0) {
      fittingKind = "welding_elbow";
      bendRadiusM = bends[bendIdx];
    } else if (sifIdx >= 0) {
      const tType = sifMap.get(e.toId) ?? sifMap.get(e.fromId) ?? 3;
      fittingKind = tType === 1 ? "reinforced_tee" : tType === 2 ? "unreinforced_tee" : tType >= 4 ? "weldolet" : "forged_tee";
    }
    if (rigidIdx >= 0) rigidCount += 1;
    if (redIdx >= 0) reducerCount += 1;
    if (/FLANGE|NOZ|PUMP|EQP/i.test(e.compName)) {
      nozzleNodes.push({ nodeIndex: sIdx, tag: e.compName, npsHint: `${Math.round(e.odMm)}mm` });
    }
    const rigidMassKgM = rigidIdx >= 0 && rigids[rigidIdx] ? Math.min(2500, rigids[rigidIdx].massKg / Math.max(len, 0.05)) : 0;
    elements.push({
      id: `CII-${idx + 1}`,
      startNode: sIdx,
      endNode: eIdx,
      outerDiameterMm: e.odMm,
      wallThicknessMm: e.wallMm,
      corrosionAllowanceMm: e.corrAllowMm,
      fittingKind,
      bendRadiusM,
      pressurePa: e.pressurePa,
      deltaTempC: e.deltaTempC,
      fluidDensityKgM3: e.fluidDensityKgM3,
      insulationMassKgM: rigidMassKgM,
    });
  });

  const supports: NonlinearPipeSupportSpec[] = [];
  rawRests.forEach((r, idx) => {
    if (tiedIndices.has(idx)) return;
    const nIdx = nodeIndexMap.get(findCanon(r.node));
    if (nIdx === undefined) return;
    if (r.code === 1) {
      supports.push({ kind: "anchor", nodeIndex: nIdx });
    } else if (r.code === 14 || (r.code === 13 && r.dir[1] > 0.7)) {
      supports.push({ kind: "rest_y", nodeIndex: nIdx, gapM: r.gapM, frictionMu: r.mu, stiffnessNm: r.kNm });
    } else {
      const gap = r.code >= 36 ? 0 : r.gapM;
      supports.push({ kind: "guide_gap", nodeIndex: nIdx, direction: r.dir, gapM: gap, stiffnessNm: r.kNm });
    }
  });
  if (!supports.some((s) => s.kind === "anchor") && nodeIds.length > 0) {
    supports.unshift({ kind: "anchor", nodeIndex: 0 });
  }

  return {
    name,
    nodesM: nodeIds.map((id) => posMap.get(id)!),
    elements,
    supports,
    youngsModulusPa: 200e9,
    poissonsRatio: 0.3,
    metalDensityKgM3: 7850,
    thermalAlphaPerK: 12e-6,
    allowableScPa,
    allowableShPa,
    cyclicFactorF: 1.0,
    useLiberalAllowable: true,
    numModes: 4,
    ciiMeta: { rigidElementCount: rigidCount, reducerCount, nozzleNodes, thermalScaleCases: [] },
  };
}
