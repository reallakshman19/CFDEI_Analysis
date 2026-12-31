import type {
  B313FittingFactors,
  NonlinearPipeStressResult,
  NonlinearPipeStressSpec,
  PipeElementStressResult,
  PipeFittingKind,
  PipeStressPort, PipeStressHistoryStep, PipeStressCaseResult,PipeStressKinematicLinkLoad,
  PipeSupportReactionResult,
  Vec3,
} from "@g3d/core-contracts";
import { recoverCaseEquilibrium,recoverAnchorReactions } from "./pipeStressCaseEquilibrium";
import {supportRigidGroups,assertSupportRigidModeRank,frictionTangentDirections,type ActiveSupportDirection} from "./pipeStressRigidModeRank";
import { preparePipeJunction } from "./pipeStressJunction";
import { createRigidProjection,rigidExpand,rigidProjectForce,rigidProjectDense,rigidBodyLoad,recoverRigidBodyPortWrenches } from "./pipeStressRigidProjection";
import {nominalUniformBeamPeak,nominalTaperBeamPeak} from "./pipeStressNominalReference";
import { preparePhysicalTaper,physicalTaperSections } from "./pipeStressPhysicalTaper";
import { preparePhysicalArc, physicalArcSectionWrenches } from "./pipeStressPhysicalArc";
import { advancePipePath, frictionReturn, type Slip2 } from "./pipeStressContactHistory";
import { validatePipeStressSpec } from "./pipeStressValidation";
import { parseCaesarCiiText } from "./caesarCiiParser";
import {
  beamFrameTs,
  computeB313FactorsTs,
  extractLowestPipeModesTs,
  rotate12x12Ts,
  solveDenseSymmetricLinear,solveDenseEquilibrated,
  toGlobal12Ts,
  toLocal12Ts,
} from "./pipeStressMath";
import { solvePipeExactNormalCase } from "./pipeStressExactNormalCase";
import { solvePipeStressWasmCandidate } from "./pipeStressWasmCandidate";

const G_ACCEL = 9.80665;

/** Exact TypeScript mirror of Rust `solve_nonlinear_pipe_stress` for instant UI interactivity & Vitest V&V. */
export function solveNonlinearPipeStressTs(spec: NonlinearPipeStressSpec): NonlinearPipeStressResult {
  if(spec.referenceCase?.precisionMethod==="DOUBLE_DOUBLE_SPARSE_REFERENCE")throw Error("Exact source high-precision reference requires the Rust WASM worker; no lower-precision fallback.");
  validatePipeStressSpec(spec);
  const nNodes = spec.nodesM.length;
  if (nNodes > 60) throw new Error("Pipe stress HOLD: dense TS diagnostic restricted to 60 nodes; use qualified sparse candidate.");
  const dofCount = nNodes * 6;

  const fixedMask = new Array<boolean>(dofCount).fill(false);
  for (const sup of spec.supports) {
    if (sup.kind === "anchor") {
      for (let d = 0; d < 6; d += 1) fixedMask[sup.nodeIndex * 6 + d] = true;
    }
  }

  const rigid=spec.rigidBodies?.length?createRigidProjection(spec.nodesM,spec.rigidBodies,spec.supports.filter(s=>s.kind==="anchor").map(s=>s.nodeIndex)):null;
  const solveFixed=rigid?.fixed??fixedMask;
  const stabilityProfile=spec.supportStabilityProfile==="ACTIVE_RIGID_MODE_RANK",unanchoredGroups=stabilityProfile?supportRigidGroups(spec):[],useBoundaryTangent=stabilityProfile;
  const prepared = spec.elements.map((el) => {
    const mat=spec.mechanicalReferenceMaterialByElement?.[el.id]??spec.materialByElement?.[el.id]??spec;const ancillary=spec.materialByElement?.[el.id]??spec,alpha=ancillary.thermalAlphaPerK??0;
    const eMod=mat.youngsModulusPa,nu=mat.poissonsRatio,gMod=eMod/(2*(1+nu));
    const { r3, len } = beamFrameTs(spec.nodesM[el.startNode], spec.nodesM[el.endNode]);
    const od = el.outerDiameterMm * 0.001;
    const tNom = el.wallThicknessMm * 0.001;
    const tEff = tNom - (el.corrosionAllowanceMm ?? 0) * 0.001;
    const ro = 0.5 * od, ri = ro - tNom, riEff = ro - tEff;
    const aMetal = Math.PI * (ro * ro - ri * ri);
    const aFluid = Math.PI * ri * ri;
    const iBend = (Math.PI / 4) * (ro ** 4 - ri ** 4);
    const zMod = ((Math.PI / 4) * (ro ** 4 - riEff ** 4)) / ro;
    const jTors = 2 * iBend;

    let factors = computeB313FactorsTs(
      el.fittingKind, el.outerDiameterMm, el.wallThicknessMm,
      el.bendRadiusM, el.padThicknessMm, el.pressurePa, eMod, el.branchOdMm, el.branchWallMm
    );
    if(el.physicalArc) factors={...factors,flexibilityK:Math.max(el.physicalArc.inPlaneFlexibility,el.physicalArc.outOfPlaneFlexibility),sifInPlaneIi:el.physicalArc.sifInPlane,sifOutPlaneIo:el.physicalArc.sifOutOfPlane};
    if(el.physicalTaper) factors={...factors,flexibilityK:1,sifInPlaneIi:el.physicalTaper.sifInPlane,sifOutPlaneIo:el.physicalTaper.sifOutOfPlane};
    const ei = (eMod * iBend) / factors.flexibilityK;
    const ea = eMod * aMetal, gj = gMod * jTors;
    const mR = ri / ro, m2 = mR * mR, om2 = (1 + m2) ** 2;
    const kappa = Math.max(0.5, Math.min(0.95, (6 * (1 + nu) * om2) / ((7 + 6 * nu) * om2 + (20 + 12 * nu) * m2)));
    const phi = spec.referenceCase?.beamTheory==="EULER_BERNOULLI_SOURCE_REFERENCE"?0:(12 * ei) / Math.max(1e-18, kappa * gMod * aMetal * len * len);
    const den = 1 + phi, l2 = len * len, l3 = l2 * len;

    let kl:Float64Array = new Float64Array(144);
    const setK = (r: number, c: number, v: number) => { kl[r * 12 + c] = v; kl[c * 12 + r] = v; };
    const ka = ea / len, kt = gj / len;
    setK(0, 0, ka); setK(6, 6, ka); setK(0, 6, -ka);
    setK(3, 3, kt); setK(9, 9, kt); setK(3, 9, -kt);
    const c12 = (12 * ei) / (l3 * den), c6 = (6 * ei) / (l2 * den), c4 = ((4 + phi) * ei) / (len * den), c2 = ((2 - phi) * ei) / (len * den);
    setK(1, 1, c12); setK(1, 5, c6); setK(1, 7, -c12); setK(1, 11, c6);
    setK(5, 5, c4); setK(5, 7, -c6); setK(5, 11, c2); setK(7, 7, c12); setK(7, 11, -c6); setK(11, 11, c4);
    setK(2, 2, c12); setK(2, 4, -c6); setK(2, 8, -c12); setK(2, 10, -c6);
    setK(4, 4, c4); setK(4, 8, c6); setK(4, 10, c2); setK(8, 8, c12); setK(8, 10, c6); setK(10, 10, c4);

    const mPerM = (mat.metalDensityKgM3 * aMetal + el.fluidDensityKgM3 * aFluid + Math.max(0, el.insulationMassKgM ?? 0))*(el.sourceChord?el.sourceChord.physicalLengthM/len:1);
    const totM = mPerM * len, cm = totM / 420, mt = mat.metalDensityKgM3 * jTors * (el.sourceChord?.physicalLengthM??len);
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
    let fGravLoc:Float64Array = Float64Array.from([
      0.5 * wx * len, 0.5 * wy * len, 0.5 * wz * len, 0, -wz * l2 / 12, wy * l2 / 12,
      0.5 * wx * len, 0.5 * wy * len, 0.5 * wz * len, 0, wz * l2 / 12, -wy * l2 / 12,
    ]);
    const fThAx = ea * alpha * el.deltaTempC;
    let fThermLoc:Float64Array = Float64Array.from([-fThAx, 0, 0, 0, 0, 0, fThAx, 0, 0, 0, 0, 0]);
    const fPAx = el.pressurePa * aFluid * (1 - 2 * nu);
    let fPressLoc:Float64Array = Float64Array.from([-fPAx, 0, 0, 0, 0, 0, fPAx, 0, 0, 0, 0, 0]);

    const taper=el.physicalTaper?preparePhysicalTaper(spec.nodesM[el.startNode],spec.nodesM[el.endNode],el.physicalTaper,od,tNom,eMod,gMod,mat.metalDensityKgM3,el.fluidDensityKgM3,el.insulationMassKgM??0,alpha*el.deltaTempC,r3):null;
    const physical=taper??(el.physicalArc?preparePhysicalArc(spec.nodesM[el.startNode],spec.nodesM[el.endNode],el.physicalArc,od,tNom,eMod,gMod,[0,wY,0],alpha*el.deltaTempC,fPAx/ea,r3):null);
    if(physical){kl=physical.kl;fGravLoc=physical.gravity;fThermLoc=physical.thermal;fPressLoc=physical.pressure;}
    return {
      el, mat:ancillary, r3, len, aMetal, zMod, od, tEff, factors, kl, physical,taper, tNom, gravity:[0,wY,0] as Vec3,
      kg: physical?.kg??rotate12x12Ts(kl, r3), mg: rotate12x12Ts(ml, r3),
      fGravLoc, fGravG: toGlobal12Ts(fGravLoc, r3), fThermLoc, fThermG: toGlobal12Ts(fThermLoc, r3),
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
      fSus[d[i]] += pe.fGravG[i] + pe.fPressG[i];
      fOpe[d[i]] += pe.fGravG[i] + pe.fPressG[i] + pe.fThermG[i];
      for (let j = 0; j < 12; j += 1) {
        KBase[d[i] * dofCount + d[j]] += pe.kg[i * 12 + j];
        MBase[d[i] * dofCount + d[j]] += pe.mg[i * 12 + j];
      }
    }
  }
  const joints=(spec.junctions??[]).map(j=>preparePipeJunction(j,spec.nodesM));
  for(const j of joints)for(let p=0;p<12;p++)for(let q=0;q<12;q++)KBase[j.dofs[p]*dofCount+j.dofs[q]]+=j.kg[p*12+q];
  for(const b of spec.rigidBodies??[]){
    const w=rigidBodyLoad(b,spec.nodesM,[0,-G_ACCEL,0]);
    for(let j=0;j<3;j++){fSus[6*b.startNode+j]+=w.forceN[j];fOpe[6*b.startNode+j]+=w.forceN[j];fSus[6*b.startNode+j+3]+=w.momentNm[j];fOpe[6*b.startNode+j+3]+=w.momentNm[j];}
  }
  const fOcc = new Float64Array(fSus);
  if (spec.seismicAccelG) {
    const [gx, gy, gz] = spec.seismicAccelG;
    for (const pe of prepared) {
      const mHalf = (Math.abs(pe.fGravG[1]) + Math.abs(pe.fGravG[7])) * 0.5 / G_ACCEL;
      for (const nid of [pe.el.startNode, pe.el.endNode]) {
        const d0 = nid * 6;
        fOcc[d0] += mHalf * gx * G_ACCEL; fOcc[d0 + 1] += mHalf * gy * G_ACCEL; fOcc[d0 + 2] += mHalf * gz * G_ACCEL;
      }
    }
  }
  for (const ofItem of spec.occasionalForces ?? []) {
    const d0 = ofItem.nodeIndex * 6;
    fOcc[d0] += ofItem.forceN[0]; fOcc[d0 + 1] += ofItem.forceN[1]; fOcc[d0 + 2] += ofItem.forceN[2];
  }

  let diagSum = 0;
  for (let i = 0; i < dofCount; i += 1) diagSum += KBase[i * dofCount + i];
  const defaultK = Math.max(1e8, Math.min(1e11, (diagSum / Math.max(1, dofCount)) * 20));

  const solveCase = (fExt: Float64Array, seed?: { u: Float64Array; slip: Slip2[];sups?:Array<{status:string;rx:Vec3;mom:Vec3;fric:number;lifted:boolean}> },fraction=1) => {
    if(spec.supportStabilityProfile==="EXACT_NORMAL_REFERENCE")return solvePipeExactNormalCase(spec,KBase,fExt,seed,fraction);
    const u = seed ? new Float64Array(seed.u) : new Float64Array(dofCount);
    const committedSlip: Slip2[] = seed?.slip.map(s=>[...s]) ?? spec.supports.map(()=>[0,0]);
    let lastSlip=committedSlip.map(s=>[...s] as Slip2), residual=Infinity, iterations=0;
    for (let d = 0; d < dofCount; d += 1) if (fixedMask[d]) u[d] = 0;
    const refs=[0,0], projectedExternal=rigid?rigidProjectForce(rigid,fExt):fExt;
    for (let d = 0; d < dofCount; d += 1) if (!solveFixed[d]) refs[d%6>=3?1:0] += projectedExternal[d] * projectedExternal[d];
    const forceRef=Math.max(1,Math.sqrt(refs[0])), momentRef=Math.max(1,Math.sqrt(refs[1]));

    let converged = false;
    let lastSups: Array<{ status: string; rx: Vec3; mom: Vec3; fric: number; lifted: boolean }> = [];
    let lastK = new Float64Array(KBase);

    for (let iter = 0; iter < 35; iter += 1) {
      iterations=iter+1; const trialSlip=committedSlip.map(s=>[...s] as Slip2);
      const fInt = new Float64Array(dofCount);
      for (let r = 0; r < dofCount; r += 1) {
        let s = 0;
        for (let c = 0; c < dofCount; c += 1) s += KBase[r * dofCount + c] * u[c];
        fInt[r] = s;
      }
      const Kt = new Float64Array(KBase);
      const trialRows:ActiveSupportDirection[]=[],strictRows:ActiveSupportDirection[]=[];
      const supportRank=(nodeIndex:number,direction:Vec3,strict:boolean)=>{if(unanchoredGroups.length){trialRows.push({nodeIndex,direction});if(strict)strictRows.push({nodeIndex,direction});}};
      const sups = spec.supports.map((sup,si) => {
        if (sup.kind === "anchor") return { status: "ANCHORED", rx: [0, 0, 0] as Vec3, mom: [0, 0, 0] as Vec3, fric: 0, lifted: false };
        if (sup.kind === "rest_y") {
          const d0 = sup.nodeIndex * 6;
          const ky = sup.stiffnessNm ?? defaultK;
          const pen = -Math.max(0, sup.gapM) - u[d0 + 1];
          if (pen > 0 || useBoundaryTangent&&pen===0) {
            const ny = ky * Math.max(0,pen);
            supportRank(sup.nodeIndex,[0,1,0],ny>0);
            fInt[d0 + 1] -= ny;
            Kt[(d0 + 1) * dofCount + (d0 + 1)] += ky;
            const tr=frictionReturn([u[d0],u[d0+2]],committedSlip[si],ky,ny,sup.frictionMu);
            trialSlip[si]=tr.slip;
            const [rx,rz]=tr.reaction, [a,b,c]=tr.tangent;
            for(const dir of frictionTangentDirections(tr.tangent))supportRank(sup.nodeIndex,dir,ny>0);
            fInt[d0]-=rx; fInt[d0+2]-=rz;
            Kt[d0*dofCount+d0]+=a; Kt[(d0+2)*dofCount+d0+2]+=b;
            Kt[d0*dofCount+d0+2]+=c; Kt[(d0+2)*dofCount+d0]+=c;
            return { status: ny<=0?"TOUCHING":sup.frictionMu>0?(tr.sliding?"SLIDING":"STICK"):"CLOSED", rx:[rx,ny,rz] as Vec3, mom:[0,0,0] as Vec3,fric:Math.hypot(rx,rz),lifted:false };
          }
          trialSlip[si]=[u[d0],u[d0+2]];
          return { status: "LIFT_OFF", rx: [0, 0, 0] as Vec3, mom: [0, 0, 0] as Vec3, fric: 0, lifted: true };
        }
        if (sup.kind === "guide_gap") {
          const d0 = sup.nodeIndex * 6;
          const dl = Math.hypot(sup.direction[0], sup.direction[1], sup.direction[2]) || 1;
          const dir: Vec3 = [sup.direction[0] / dl, sup.direction[1] / dl, sup.direction[2] / dl];
          const ud = u[d0] * dir[0] + u[d0 + 1] * dir[1] + u[d0 + 2] * dir[2];
          const ex = ud > sup.gapM ? ud - sup.gapM : ud < -sup.gapM ? ud + sup.gapM : 0;
          if (ex !== 0 || useBoundaryTangent&&(sup.gapM===0||Math.abs(ud)===sup.gapM)) {
            supportRank(sup.nodeIndex,dir,ex!==0||sup.gapM===0);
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
          const bilateralZero=sup.posGapM===0&&sup.negGapM===0;
          if (ex !== 0 || useBoundaryTangent&&(bilateralZero||ud===sup.posGapM||sup.negGapM!==undefined&&ud===-sup.negGapM)) {
            supportRank(sup.nodeIndex,dir,ex!==0||bilateralZero);
            const ks = sup.stiffnessNm ?? defaultK;
            const fm = -ks * ex;
            for (let c = 0; c < 3; c += 1) fInt[d0 + c] -= fm * dir[c];
            for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) Kt[(d0 + r) * dofCount + (d0 + c)] += ks * dir[r] * dir[c];
            return { status: "STOP_ACTIVE", rx: [fm * dir[0], fm * dir[1], fm * dir[2]] as Vec3, mom: [0, 0, 0] as Vec3, fric: 0, lifted: false };
          }
          return { status: "STOP_OPEN", rx: [0, 0, 0] as Vec3, mom: [0, 0, 0] as Vec3, fric: 0, lifted: false };
        }
        if(sup.kind!=="spring_hanger")throw Error("Exact support requires exact normal reference path");
        const d0 = sup.nodeIndex * 6;
        if(sup.springRateNm>0)supportRank(sup.nodeIndex,[0,1,0],true);
        const fy = sup.coldLoadN - sup.springRateNm * u[d0 + 1];
        fInt[d0 + 1] -= fy;
        Kt[(d0 + 1) * dofCount + (d0 + 1)] += sup.springRateNm;
        return { status: "SPRING", rx: [0, fy, 0] as Vec3, mom: [0, 0, 0] as Vec3, fric: 0, lifted: false };
      });
      lastSups = sups; lastSlip=trialSlip;
      lastK = Kt;

      const rawRes=Float64Array.from(fExt,(v,d)=>v-fInt[d]);
      const res=rigid?rigidProjectForce(rigid,rawRes):rawRes;
      const rSq=[0,0];
      for (let d = 0; d < dofCount; d += 1) {
        if (!solveFixed[d]) { rSq[d%6>=3?1:0] += res[d] * res[d]; }
      }
      residual=Math.max(Math.sqrt(rSq[0])/forceRef,Math.sqrt(rSq[1])/momentRef);
      if (residual <= 1e-6 && iter > 0) {assertSupportRigidModeRank(spec.nodesM,unanchoredGroups,strictRows,"accepted");converged = true; break; }
      assertSupportRigidModeRank(spec.nodesM,unanchoredGroups,trialRows,"trial");

      const KSolv = rigid?rigidProjectDense(rigid,Kt):new Float64Array(Kt);
      for (let d = 0; d < dofCount; d += 1) {
        if (!solveFixed[d]) continue;
        for (let k = 0; k < dofCount; k += 1) { KSolv[d * dofCount + k] = 0; KSolv[k * dofCount + d] = 0; }
        KSolv[d * dofCount + d] = 1;
        res[d] = 0;
      }
      const dq = stabilityProfile?solveDenseEquilibrated(dofCount,KSolv,res):solveDenseSymmetricLinear(dofCount,KSolv,res);
      const du=rigid?rigidExpand(rigid,dq):dq;
      for (let d = 0; d < dofCount; d += 1) if (!fixedMask[d]) u[d] += du[d];
    }

    recoverAnchorReactions(spec.supports,lastSups,KBase,u,fExt,rigid);
    return { u, converged, sups: lastSups, Kt: lastK, slip:lastSlip, residual, iterations,kinematicLinkLoads:[] as PipeStressKinematicLinkLoad[] };
  };

  const caseHistory: PipeStressHistoryStep[]=[];
  const history=spec.supports.some(s=>(s.kind==="rest_y"||s.kind==="normal_constraint")&&s.frictionMu>0);
  const sus = advancePipePath(spec.referenceCase?.id??"SUS",new Float64Array(dofCount),fSus,undefined,history,solveCase,caseHistory,spec.referenceCase?.loadFractions);
  const ope = spec.referenceCase?sus:advancePipePath("OPE",fSus,fOpe,sus,history,solveCase,caseHistory);
  const occ = spec.referenceCase?sus:advancePipePath("OCC",fSus,fOcc,sus,history,solveCase,caseHistory);
  if (!sus.converged || !ope.converged || !occ.converged) throw new Error(`Pipe stress HOLD: SUS=${sus.converged}, OPE=${ope.converged}, OCC=${occ.converged}; no accepted physical results.`);

  const extra = (spec.extraThermalScaleCases ?? []).map(sc => {
    const f = Float64Array.from(fSus, (v, d) => v + sc * (fOpe[d] - v));
    const sol = advancePipePath(`THERMAL_${sc}`,fSus,f,sus,history,solveCase,caseHistory);
    if (!sol.converged) throw new Error(`Pipe stress HOLD: thermal scale ${sc} did not converge.`);
    return { sc, u: sol.u, sol, f };
  });
  const nModes = spec.numModes ?? 4;
  const modalHeld=stabilityProfile||!!spec.referenceCase||!!rigid||joints.length>0||prepared.some(p=>p.physical!==null);
  const coldModesHz = modalHeld?[]:extractLowestPipeModesTs(dofCount, fixedMask, sus.Kt, MBase, nModes);
  const hotOperatingModesHz = modalHeld?[]:extractLowestPipeModesTs(dofCount, fixedMask, ope.Kt, MBase, nModes);

  const elemLocalF = (pe: (typeof prepared)[number], u: Float64Array, th: boolean, pr: boolean): Float64Array => {
    const ug = new Float64Array(12);
    for (let c = 0; c < 6; c += 1) { ug[c] = u[pe.el.startNode * 6 + c]; ug[6 + c] = u[pe.el.endNode * 6 + c]; }
    const ul = toLocal12Ts(ug, pe.r3);
    const fl = new Float64Array(12);
    for (let r = 0; r < 12; r += 1) {
      let s = -pe.fGravLoc[r];
      for (let c = 0; c < 12; c += 1) s += pe.kl[r * 12 + c] * ul[c];
      if (th) s -= pe.fThermLoc[r];
      if (pr) s -= pe.fPressLoc[r];
      fl[r] = s;
    }
    return fl;
  };

  const caseResult = (caseId:string, state:ReturnType<typeof solveCase>, f:Float64Array, thermalScale:number):PipeStressCaseResult=>{
    const supportReactions=state.sups.map((r,i)=>({supportIndex:i,nodeIndex:spec.supports[i].nodeIndex,status:r.status,forceN:r.rx,momentNm:r.mom}));
    const equilibrium=recoverCaseEquilibrium(caseId,spec.nodesM,f,supportReactions);
    const rigidBodyPortLoads=rigid?(()=>{
      const raw=Float64Array.from(f,(v,d)=>-v+state.u.reduce((a,x,j)=>a+KBase[d*dofCount+j]*x,0));
      supportReactions.forEach(q=>{for(let j=0;j<3;j++){raw[6*q.nodeIndex+j]-=q.forceN[j];raw[6*q.nodeIndex+j+3]-=q.momentNm[j];}});
      for(const l of state.kinematicLinkLoads)for(const [idx,w] of [[l.startNode,l.start],[l.endNode,l.end]] as const)for(let j=0;j<3;j++){raw[6*idx+j]-=w.forceN[j];raw[6*idx+j+3]-=w.momentNm[j];}
      return recoverRigidBodyPortWrenches(spec.nodesM,spec.rigidBodies!,raw);
    })():[];
    return {caseId,rigidBodyPortLoads,...(state.kinematicLinkLoads.length?{kinematicLinkLoads:state.kinematicLinkLoads}:{}),junctionResults:joints.map(j=>j.recover(state.u)),nodeDofs:spec.nodesM.map((_,i)=>Array.from(state.u.slice(i*6,i*6+6))),supportReactions,
      memberEndForces:prepared.map(pe=>{const v=elemLocalF(pe,state.u,false,true);for(let k=0;k<12;k++)v[k]-=thermalScale*pe.fThermLoc[k];return {elementId:pe.el.id,localEndForces:Array.from(v)};}),
      equilibrium};
  };
  const caseResults=spec.referenceCase?[caseResult(spec.referenceCase.id,sus,fSus,0)]:[caseResult("SUS",sus,fSus,0),caseResult("OPE",ope,fOpe,1),caseResult("OCC",occ,fOcc,0),
    ...extra.map(e=>caseResult(`THERMAL_${e.sc}`,e.sol,e.f,e.sc))];

  const fCyc = Math.max(0.1, Math.min(1.2, spec.cyclicFactorF ?? 1.0));
  let maxSusR = 0, maxExpR = 0, maxOccR = 0;

  const elementStresses: PipeElementStressResult[] = prepared.map((pe) => {
    const scMpa=(pe.mat.allowableScPa??0)/1e6,shMpa=(pe.mat.allowableShPa??0)/1e6,occAllow=1.33*shMpa;
    const flS = elemLocalF(pe, sus.u, false, true);
    const flO = elemLocalF(pe, ope.u, true, true);
    const flC = elemLocalF(pe, occ.u, false, true);
    const dfE = Float64Array.from(flO, (v, i) => v - flS[i]);

    const ii = pe.factors.sifInPlaneIi, io = pe.factors.sifOutPlaneIo;
    const iiS = Math.max(1, 0.75 * ii), ioS = Math.max(1, 0.75 * io);
    const spMpa = ((pe.el.pressurePa * pe.od) / (4 * pe.tEff)) / 1e6;

    const evalEnd = (fl: Float64Array, off: number, sp: number, isExp: boolean,area=pe.aMetal,z=pe.zMod) => {
      const fax = Math.abs(fl[off]), mt = Math.abs(fl[off + 3]), mo = Math.abs(fl[off + 4]), mi = Math.abs(fl[off + 5]);
      const sb = Math.hypot((isExp ? ii : iiS) * mi, (isExp ? io : ioS) * mo) / z / 1e6;
      const st = mt / (2 * z) / 1e6;
      if (isExp) return Math.hypot(sb, 2 * st);
      return Math.hypot(sp + fax / area / 1e6 + sb, 2 * st);
    };

    const peak=(fl:Float64Array,sp:number,isExp:boolean)=>pe.el.physicalTaper&&pe.taper?Math.max(...physicalTaperSections(fl,pe.el.physicalTaper,pe.od,pe.tNom,(pe.el.corrosionAllowanceMm??0)/1000,pe.taper.lengthM,pe.taper.weights,pe.r3,isExp).map(s=>evalEnd(s.w,0,sp,isExp,s.area,s.z))):pe.el.physicalArc
      ? Math.max(...physicalArcSectionWrenches(spec.nodesM[pe.el.startNode],pe.el.physicalArc,fl,pe.r3,isExp?[0,0,0]:pe.gravity).map(v=>evalEnd(v,0,sp,isExp)))
      : Math.max(evalEnd(fl,0,sp,isExp),evalEnd(fl,6,sp,isExp));
    const sourceNominal=spec.referenceCase?.beamTheory==="EULER_BERNOULLI_SOURCE_REFERENCE";
    const susMpa=sourceNominal?(pe.taper&&pe.el.physicalTaper?nominalTaperBeamPeak(flS,pe.len,pe.taper.weights,pe.r3,pe.od,pe.tNom,pe.el.physicalTaper.endOuterDiameterMm/1000,pe.el.physicalTaper.endWallThicknessMm/1000):nominalUniformBeamPeak(flS,pe.len,pe.r3.map(r=>r[1]*pe.gravity[1]) as Vec3,pe.aMetal,Math.PI/4*((pe.od/2)**4-(pe.od/2-pe.tNom)**4)/(pe.od/2))).stressMPa:peak(flS,spMpa,false),occMpa=sourceNominal?susMpa:peak(flC,spMpa,false);
    let expMpa=peak(dfE,0,true);
    for (const {sc, u} of extra) {
      const fx = elemLocalF(pe, u, false, true);
      for (let k = 0; k < 12; k++) fx[k] -= sc * pe.fThermLoc[k];
      const a = Float64Array.from(fx, (v, k) => v - flS[k]), b = Float64Array.from(fx, (v, k) => flO[k] - v);
      expMpa=Math.max(expMpa,peak(a,0,true),peak(b,0,true));
    }
    const saAllow = fCyc * (1.25 * scMpa + 0.25 * shMpa) + (spec.useLiberalAllowable !== false ? fCyc * Math.max(0, shMpa - susMpa) : 0);

    const rS = spec.referenceCase?0:susMpa / shMpa, rE = spec.referenceCase?0:expMpa / saAllow, rO = spec.referenceCase?0:occMpa / occAllow;
    maxSusR = Math.max(maxSusR, rS); maxExpR = Math.max(maxExpR, rE); maxOccR = Math.max(maxOccR, rO);
    return {
      physicalLengthM: pe.el.sourceChord?.physicalLengthM??pe.physical?.lengthM, stressRecoveryBasis: sourceNominal?"SOURCE_NOMINAL_EXTREME_FIBER_NOT_CODE_CHECK":pe.taper?"PHYSICAL_TAPER_129_STATION_DIAGNOSTIC_NOT_CERTIFIED":pe.physical ? "PHYSICAL_ARC_129_STATION_DIAGNOSTIC_NOT_CERTIFIED" : undefined,
      elementId: pe.el.id, fittingKind: pe.el.fittingKind, flexibilityK: pe.factors.flexibilityK, sifIi: ii, sifIo: io,
      susStressMpa: susMpa, susAllowableMpa: spec.referenceCase?null:shMpa, susRatio: spec.referenceCase?null:rS,
      expStressMpa: spec.referenceCase?null:expMpa, expAllowableMpa: spec.referenceCase?null:saAllow, expRatio: spec.referenceCase?null:rE,
      occStressMpa: spec.referenceCase?null:occMpa, occAllowableMpa: spec.referenceCase?null:occAllow, occRatio: spec.referenceCase?null:rO,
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
    const v: Vec3 = [ope.u[n * 6], ope.u[n * 6 + 1], ope.u[n * 6 + 2]];
    maxOpeDispMm = Math.max(maxOpeDispMm, Math.hypot(v[0], v[1], v[2]) * 1000);
    opeDispM.push(v);
  }

  return {
    referenceCase:spec.referenceCase,codeAssessmentStatus:spec.referenceCase?"NOT_EVALUATED_REFERENCE_CASE":undefined,
    modalStatus: spec.referenceCase?"HOLD: named mechanical reference only; modal case not evaluated":modalHeld?"HOLD: physical member consistent mass/modal qualification pending":undefined,
    caseResults, caseHistory, dofCount, susConverged: sus.converged, opeConverged: ope.converged, occConverged: occ.converged,
    maxSusRatio: spec.referenceCase?null:maxSusR, maxExpRatio: spec.referenceCase?null:maxExpR, maxOccRatio: spec.referenceCase?null:maxOccR,
    passesB313: spec.referenceCase?null:sus.converged && ope.converged && occ.converged && maxSusR <= 1 && maxExpR <= 1 && maxOccR <= 1,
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
  private inFlight: { worker: Worker; reject: (e: Error) => void } | null = null;
  cancelPipeStressWasm(): void {
    const prior = this.inFlight;
    this.inFlight = null;
    if (prior) { prior.worker.terminate(); prior.reject(new Error("Pipe stress candidate calculation cancelled.")); }
  }
  async solvePipeStressWasm(spec: NonlinearPipeStressSpec): Promise<NonlinearPipeStressResult> {
    validatePipeStressSpec(spec);
    if (typeof Worker === "undefined") return solvePipeStressWasmCandidate(spec);
    this.cancelPipeStressWasm();
    const worker = new Worker(new URL("./pipeStressWorker.ts", import.meta.url), { type: "module" });
    return new Promise((resolve, reject) => {
      this.inFlight = { worker, reject };
      const finish = () => { if (this.inFlight?.worker === worker) this.inFlight = null; worker.terminate(); };
      worker.onmessage = (e: MessageEvent<{ result?: NonlinearPipeStressResult; error?: string }>) => {
        if (this.inFlight?.worker !== worker) return;
        finish();
        if (e.data.result) resolve(e.data.result); else reject(new Error(e.data.error ?? "Pipe stress candidate failed."));
      };
      worker.onerror = e => { finish(); reject(new Error(e.message || "Pipe stress worker failed.")); };
      worker.postMessage(structuredClone(spec));
    });
  }
}
