import type {
  B313FittingFactors,
  NonlinearPipeStressResult,
  NonlinearPipeStressSpec,
  PipeElementStressResult,
  PipeFittingKind,
  PipeStressPort,
  PipeSupportReactionResult,
  Vec3,
} from "@g3d/core-contracts";
import { parseCaesarCiiText } from "./caesarCiiParser";
import {
  beamFrameTs,
  computeB313FactorsTs,
  extractLowestPipeModesTs,
  rotate12x12Ts,
  solveDenseSymmetricLinear,
  toGlobal12Ts,
  toLocal12Ts,
} from "./pipeStressMath";
import {makePipeRigidMap} from "./pipeRigidLink";
import {uniformSectionEnvelope} from "./pipeStressSection";
import {validatePipeStressInput} from "./pipeStressInputValidation";
import { ensureRustFeaWasm } from "./wasmSolverWorker";

const G_ACCEL = 9.80665;

/** Exact TypeScript mirror of Rust `solve_nonlinear_pipe_stress` for instant UI interactivity & Vitest V&V. */
export function solveNonlinearPipeStressTs(spec: NonlinearPipeStressSpec): NonlinearPipeStressResult {
  validatePipeStressInput(spec);
  const nNodes = spec.nodesM.length;
  const dofCount = nNodes * 6;
  const eMod = spec.youngsModulusPa;
  const nu = spec.poissonsRatio;
  const gMod = eMod / (2 * (1 + nu));

  const fixedMask = new Array<boolean>(dofCount).fill(false),rigid=makePipeRigidMap(spec);
  for(const n of rigid.slaves)for(let k=0;k<6;k++)fixedMask[n*6+k]=true;
  for (const sup of spec.supports) {
    if (sup.kind === "anchor") {
      for (let d = 0; d < 6; d += 1) fixedMask[sup.nodeIndex * 6 + d] = true;
    }
  }

  const prepared = spec.elements.map((el) => {
    const { r3, len } = beamFrameTs(spec.nodesM[el.startNode], spec.nodesM[el.endNode]);
    const od = (el.outerDiameterMm * 0.001);
    const tNom = (el.wallThicknessMm * 0.001);
    const tEff = (tNom-(el.corrosionAllowanceMm??0)*0.001);
    const ro = 0.5 * od, ri = (ro-tNom), riEff = (ro-tEff);
    const aMetal = Math.PI * (ro * ro - ri * ri);
    const aFluid = Math.PI * ri * ri;
    const iBend = (Math.PI / 4) * (ro ** 4 - ri ** 4);
    const zMod = ((Math.PI / 4) * (ro ** 4 - riEff ** 4)) / ro;
    const jTors = 2 * iBend;

    const factors = computeB313FactorsTs(
      el.fittingKind, el.fittingHeaderOdMm??el.outerDiameterMm, el.fittingHeaderWallMm??el.wallThicknessMm,
      el.bendRadiusM, el.padThicknessMm, el.pressurePa, eMod, el.branchOdMm, el.branchWallMm
    );
    const ei = (eMod * iBend) / factors.flexibilityK;
    const ea = eMod * aMetal, gj = gMod * jTors;
    const mR = ri / ro, m2 = mR * mR, om2 = (1 + m2) ** 2;
    const kappa = Math.max(0.5, Math.min(0.95, (6 * (1 + nu) * om2) / ((7 + 6 * nu) * om2 + (20 + 12 * nu) * m2)));
    const phi = (12 * ei) / Math.max(1e-18, kappa * gMod * aMetal * len * len);
    const den = 1 + phi, l2 = len * len, l3 = l2 * len;

    const kl = new Float64Array(144);
    const setK = (r: number, c: number, v: number) => { kl[r * 12 + c] = v; kl[c * 12 + r] = v; };
    const ka = ea / len, kt = gj / len;
    setK(0, 0, ka); setK(6, 6, ka); setK(0, 6, -ka);
    setK(3, 3, kt); setK(9, 9, kt); setK(3, 9, -kt);
    const c12 = (12 * ei) / (l3 * den), c6 = (6 * ei) / (l2 * den), c4 = ((4 + phi) * ei) / (len * den), c2 = ((2 - phi) * ei) / (len * den);
    setK(1, 1, c12); setK(1, 5, c6); setK(1, 7, -c12); setK(1, 11, c6);
    setK(5, 5, c4); setK(5, 7, -c6); setK(5, 11, c2); setK(7, 7, c12); setK(7, 11, -c6); setK(11, 11, c4);
    setK(2, 2, c12); setK(2, 4, -c6); setK(2, 8, -c12); setK(2, 10, -c6);
    setK(4, 4, c4); setK(4, 8, c6); setK(4, 10, c2); setK(8, 8, c12); setK(8, 10, c6); setK(10, 10, c4);

    const density=el.metalDensityKgM3??spec.metalDensityKgM3,dryMassKg=el.componentDryMassKg??density*aMetal*len,fluidMassKg=el.fluidDensityKgM3*aFluid*len,insulationMassKg=(el.insulationMassKgM??0)*len;
    const totM=dryMassKg+fluidMassKg+insulationMassKg,mPerM=totM/len,cm=totM/420,mt=dryMassKg*jTors/aMetal;
    const ml = new Float64Array(144);
    const setM = (r: number, c: number, v: number) => { ml[r * 12 + c] = v; ml[c * 12 + r] = v; };
    setM(0, 0, totM / 3); setM(6, 6, totM / 3); setM(0, 6, totM / 6);
    setM(3, 3, mt / 3); setM(9, 9, mt / 3); setM(3, 9, mt / 6);
    setM(1, 1, 156 * cm); setM(1, 5, 22 * len * cm); setM(1, 7, 54 * cm); setM(1, 11, -13 * len * cm);
    setM(5, 5, 4 * l2 * cm); setM(5, 7, 13 * len * cm); setM(5, 11, -3 * l2 * cm); setM(7, 7, 156 * cm); setM(7, 11, -22 * len * cm); setM(11, 11, 4 * l2 * cm);
    setM(2, 2, 156 * cm); setM(2, 4, -22 * len * cm); setM(2, 8, 54 * cm); setM(2, 10, 13 * len * cm);
    setM(4, 4, 4 * l2 * cm); setM(4, 8, -13 * len * cm); setM(4, 10, -3 * l2 * cm); setM(8, 8, 156 * cm); setM(8, 10, 22 * len * cm); setM(10, 10, 4 * l2 * cm);

    const wY = -mPerM * G_ACCEL;
    const wx = wY * r3[0][1], wy = wY * r3[1][1], wz = wY * r3[2][1];
    const fGravLoc = Float64Array.from([
      0.5 * wx * len, 0.5 * wy * len, 0.5 * wz * len, 0, -wz * l2 / 12, wy * l2 / 12,
      0.5 * wx * len, 0.5 * wy * len, 0.5 * wz * len, 0, wz * l2 / 12, -wy * l2 / 12,
    ]);
    const fThAx = ea * spec.thermalAlphaPerK * el.deltaTempC;
    const fThermLoc = Float64Array.from([-fThAx, 0, 0, 0, 0, 0, fThAx, 0, 0, 0, 0, 0]);
    const fPAx = el.pressurePa * aFluid * (1 - 2 * nu);
    const fPressLoc = Float64Array.from([-fPAx, 0, 0, 0, 0, 0, fPAx, 0, 0, 0, 0, 0]);

    return {
      el, r3, len, dryMassKg, fluidMassKg, insulationMassKg, aMetal, zMod, od, tEff, factors, kl, fGravLoc, distributedGravity:[wx,wy,wz] as Vec3,
      kg: rotate12x12Ts(kl, r3), mg: rotate12x12Ts(ml, r3),
      fGravG: toGlobal12Ts(fGravLoc, r3), fThermLoc, fThermG: toGlobal12Ts(fThermLoc, r3),
      fPressLoc, fPressG: toGlobal12Ts(fPressLoc, r3),
    };
  });

  const KBase = new Float64Array(dofCount * dofCount);
  const MBase = new Float64Array(dofCount * dofCount);
  const fSus = new Float64Array(dofCount);
  const fOpe = new Float64Array(dofCount);

  for (const pe of prepared) {
    const d = [
      pe.el.startNode * 6, pe.el.startNode * 6 + 1, pe.el.startNode * 6 + 2, pe.el.startNode * 6 + 3, pe.el.startNode * 6 + 4, pe.el.startNode * 6 + 5,
      pe.el.endNode * 6, pe.el.endNode * 6 + 1, pe.el.endNode * 6 + 2, pe.el.endNode * 6 + 3, pe.el.endNode * 6 + 4, pe.el.endNode * 6 + 5,
    ];
    for (let i = 0; i < 12; i += 1) {
      rigid.add(fSus,d[i],pe.fGravG[i]+pe.fPressG[i]);
      rigid.add(fOpe,d[i],pe.fGravG[i]+pe.fPressG[i]+pe.fThermG[i]);
      for(let j=0;j<12;j++)for(const [a,x] of rigid.rows[d[i]])for(const [b,y] of rigid.rows[d[j]]){
        KBase[a*dofCount+b]+=x*y*pe.kg[i*12+j];MBase[a*dofCount+b]+=x*y*pe.mg[i*12+j];
      }
    }
  }
  const fOcc = new Float64Array(fSus);
  if (spec.seismicAccelG) {
    const [gx, gy, gz] = spec.seismicAccelG;
    for (const pe of prepared) {
      const mHalf = (Math.abs(pe.fGravG[1]) + Math.abs(pe.fGravG[7])) * 0.5 / G_ACCEL;
      for (const nid of [pe.el.startNode, pe.el.endNode]) {
        const d0 = nid * 6;
        rigid.add(fOcc,d0,mHalf*gx*G_ACCEL);rigid.add(fOcc,d0+1,mHalf*gy*G_ACCEL);rigid.add(fOcc,d0+2,mHalf*gz*G_ACCEL);
      }
    }
  }
  for (const ofItem of spec.occasionalForces ?? []) {
    const d0 = ofItem.nodeIndex * 6;
    for(let k=0;k<3;k++)rigid.add(fOcc,d0+k,ofItem.forceN[k]);
  }

  let diagSum = 0;
  for (let i = 0; i < dofCount; i += 1) diagSum += KBase[i * dofCount + i];
  const defaultK = Math.max(1e8, Math.min(1e11, (diagSum / Math.max(1, dofCount)) * 20));

  const solveCase = (fExt: Float64Array, seed?: Float64Array) => {
    const u = seed ? new Float64Array(seed) : new Float64Array(dofCount);
    for (let d = 0; d < dofCount; d += 1) if (fixedMask[d]) u[d] = 0;
    let fRefSq = 0;
    for (let d = 0; d < dofCount; d += 1) if (!fixedMask[d]) fRefSq += fExt[d] * fExt[d];
    const fRef = Math.max(1, Math.sqrt(fRefSq));

    let converged = false;
    let lastSups: Array<{ status: string; rx: Vec3; mom: Vec3; fric: number; lifted: boolean }> = [];
    let lastK = new Float64Array(KBase);

    for (let iter = 0; iter < 35; iter += 1) {
      const fInt = new Float64Array(dofCount);
      for (let r = 0; r < dofCount; r += 1) {
        let s = 0;
        for (let c = 0; c < dofCount; c += 1) s += KBase[r * dofCount + c] * u[c];
        fInt[r] = s;
      }
      const Kt = new Float64Array(KBase);
      const sups = spec.supports.map((sup) => {
        if (sup.kind === "anchor") return { status: "ANCHORED", rx: [0, 0, 0] as Vec3, mom: [0, 0, 0] as Vec3, fric: 0, lifted: false };
        if (sup.kind === "rest_y") {
          const d0 = sup.nodeIndex * 6;
          const ky = sup.stiffnessNm ?? defaultK;
          const pen = -Math.max(0, sup.gapM) - u[d0 + 1];
          if (pen > 0) {
            const ny = ky * pen;
            fInt[d0 + 1] -= ny;
            Kt[(d0 + 1) * dofCount + (d0 + 1)] += ky;
            let rx = 0, rz = 0, fric = 0, st = "CLOSED";
            if (sup.frictionMu > 1e-9) {
              const tx = -ky * u[d0], tz = -ky * u[d0 + 2], tn = Math.hypot(tx, tz), tmax = sup.frictionMu * ny;
              if (tn <= tmax) {
                rx = tx; rz = tz; fric = tn; st = "STICK";
                fInt[d0] -= rx; fInt[d0 + 2] -= rz;
                Kt[d0 * dofCount + d0] += ky; Kt[(d0 + 2) * dofCount + (d0 + 2)] += ky;
              } else {
                const sx = tx / tn, sz = tz / tn;
                rx = tmax * sx; rz = tmax * sz; fric = tmax; st = "SLIDING";
                fInt[d0] -= rx; fInt[d0 + 2] -= rz;
                const ct = ky * (tmax / tn);
                Kt[d0 * dofCount + d0] += ct * (1 - sx * sx);
                Kt[(d0 + 2) * dofCount + (d0 + 2)] += ct * (1 - sz * sz);
                Kt[d0 * dofCount + (d0 + 2)] -= ct * sx * sz;
                Kt[(d0 + 2) * dofCount + d0] -= ct * sx * sz;
              }
            }
            return { status: st, rx: [rx, ny, rz] as Vec3, mom: [0, 0, 0] as Vec3, fric, lifted: false };
          }
          return { status: "LIFT_OFF", rx: [0, 0, 0] as Vec3, mom: [0, 0, 0] as Vec3, fric: 0, lifted: true };
        }
        if (sup.kind === "guide_gap") {
          const d0 = sup.nodeIndex * 6;
          const dl = Math.hypot(sup.direction[0], sup.direction[1], sup.direction[2]) || 1;
          const dir: Vec3 = [sup.direction[0] / dl, sup.direction[1] / dl, sup.direction[2] / dl];
          const ud = u[d0] * dir[0] + u[d0 + 1] * dir[1] + u[d0 + 2] * dir[2];
          const ex = ud > sup.gapM ? ud - sup.gapM : ud < -sup.gapM ? ud + sup.gapM : 0;
          if (ex !== 0) {
            const kg = sup.stiffnessNm ?? defaultK;
            const fm = -kg * ex;
            for (let c = 0; c < 3; c += 1) fInt[d0 + c] -= fm * dir[c];
            for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) Kt[(d0 + r) * dofCount + (d0 + c)] += kg * dir[r] * dir[c];
            return { status: "GAP_CLOSED", rx: [fm * dir[0], fm * dir[1], fm * dir[2]] as Vec3, mom: [0, 0, 0] as Vec3, fric: 0, lifted: false };
          }
          return { status: "GAP_OPEN", rx: [0, 0, 0] as Vec3, mom: [0, 0, 0] as Vec3, fric: 0, lifted: false };
        }
        if (sup.kind === "limit_stop") {
          const d0 = sup.nodeIndex * 6;
          const dl = Math.hypot(sup.direction[0], sup.direction[1], sup.direction[2]) || 1;
          const dir: Vec3 = [sup.direction[0] / dl, sup.direction[1] / dl, sup.direction[2] / dl];
          const ud = u[d0] * dir[0] + u[d0 + 1] * dir[1] + u[d0 + 2] * dir[2];
          const ex = ud > sup.posGapM ? ud - sup.posGapM : sup.negGapM !== undefined && ud < -sup.negGapM ? ud + sup.negGapM : 0;
          if (ex !== 0) {
            const ks = sup.stiffnessNm ?? defaultK;
            const fm = -ks * ex;
            for (let c = 0; c < 3; c += 1) fInt[d0 + c] -= fm * dir[c];
            for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) Kt[(d0 + r) * dofCount + (d0 + c)] += ks * dir[r] * dir[c];
            return { status: "STOP_ACTIVE", rx: [fm * dir[0], fm * dir[1], fm * dir[2]] as Vec3, mom: [0, 0, 0] as Vec3, fric: 0, lifted: false };
          }
          return { status: "STOP_OPEN", rx: [0, 0, 0] as Vec3, mom: [0, 0, 0] as Vec3, fric: 0, lifted: false };
        }
        const d0 = sup.nodeIndex * 6;
        const fy = sup.coldLoadN - sup.springRateNm * u[d0 + 1];
        fInt[d0 + 1] -= fy;
        Kt[(d0 + 1) * dofCount + (d0 + 1)] += sup.springRateNm;
        return { status: "SPRING", rx: [0, fy, 0] as Vec3, mom: [0, 0, 0] as Vec3, fric: 0, lifted: false };
      });
      lastSups = sups;
      lastK = Kt;

      const res = new Float64Array(dofCount);
      let rSq = 0;
      for (let d = 0; d < dofCount; d += 1) {
        if (!fixedMask[d]) { res[d] = fExt[d] - fInt[d]; rSq += res[d] * res[d]; }
      }
      if (Math.sqrt(rSq) / fRef <= 1e-6 && iter > 0) { converged = true; break; }

      const KSolv = new Float64Array(Kt);
      for (let d = 0; d < dofCount; d += 1) {
        if (!fixedMask[d]) continue;
        for (let k = 0; k < dofCount; k += 1) { KSolv[d * dofCount + k] = 0; KSolv[k * dofCount + d] = 0; }
        KSolv[d * dofCount + d] = 1;
        res[d] = 0;
      }
      const du = solveDenseSymmetricLinear(dofCount, KSolv, res);
      for (let d = 0; d < dofCount; d += 1) if (!fixedMask[d]) u[d] += du[d];
    }

    // Populate anchor reactions
    spec.supports.forEach((sup, si) => {
      if (sup.kind !== "anchor") return;
      const d0 = sup.nodeIndex * 6;
      const rx: Vec3 = [0, 0, 0]; const mom: Vec3 = [0, 0, 0];
      for (let c = 0; c < 3; c += 1) {
        let ku = 0, km = 0;
        for (let j = 0; j < dofCount; j += 1) { ku += KBase[(d0 + c) * dofCount + j] * u[j]; km += KBase[(d0 + 3 + c) * dofCount + j] * u[j]; }
        rx[c] = ku - fExt[d0 + c]; mom[c] = km - fExt[d0 + 3 + c];
      }
      lastSups[si].rx = rx; lastSups[si].mom = mom;
    });
    return { u, converged, sups: lastSups, Kt: lastK };
  };

  const sus = solveCase(fSus);
  const ope = solveCase(fOpe, sus.u);
  const occ = solveCase(fOcc, sus.u);

  const nModes = spec.numModes ?? 4;
  const coldModesHz = extractLowestPipeModesTs(dofCount, fixedMask, sus.Kt, MBase, nModes);
  const hotOperatingModesHz = extractLowestPipeModesTs(dofCount, fixedMask, ope.Kt, MBase, nModes);

  const elemLocalF = (pe: (typeof prepared)[number], u: Float64Array, th: boolean, pr: boolean): Float64Array => {
    const ug = new Float64Array(12);
    for (let c = 0; c < 6; c += 1) { ug[c]=rigid.value(u,pe.el.startNode*6+c);ug[6+c]=rigid.value(u,pe.el.endNode*6+c); }
    const ul = toLocal12Ts(ug, pe.r3);
    const fl = new Float64Array(12);
    for (let r = 0; r < 12; r += 1) {
      let s = 0;
      for (let c = 0; c < 12; c += 1) s += pe.kl[r * 12 + c] * ul[c];
      // Consistent member end resultants, including distributed self-weight.
      s -= pe.fGravLoc[r];
      if (th) s -= pe.fThermLoc[r];
      if (pr) s -= pe.fPressLoc[r];
      fl[r] = s;
    }
    return fl;
  };

  const scMpa = spec.allowableScPa / 1e6, shMpa = spec.allowableShPa / 1e6;
  const fCyc = spec.cyclicFactorF ?? 1.0, occAllow = 1.33 * shMpa;
  let maxSusR = 0, maxExpR = 0, maxOccR = 0;

  const elementStresses: PipeElementStressResult[] = prepared.map((pe) => {
    const flS = elemLocalF(pe, sus.u, false, true);
    const flO = elemLocalF(pe, ope.u, true, true);
    const flC = elemLocalF(pe, occ.u, false, true);
    const dfE = Float64Array.from(flO, (v, i) => v - flS[i]);

    const ii = pe.factors.sifInPlaneIi, io = pe.factors.sifOutPlaneIo;
    const iiS = Math.max(1, 0.75 * ii), ioS = Math.max(1, 0.75 * io);
    const spMpa = ((pe.el.pressurePa * pe.od) / (4 * pe.tEff)) / 1e6;

    const evalEnd = (fl: Float64Array, off: number, sp: number, isExp: boolean) => {
      const fax = Math.abs(fl[off]), mt = Math.abs(fl[off + 3]), mo = Math.abs(fl[off + 4]), mi = Math.abs(fl[off + 5]);
      const sb = Math.hypot((isExp ? ii : iiS) * mi, (isExp ? io : ioS) * mo) / pe.zMod / 1e6;
      const st = mt / (2 * pe.zMod) / 1e6;
      if (isExp) return Math.hypot(sb, 2 * st);
      return Math.hypot(sp + fax / pe.aMetal / 1e6 + sb, 2 * st);
    };

    const stressEnvelope=(fl:Float64Array)=>{
      const v=uniformSectionEnvelope(fl,pe.distributedGravity,pe.len,iiS,ioS);
      return Math.hypot(spMpa+v.axialN/pe.aMetal/1e6+v.bendingNm/pe.zMod/1e6,v.torsionNm/pe.zMod/1e6);
    };
    const susMpa=stressEnvelope(flS),occMpa=stressEnvelope(flC);
    const expMpa = Math.max(evalEnd(dfE, 0, 0, true), evalEnd(dfE, 6, 0, true));
    const saAllow = fCyc * (1.25 * scMpa + 0.25 * shMpa) + (spec.useLiberalAllowable !== false ? fCyc * Math.max(0, shMpa - susMpa) : 0);

    const rS = susMpa / shMpa, rE = expMpa / saAllow, rO = occMpa / occAllow;
    maxSusR = Math.max(maxSusR, rS); maxExpR = Math.max(maxExpR, rE); maxOccR = Math.max(maxOccR, rO);
    return {
      elementId: pe.el.id, fittingKind: pe.el.fittingKind, flexibilityK: pe.factors.flexibilityK, sifIi: ii, sifIo: io,
      susStressMpa: susMpa, susAllowableMpa: shMpa, susRatio: rS,
      expStressMpa: expMpa, expAllowableMpa: saAllow, expRatio: rE,
      occStressMpa: occMpa, occAllowableMpa: occAllow, occRatio: rO,
    };
  });

  let liftedCnt = 0;
  const supportReactions: PipeSupportReactionResult[] = spec.supports.map((sup, si) => {
    if (ope.sups[si].lifted) liftedCnt += 1;
    const d0 = sup.nodeIndex * 6;
    return {
      supportIndex: si, nodeIndex: sup.nodeIndex, kind: sup.kind,
      susStatus: sus.sups[si].status, opeStatus: ope.sups[si].status,
      susReactionN: sus.sups[si].rx, opeReactionN: ope.sups[si].rx, opeMomentNm: ope.sups[si].mom,
      opeFrictionN: ope.sups[si].fric,
      opeDispMm: [ope.u[d0] * 1000, ope.u[d0 + 1] * 1000, ope.u[d0 + 2] * 1000],
    };
  });

  let maxOpeDispMm = 0;
  const opeDispM: Vec3[] = [];
  for (let n = 0; n < nNodes; n += 1) {
    const v:Vec3=[rigid.value(ope.u,n*6),rigid.value(ope.u,n*6+1),rigid.value(ope.u,n*6+2)];
    maxOpeDispMm = Math.max(maxOpeDispMm, Math.hypot(v[0], v[1], v[2]) * 1000);
    opeDispM.push(v);
  }

  const dryMassKg=prepared.reduce((v,p)=>v+p.dryMassKg,0),fluidMassKg=prepared.reduce((v,p)=>v+p.fluidMassKg,0),insulationMassKg=prepared.reduce((v,p)=>v+p.insulationMassKg,0),totalMassKg=dryMassKg+fluidMassKg+insulationMassKg;
  return {
    massSummary:{dryMassKg,fluidMassKg,insulationMassKg,totalMassKg,weightN:totalMassKg*G_ACCEL},
    dofCount, susConverged: sus.converged, opeConverged: ope.converged, occConverged: occ.converged,
    maxSusRatio: maxSusR, maxExpRatio: maxExpR, maxOccRatio: maxOccR,
    passesB313: sus.converged && ope.converged && occ.converged && [maxSusR,maxExpR,maxOccR].every(Number.isFinite) && maxSusR <= 1 && maxExpR <= 1 && maxOccR <= 1,
    liftedSupportCountOpe: liftedCnt, maxOpeDispMm, coldModesHz, hotOperatingModesHz,
    supportReactions, elementStresses, opeDispM,
  };
}

export class PipeStressClient implements PipeStressPort {
  computeB313Factors(fitting: PipeFittingKind, odMm: number, wallMm: number, bendRadiusM?: number, padMm?: number, pressurePa = 0, eModPa = 200e9): B313FittingFactors {
    return computeB313FactorsTs(fitting, odMm, wallMm, bendRadiusM, padMm, pressurePa, eModPa);
  }
  parseCaesarCii(ciiText: string, name?: string): NonlinearPipeStressSpec {
    return parseCaesarCiiText(ciiText, name);
  }
  solvePipeStressFastTs(spec: NonlinearPipeStressSpec): NonlinearPipeStressResult {
    return solveNonlinearPipeStressTs(spec);
  }
  async solvePipeStressWasm(spec: NonlinearPipeStressSpec): Promise<NonlinearPipeStressResult> {
    validatePipeStressInput(spec);
    const wasm = await ensureRustFeaWasm();
    const raw = wasm.run_nonlinear_pipe_stress_wasm({
      nodes_m: spec.nodesM,
      rigid_links:(spec.rigidLinks??[]).map(x=>({id:x.id,master_node:x.masterNode,slave_node:x.slaveNode})),
      elements: spec.elements.map((e) => ({
        id: e.id, start_node: e.startNode, end_node: e.endNode,
        outer_diameter_mm: e.outerDiameterMm, wall_thickness_mm: e.wallThicknessMm,
        corrosion_allowance_mm: e.corrosionAllowanceMm ?? null, fitting_kind: e.fittingKind,
        bend_radius_m: e.bendRadiusM ?? null, pad_thickness_mm: e.padThicknessMm ?? null,
        branch_od_mm:e.branchOdMm??null,branch_wall_mm:e.branchWallMm??null,
        fitting_header_od_mm:e.fittingHeaderOdMm??null,fitting_header_wall_mm:e.fittingHeaderWallMm??null,
        pressure_pa: e.pressurePa, delta_temp_c: e.deltaTempC,
        fluid_density_kg_m3: e.fluidDensityKgM3, insulation_mass_kg_m: e.insulationMassKgM ?? 0, component_dry_mass_kg:e.componentDryMassKg??null,metal_density_kg_m3:e.metalDensityKgM3??null,
      })),
      supports: spec.supports.map((s) =>
        s.kind === "anchor" ? { kind: "anchor", node_index: s.nodeIndex }
        : s.kind === "rest_y" ? { kind: "rest_y", node_index: s.nodeIndex, gap_m: s.gapM, friction_mu: s.frictionMu, stiffness_n_m: s.stiffnessNm ?? null }
        : s.kind === "guide_gap" ? { kind: "guide_gap", node_index: s.nodeIndex, direction: s.direction, gap_m: s.gapM, stiffness_n_m: s.stiffnessNm ?? null }
        : s.kind === "limit_stop" ? { kind: "limit_stop", node_index: s.nodeIndex, direction: s.direction, pos_gap_m: s.posGapM, neg_gap_m: s.negGapM ?? null, stiffness_n_m: s.stiffnessNm ?? null }
        : { kind: "spring_hanger", node_index: s.nodeIndex, cold_load_n: s.coldLoadN, spring_rate_n_m: s.springRateNm }
      ),
      occasional_forces: (spec.occasionalForces ?? []).map((f) => ({ node_index: f.nodeIndex, force_n: f.forceN })),
      youngs_modulus_pa: spec.youngsModulusPa, poissons_ratio: spec.poissonsRatio,
      metal_density_kg_m3: spec.metalDensityKgM3, thermal_alpha_per_k: spec.thermalAlphaPerK,
      allowable_sc_pa: spec.allowableScPa, allowable_sh_pa: spec.allowableShPa,
      cyclic_factor_f: spec.cyclicFactorF ?? 1.0, use_liberal_allowable: spec.useLiberalAllowable !== false,
      num_modes: spec.numModes ?? 4, seismic_accel_g: spec.seismicAccelG ?? null, extra_thermal_scale_cases: spec.extraThermalScaleCases ?? null,
    });
    return {
      massSummary:raw.mass_summary?{dryMassKg:raw.mass_summary.dry_mass_kg,fluidMassKg:raw.mass_summary.fluid_mass_kg,insulationMassKg:raw.mass_summary.insulation_mass_kg,totalMassKg:raw.mass_summary.total_mass_kg,weightN:raw.mass_summary.weight_n}:undefined,
      dofCount: raw.dof_count, susConverged: Boolean(raw.sus_converged), opeConverged: Boolean(raw.ope_converged),
      occConverged: Boolean(raw.occ_converged), maxSusRatio: raw.max_sus_ratio, maxExpRatio: raw.max_exp_ratio,
      maxOccRatio: raw.max_occ_ratio, passesB313: Boolean(raw.passes_b313),
      liftedSupportCountOpe: raw.lifted_support_count_ope, maxOpeDispMm: raw.max_ope_disp_mm,
      coldModesHz: raw.cold_modes_hz ?? [], hotOperatingModesHz: raw.hot_operating_modes_hz ?? [],
      supportReactions: (raw.support_reactions ?? []).map((r: Record<string, unknown>) => ({
        supportIndex: r.support_index as number, nodeIndex: r.node_index as number, kind: r.kind as string,
        susStatus: r.sus_status as string, opeStatus: r.ope_status as string,
        susReactionN: r.sus_reaction_n as Vec3, opeReactionN: r.ope_reaction_n as Vec3, opeMomentNm: (r.ope_moment_nm ?? [0, 0, 0]) as Vec3,
        opeFrictionN: r.ope_friction_n as number, opeDispMm: r.ope_disp_mm as Vec3,
      })),
      elementStresses: (raw.element_stresses ?? []).map((e: Record<string, unknown>) => ({
        elementId: e.element_id as string, fittingKind: e.fitting_kind as PipeFittingKind,
        flexibilityK: e.flexibility_k as number, sifIi: e.sif_ii as number, sifIo: e.sif_io as number,
        susStressMpa: e.sus_stress_mpa as number, susAllowableMpa: e.sus_allowable_mpa as number, susRatio: e.sus_ratio as number,
        expStressMpa: e.exp_stress_mpa as number, expAllowableMpa: e.exp_allowable_mpa as number, expRatio: e.exp_ratio as number,
        occStressMpa: e.occ_stress_mpa as number, occAllowableMpa: e.occ_allowable_mpa as number, occRatio: e.occ_ratio as number,
      })),
      opeDispM: raw.ope_disp_m ?? [],
    };
  }
}
