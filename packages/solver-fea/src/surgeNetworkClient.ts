import type {
  SurgeNetworkPort,
  SurgeNetworkResult,
  SurgeNetworkSpec,
  SurgeNodeEnvelope,
  SurgeReachEnvelope,
  SurgeTimeSample,
  Vec3,
} from "@g3d/core-contracts";
import { validateSurgeInput } from "./surgeInputValidation";
import { stepAirValveNodeTs, stepReliefValveNodeTs, stepSuterPumpNodeTs } from "./surgeHydraulicHelpers";
import { runSurgeNetworkWasmBridge } from "./surgeNetworkWasmAdapter";

const G_ACCEL = 9.80665;

/** Exact TypeScript mirror of Rust `solve_branched_surge_network` (Courant-1 MOC + DVCM + Pump + Surge Vessel). */
export function solveBranchedSurgeNetworkTs(spec: SurgeNetworkSpec): SurgeNetworkResult {
  validateSurgeInput(spec);
  const nNodes = spec.nodes.length;
  const nPipes = spec.pipes.length;
  if (nNodes < 2 || nPipes === 0) throw new Error("Surge network requires >= 2 nodes and >= 1 pipe.");

  const rho = spec.fluidDensityKgM3;
  const rhoG = rho * G_ACCEL;
  const hVapGauge = (spec.vaporPressurePa - 101_325) / rhoG;

  let minTravelT = Number.POSITIVE_INFINITY;
  const raw = spec.pipes.map((p) => {
    const pa = spec.nodes[p.startNode].positionM;
    const pb = spec.nodes[p.endNode].positionM;
    const dv: Vec3 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    const gLen = Math.hypot(dv[0], dv[1], dv[2]);
    const len = (p.lengthOverrideM ?? gLen);
    const dir: Vec3 = gLen > 1e-6 ? [dv[0] / gLen, dv[1] / gLen, dv[2] / gLen] : [1, 0, 0];
    const dM = (p.innerDiameterMm * 0.001);
    const tM = (p.wallThicknessMm * 0.001);
    const area = 0.25 * Math.PI * dM * dM;
    const aNom = p.waveSpeedOverrideMs ?? Math.sqrt(
      spec.fluidBulkModulusPa / (rho * (1 + (spec.fluidBulkModulusPa / spec.pipeYoungsModulusPa) * (dM / tM) * 0.91))
    );
    minTravelT = Math.min(minTravelT, len / aNom);
    return { p, len, dir, dM, area, aNom };
  });

  const minReaches = spec.minReachesShortestPipe;
  const dt = minTravelT / minReaches;
  const nSteps = Math.ceil(spec.simulationTimeS/dt);

  if(!Number.isFinite(dt)||dt<=0||nSteps<1||nSteps>4000||nNodes*nSteps>500000)throw Error("Surge time/grid exceeds bounded history budget; adjust time or spatial resolution.");
  const pipes = raw.map(({ p, len, dir, dM, area, aNom }) => {
    const nReach = Math.round(len/(aNom*dt));
    if(nReach<2||nReach>2000)throw Error(`Surge pipe ${p.id} exceeds physical synchronized reach budget.`);
    const dx = len / nReach;
    const aAdj = dx / dt;
    return {
      id: p.id, start: p.startNode, end: p.endNode, dir, area, aWave: aAdj, aNom,nReach,
      bImp: aAdj / (G_ACCEL * area),
      rFric: (p.darcyFriction * dx) / (2 * G_ACCEL * dM * area * area),
      q0: p.initialFlowM3s,
      hasCv: Boolean(p.hasCheckValve),
      cvSlamQ: -(p.checkValveSlamVelMs ?? 0) * area,
    };
  });

  if(pipes.reduce((total,p)=>total+p.nReach,0)*nSteps>50000000)throw Error("Surge space-time budget exceeded; adjust physical grid or duration.");
  const nodeInc: Array<Array<{ pi: number; isEnd: boolean }>> = Array.from({ length: nNodes }, () => []);
  pipes.forEach((pm, pi) => {
    nodeInc[pm.start].push({ pi, isEnd: false });
    nodeInc[pm.end].push({ pi, isEnd: true });
  });

  // Steady-state HGL BFS initialization
  const nodeH0 = new Float64Array(nNodes).fill(Number.NaN);
  const queue: number[] = [];
  spec.nodes.forEach((node, ni) => {
    const z = node.positionM[1];
    if (node.kind === "reservoir") {
      nodeH0[ni] = z + (node.reservoirPressurePa ?? spec.initialRefPressurePa) / rhoG;
      queue.push(ni);
    } else if (node.kind === "pump_trip" && node.pump) {
      const hSuct = z + node.pump.suctionPressurePa / rhoG;
      const qInit = nodeInc[ni].reduce((acc, { pi, isEnd }) => acc + (isEnd ? -pipes[pi].q0 : pipes[pi].q0), 0);
      const cp = Math.max(0, node.pump.shutoffHeadM - node.pump.ratedHeadM) / Math.pow(Math.max(1e-6, node.pump.ratedFlowM3s), 2);
      nodeH0[ni] = hSuct + Math.max(0, node.pump.shutoffHeadM - cp * qInit * Math.abs(qInit));
      queue.push(ni);
    }
  });
  if (queue.length === 0) {
    nodeH0[0] = spec.nodes[0].positionM[1] + spec.initialRefPressurePa / rhoG;
    queue.push(0);
  }
  while (queue.length > 0) {
    const u = queue.shift()!;
    const hu = nodeH0[u];
    for (const { pi, isEnd } of nodeInc[u]) {
      const pm = pipes[pi];
      const v = isEnd ? pm.start : pm.end;
      if (!Number.isNaN(nodeH0[v])) continue;
      const dh = pm.nReach * pm.rFric * pm.q0 * Math.abs(pm.q0);
      nodeH0[v] = isEnd ? hu + dh : hu - dh;
      queue.push(v);
    }
  }
  for (let ni = 0; ni < nNodes; ni += 1) {
    if (Number.isNaN(nodeH0[ni])) nodeH0[ni] = spec.nodes[ni].positionM[1] + spec.initialRefPressurePa / rhoG;
  }

  let hPipe = pipes.map((pm) => {
    const arr = new Float64Array(pm.nReach + 1);
    const hs = nodeH0[pm.start], he = nodeH0[pm.end];
    for (let i = 0; i <= pm.nReach; i += 1) arr[i] = hs + (he - hs) * (i / pm.nReach);
    return arr;
  });
  let quPipe = pipes.map((pm) => new Float64Array(pm.nReach + 1).fill(pm.q0));
  let qdPipe = pipes.map((pm) => new Float64Array(pm.nReach + 1).fill(pm.q0));
  let vcavPipe = pipes.map((pm) => new Float64Array(pm.nReach + 1));
  const cvClosed = new Array<boolean>(nPipes).fill(false);

  const nodeVcav = new Float64Array(nNodes);
  const nodeQNetPrev = new Float64Array(nNodes);
  const nodeHCurr = Float64Array.from(nodeH0);
  const valveCv0 = new Float64Array(nNodes);
  const pumpOmega = new Float64Array(nNodes);
  const pumpCvClosed = new Array<boolean>(nNodes).fill(false);
  const svVgas = new Float64Array(nNodes);
  const svP0V0n = new Float64Array(nNodes);
  const svQPrev = new Float64Array(nNodes);
  const airMass = new Float64Array(nNodes);
  const airVol = new Float64Array(nNodes);

  spec.nodes.forEach((node, ni) => {
    const z = node.positionM[1];
    if (node.valve) {
      const hDown = z + node.valve.downstreamPressurePa / rhoG;
      const qOut0 = nodeInc[ni].reduce((acc, { pi, isEnd }) => acc + (isEnd ? pipes[pi].q0 : -pipes[pi].q0), 0);
      valveCv0[ni] = (qOut0 * qOut0) / Math.max(0.05, nodeH0[ni] - hDown);
    }
    if (node.pump) pumpOmega[ni] = (2 * Math.PI * node.pump.ratedRpm) / 60;
    if (node.surgeVessel) {
      const pAbs0 = Math.max(20_000, (nodeH0[ni] - z) * rhoG + 101_325);
      svVgas[ni] = Math.max(1e-3, node.surgeVessel.initialGasVolumeM3);
      svP0V0n[ni] = pAbs0 * Math.pow(svVgas[ni], Math.max(1.0, Math.min(1.6, node.surgeVessel.polytropicExponent)));
    }
  });

  const nodeEnv: SurgeNodeEnvelope[] = spec.nodes.map((n) => ({
    nodeId: n.id, maxPressurePa: -Infinity, minPressurePa: Infinity,
    maxVaporCavityLiters: 0, peakUnbalancedForceN: 0, peakForceVecN: [0, 0, 0], cavitated: false,
  }));
  const reachEnv: SurgeReachEnvelope[] = pipes.map((pm) => ({
    pipeId: pm.id, waveSpeedMs: pm.aWave, nominalWaveSpeedMs:pm.aNom,waveSpeedAdjustmentPct:100*(pm.aWave/pm.aNom-1),numReaches: pm.nReach,
    maxPressurePa: -Infinity, minPressurePa: Infinity, peakAxialThrustN: 0, checkValveSlammed: false,
  }));

  const history: SurgeTimeSample[] = [];
  const strideOut = 1;
  let globMaxP = -Infinity, globMinP = Infinity, globMaxCavL = 0, globPeakThrust = 0;
  let anyCav = false;

  for (let step = 0; step <= nSteps; step += 1) {
    const tNow = step * dt;
    let stepMaxP = -Infinity, stepMinP = Infinity, stepCavM3 = 0;
    const nodePNow = new Array<number>(nNodes);
    const nodeFVec: Vec3[] = Array.from({ length: nNodes }, () => [0, 0, 0]);

    for (let ni = 0; ni < nNodes; ni += 1) {
      const pPa = (nodeHCurr[ni] - spec.nodes[ni].positionM[1]) * rhoG;
      nodePNow[ni] = pPa;
      if (pPa > stepMaxP) stepMaxP = pPa;
      if (pPa < stepMinP) stepMinP = pPa;
      if (pPa > nodeEnv[ni].maxPressurePa) nodeEnv[ni].maxPressurePa = pPa;
      if (pPa < nodeEnv[ni].minPressurePa) nodeEnv[ni].minPressurePa = pPa;
      stepCavM3 += nodeVcav[ni];
      const cavL = nodeVcav[ni] * 1000;
      if (cavL > 1e-5) {
        nodeEnv[ni].cavitated = true;
        nodeEnv[ni].maxVaporCavityLiters = Math.max(nodeEnv[ni].maxVaporCavityLiters, cavL);
        anyCav = true;
      }
    }

    for (let pi = 0; pi < nPipes; pi += 1) {
      const pm = pipes[pi];
      const za = spec.nodes[pm.start].positionM[1], zb = spec.nodes[pm.end].positionM[1];
      for (let i = 0; i <= pm.nReach; i += 1) {
        const zi = za + (zb - za) * (i / pm.nReach);
        const pI = (hPipe[pi][i] - zi) * rhoG;
        if (pI > reachEnv[pi].maxPressurePa) reachEnv[pi].maxPressurePa = pI;
        if (pI < reachEnv[pi].minPressurePa) reachEnv[pi].minPressurePa = pI;
        if (pI > stepMaxP) stepMaxP = pI;
        if (pI < stepMinP) stepMinP = pI;
        if (i > 0 && i < pm.nReach) {
          stepCavM3 += vcavPipe[pi][i];
          if (vcavPipe[pi][i] > 1e-8) anyCav = true;
        }
      }
      const fAx = (nodePNow[pm.end] - nodePNow[pm.start]) * pm.area;
      reachEnv[pi].peakAxialThrustN = Math.max(reachEnv[pi].peakAxialThrustN, Math.abs(fAx));
      reachEnv[pi].checkValveSlammed = cvClosed[pi];
      for (let c = 0; c < 3; c += 1) {
        nodeFVec[pm.start][c] -= nodePNow[pm.start] * pm.area * pm.dir[c];
        nodeFVec[pm.end][c] += nodePNow[pm.end] * pm.area * pm.dir[c];
      }
    }

    let stepMaxThrust = 0;
    for (let ni = 0; ni < nNodes; ni += 1) {
      const fMag = Math.hypot(nodeFVec[ni][0], nodeFVec[ni][1], nodeFVec[ni][2]);
      const knd = spec.nodes[ni].kind;
      if (knd === "junction" || knd === "valve" || knd === "dead_end") stepMaxThrust = Math.max(stepMaxThrust, fMag);
      if (fMag > nodeEnv[ni].peakUnbalancedForceN) {
        nodeEnv[ni].peakUnbalancedForceN = fMag;
        nodeEnv[ni].peakForceVecN = [...nodeFVec[ni]] as Vec3;
      }
    }

    const stepCavL = stepCavM3 * 1000;
    globMaxP = Math.max(globMaxP, stepMaxP);
    globMinP = Math.min(globMinP, stepMinP);
    globMaxCavL = Math.max(globMaxCavL, stepCavL);
    globPeakThrust = Math.max(globPeakThrust, stepMaxThrust);

    if (step % strideOut === 0 || step === nSteps) {
      let pumpRatio = 1.0, svVol = 0;
      for (let ni = 0; ni < nNodes; ni += 1) {
        if (spec.nodes[ni].pump) pumpRatio = pumpOmega[ni] / ((2 * Math.PI * spec.nodes[ni].pump!.ratedRpm) / 60);
        if (spec.nodes[ni].surgeVessel) svVol = svVgas[ni];
      }
      history.push({
        timeS: tNow, maxNetworkPressurePa: stepMaxP, minNetworkPressurePa: stepMinP,
        totalVaporCavityLiters: stepCavL, maxBendThrustN: stepMaxThrust,
        pumpSpeedRatio: pumpRatio, surgeVesselGasVolM3: svVol, nodePressuresPa: nodePNow,nodePressureTractionN:nodeFVec,
      });
    }
    if (step === nSteps) break;

    const tNext = (step + 1) * dt;
    const hNext = hPipe.map((a) => new Float64Array(a.length));
    const quNext = quPipe.map((a) => new Float64Array(a.length));
    const qdNext = qdPipe.map((a) => new Float64Array(a.length));
    const vcavNext = vcavPipe.map((a) => new Float64Array(a.length));

    for (let pi = 0; pi < nPipes; pi += 1) {
      const pm = pipes[pi];
      const za = spec.nodes[pm.start].positionM[1], zb = spec.nodes[pm.end].positionM[1];
      for (let i = 1; i < pm.nReach; i += 1) {
        const hVapI = za + (zb - za) * (i / pm.nReach) + hVapGauge;
        const qL = qdPipe[pi][i - 1], qR = quPipe[pi][i + 1];
        const cp = hPipe[pi][i - 1] + pm.bImp * qL - pm.rFric * qL * Math.abs(qL);
        const cm = hPipe[pi][i + 1] - pm.bImp * qR + pm.rFric * qR * Math.abs(qR);
        const hTry = 0.5 * (cp + cm);
        if (spec.enableDvcm && (vcavPipe[pi][i] > 0 || hTry < hVapI)) {
          const quI = (cp - hVapI) / pm.bImp, qdI = (hVapI - cm) / pm.bImp;
          const vNew = vcavPipe[pi][i] + 0.5 * dt * ((qdI - quI) + (qdPipe[pi][i] - quPipe[pi][i]));
          if (vNew > 0) {
            hNext[pi][i] = hVapI; quNext[pi][i] = quI; qdNext[pi][i] = qdI; vcavNext[pi][i] = vNew;
          } else {
            vcavNext[pi][i] = 0; hNext[pi][i] = Math.max(hVapI, hTry);
            const qm = (cp - cm) / (2 * pm.bImp); quNext[pi][i] = qm; qdNext[pi][i] = qm;
          }
        } else {
          hNext[pi][i] = hTry;
          const qm = (cp - cm) / (2 * pm.bImp); quNext[pi][i] = qm; qdNext[pi][i] = qm;
        }
      }
    }

    for (let ni = 0; ni < nNodes; ni += 1) {
      const node = spec.nodes[ni];
      const z = node.positionM[1], hVapN = z + hVapGauge;
      const chars: Array<{ pi: number; isEnd: boolean; cVal: number; bImp: number; blocked: boolean }> = [];
      let sumCoB = 0, sumInvB = 0;

      for (const { pi, isEnd } of nodeInc[ni]) {
        const pm = pipes[pi];
        let cVal = 0, blocked = false;
        if (isEnd) {
          const qp = qdPipe[pi][pm.nReach - 1];
          cVal = hPipe[pi][pm.nReach - 1] + pm.bImp * qp - pm.rFric * qp * Math.abs(qp);
        } else {
          const qp = quPipe[pi][1];
          cVal = hPipe[pi][1] - pm.bImp * qp + pm.rFric * qp * Math.abs(qp);
          if (pm.hasCv && (cvClosed[pi] || qp < pm.cvSlamQ)) { cvClosed[pi] = true; blocked = true; }
        }
        if (!blocked) { sumCoB += cVal / pm.bImp; sumInvB += 1 / pm.bImp; }
        chars.push({ pi, isEnd, cVal, bImp: pm.bImp, blocked });
      }

      let hNode = sumInvB > 1e-18 ? sumCoB / sumInvB : nodeHCurr[ni];
      let qExtOut = 0;

      if (node.kind === "reservoir") {
        const pBase = node.reservoirPressurePa ?? spec.initialRefPressurePa;
        const pStep = tNext > 0 ? (node.reservoirStepPressurePa ?? 0) : 0;
        hNode = z + (pBase + pStep) / rhoG;
      } else if (node.kind === "valve" && node.valve) {
        const val = node.valve;
        const hDown = z + val.downstreamPressurePa / rhoG;
        const tau = tNext <= val.closeStartS ? 1
          : val.closeDurationS <= 1e-9 || tNext >= val.closeStartS + val.closeDurationS ? 0
          : Math.pow(1 - (tNext - val.closeStartS) / val.closeDurationS, Math.max(0.25, val.closureExponent ?? 1));
        if (tau > 1e-9 && valveCv0[ni] > 1e-18 && sumInvB > 1e-18) {
          const cv = tau * tau * valveCv0[ni];
          const a0 = sumCoB - sumInvB * hDown;
          if (a0 > 0) {
            const bq = cv / sumInvB;
            const qv = 0.5 * (-bq + Math.sqrt(bq * bq + 4 * bq * a0));
            qExtOut = qv;
            hNode = (sumCoB - qv) / sumInvB;
          }
        }
      } else if (node.kind === "pump_trip" && node.pump && node.pump.useSuter4Quadrant) {
        const r = stepSuterPumpNodeTs(node.pump, pumpOmega[ni], nodeQNetPrev[ni], tNext, dt, z, rhoG, sumCoB, sumInvB);
        hNode = r.hNode; qExtOut = r.qExtOut; pumpOmega[ni] = r.omegaNext; pumpCvClosed[ni] = r.cvClosed;
      } else if (node.kind === "pump_trip" && node.pump) {
        const pump = node.pump;
        const wR = (2 * Math.PI * pump.ratedRpm) / 60;
        const hSuct = z + pump.suctionPressurePa / rhoG;
        const cp = Math.max(0, pump.shutoffHeadM - pump.ratedHeadM) / Math.pow(Math.max(1e-6, pump.ratedFlowM3s), 2);
        if (tNext > pump.tripTimeS && pumpOmega[ni] > 0) {
          const alR = pumpOmega[ni] / wR;
          const qPrevP = Math.max(0, -nodeQNetPrev[ni]);
          const tR = (rhoG * pump.ratedFlowM3s * pump.ratedHeadM) / Math.max(1, 0.8 * wR);
          const tHyd = tR * (0.35 * alR * alR + 0.65 * alR * (qPrevP / Math.max(1e-6, pump.ratedFlowM3s)));
          pumpOmega[ni] = Math.max(0, pumpOmega[ni] - (tHyd / Math.max(0.05, pump.inertiaKgM2)) * dt);
        }
        const alpha = pumpOmega[ni] / wR;
        const hNoFlow = sumInvB > 1e-18 ? sumCoB / sumInvB : hSuct;
        const dhDrive = hSuct + pump.shutoffHeadM * alpha * alpha - hNoFlow;
        if ((dhDrive <= 0 && pump.hasCheckValve) || (pumpCvClosed[ni] && dhDrive <= 0)) {
          pumpCvClosed[ni] = true; hNode = hNoFlow;
        } else {
          pumpCvClosed[ni] = false;
          const invS = 1 / Math.max(1e-12, sumInvB);
          const qp = cp > 1e-9 && dhDrive >= 0 ? (0.5 * (-invS + Math.sqrt(invS * invS + 4 * cp * dhDrive))) / cp : dhDrive * sumInvB;
          qExtOut = -qp; hNode = (sumCoB + qp) / Math.max(1e-12, sumInvB);
        }
      } else if (node.kind === "air_valve" && node.airValve) {
        const r = stepAirValveNodeTs(node.airValve, airMass[ni], airVol[ni], nodeHCurr[ni], hVapN, z, rhoG, dt, sumCoB, sumInvB);
        hNode = r.hNode; qExtOut = r.qExtOut; airMass[ni] = r.airMassNext; airVol[ni] = r.airVolNext;
      } else if (node.kind === "relief_valve" && node.reliefValve) {
        const r = stepReliefValveNodeTs(node.reliefValve, z, rhoG, sumCoB, sumInvB, nodeHCurr[ni]);
        hNode = r.hNode; qExtOut = r.qExtOut;
      } else if (node.kind === "surge_vessel" && node.surgeVessel) {
        const sv = node.surgeVessel;
        const nP = Math.max(1.0, Math.min(1.6, sv.polytropicExponent));
        const cGas = svP0V0n[ni], vPrev = svVgas[ni], qPrev = svQPrev[ni];
        const vMin = sv.initialGasVolumeM3 * 0.08, vMax = sv.initialGasVolumeM3 * 4.5;
        let qv = qPrev;
        for (let it = 0; it < 16; it += 1) {
          const vg = Math.max(vMin, Math.min(vMax, vPrev - 0.5 * dt * (qv + qPrev)));
          const pGas = cGas / Math.pow(vg, nP);
          const hVes = z + (pGas - 101_325) / rhoG + sv.orificeLossCoeff * qv * Math.abs(qv);
          const hPip = (sumCoB - qv) / Math.max(1e-12, sumInvB);
          const f = hPip - hVes;
          if (Math.abs(f) < 1e-7) break;
          const df = -(1 / Math.max(1e-12, sumInvB)) - (nP * pGas * 0.5 * dt) / (rhoG * vg) - 2 * sv.orificeLossCoeff * Math.abs(qv);
          qv -= f / Math.min(-1e-12, df);
        }
        svVgas[ni] = Math.max(vMin, Math.min(vMax, vPrev - 0.5 * dt * (qv + qPrev)));
        svQPrev[ni] = qv; qExtOut = qv; hNode = (sumCoB - qv) / Math.max(1e-12, sumInvB);
      }

      let hFinal = hNode;
      if (spec.enableDvcm && node.kind !== "reservoir" && (nodeVcav[ni] > 0 || hNode < hVapN)) {
        const qInVap = sumCoB - sumInvB * hVapN - qExtOut;
        const vNew = nodeVcav[ni] + 0.5 * dt * ((-qInVap) + (-nodeQNetPrev[ni]));
        if (vNew > 0) { nodeVcav[ni] = vNew; nodeQNetPrev[ni] = qInVap; hFinal = hVapN; }
        else { nodeVcav[ni] = 0; nodeQNetPrev[ni] = 0; hFinal = Math.max(hVapN, hNode); }
      } else {
        nodeVcav[ni] = 0; nodeQNetPrev[ni] = -qExtOut;
      }
      nodeHCurr[ni] = hFinal;

      for (const { pi, isEnd, cVal, bImp, blocked } of chars) {
        const pm = pipes[pi];
        if (isEnd) {
          const qe = (cVal - hFinal) / bImp;
          hNext[pi][pm.nReach] = hFinal; quNext[pi][pm.nReach] = qe; qdNext[pi][pm.nReach] = qe;
        } else if (blocked) {
          hNext[pi][0] = Math.max(hVapN, cVal); quNext[pi][0] = 0; qdNext[pi][0] = 0;
        } else {
          const qs = (hFinal - cVal) / bImp;
          hNext[pi][0] = hFinal; quNext[pi][0] = qs; qdNext[pi][0] = qs;
        }
      }
    }

    hPipe = hNext; quPipe = quNext; qdPipe = qdNext; vcavPipe = vcavNext;
  }

  return {
    nodeCount: nNodes, pipeCount: nPipes, dtS: dt, totalSteps: nSteps,
    peakPressurePa: globMaxP, minPressurePa: globMinP, maxVaporCavityLiters: globMaxCavL,
    peakBendThrustN: globPeakThrust, cavitationOccurred: anyCav,
    nodeEnvelopes: nodeEnv, reachEnvelopes: reachEnv, history,
  };
}

export class SurgeNetworkClient implements SurgeNetworkPort {
  solveSurgeNetworkFastTs(spec: SurgeNetworkSpec): SurgeNetworkResult {
    return solveBranchedSurgeNetworkTs(spec);
  }
  solveSurgeNetworkWasm(spec: SurgeNetworkSpec): Promise<SurgeNetworkResult> {
    return runSurgeNetworkWasmBridge(spec);
  }
}
