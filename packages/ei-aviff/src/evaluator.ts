import type {
  AivNetworkPathRow,
  EiFailureMechanism,
  EitProjectData,
  NodeScreeningResult,
  PipeScheduleInfo,
  PipingNetworkSpec,
  PipingNodeSpec,
  PipingScreeningPort,
  PipingScreeningReport,
  PipingSegmentSpec,
  SegmentScreeningResult,
  UxmlParseResult,
} from "@g3d/core-contracts";
import { traceAivNetworkPaths } from "./aivPathTracer";
import { computeAivAllowablePwlDb, computeAivLofFromMargin, diagnoseAivTransport } from "./aivScreening";
import { classifyLofBand, evaluateSegmentFit } from "./fitScreening";
import {
  evaluateDeadLegResonance,
  evaluateLiquidCavitation,
  evaluateSbcRisk,
  evaluateThermowellRisk,
  resolveNodeHostSegment,
} from "./fivSbcScreening";
import { parseEitProject } from "./eitParser";
import { parsePcfToPipingNetwork } from "./pcfParser";
import { parseUxmlToPipingNetwork } from "./uxmlParser";
import { exportPipingNetworkToUxml } from "./uxmlWriter";
import { ASME_PIPE_SCHEDULES } from "./pipeSchedules";

export function evaluatePipingNetwork(spec: PipingNetworkSpec): PipingScreeningReport {
  const nodeMap = new Map<string, PipingNodeSpec>(spec.nodes.map((n) => [n.id, n]));
  const incidentSegs = new Map<string, PipingSegmentSpec[]>();
  for (const n of spec.nodes) incidentSegs.set(n.id, []);

  // 1. Evaluate FIT on every segment
  const segmentResults: Record<string, SegmentScreeningResult> = {};
  for (const seg of spec.segments) {
    const a = nodeMap.get(seg.startNodeId);
    const b = nodeMap.get(seg.endNodeId);
    if (!a || !b) continue;
    incidentSegs.get(a.id)!.push(seg);
    incidentSegs.get(b.id)!.push(seg);
    segmentResults[seg.id] = evaluateSegmentFit(seg, a.positionM, b.positionM);
  }

  // 2. Propagate AIV sound power through network graph
  const aivTransport = diagnoseAivTransport(spec);
  const propagatedPwl = aivTransport.combined;

  // 3. Evaluate AIV, Cavitation, Dead-Leg HFAE, and SBC at every node
  const nodeResults: Record<string, NodeScreeningResult> = {};
  let maxLof = 0;
  let governingMechanism: EiFailureMechanism = "FIT";
  let highRiskCount = 0;
  let mediumRiskCount = 0;
  const summaryFindings: string[] = [...aivTransport.warnings];

  for (const segRes of Object.values(segmentResults)) {
    if (segRes.fitLof !== null && segRes.fitLof > maxLof) {
      maxLof = segRes.fitLof;
      governingMechanism = "FIT";
    }
    if (segRes.fitBand === "high") highRiskCount += 1;
    else if (segRes.fitBand === "medium") mediumRiskCount += 1;
  }

  const fitUnassessedCount = spec.segments.length - Object.values(segmentResults).filter(r => r.fitStatus !== "held").length;
  const fitProvisionalCount = Object.values(segmentResults).filter(r => r.fitStatus === "provisional").length;
  if (fitUnassessedCount || fitProvisionalCount) summaryFindings.push(`FIT incomplete: ${fitUnassessedCount} held, ${fitProvisionalCount} provisional segment(s). No low-risk conclusion from missing inputs.`);
  for (const node of spec.nodes) {
    const segs = incidentSegs.get(node.id) ?? [];
    const headerSeg = resolveNodeHostSegment(
      segs,
      node.acousticSource?.hostSegmentId ?? node.deadLeg?.hostSegmentId ?? node.sbc?.hostSegmentId ?? node.thermowell?.hostSegmentId
    );
    const mainlineFitLof = segs.reduce((m, s) => Math.max(m, segmentResults[s.id]?.fitLof ?? 0), 0);

    const headerOd = headerSeg?.outerDiameterMm ?? 219.1;
    const headerWall = headerSeg?.wallThicknessMm ?? 8.18;
    const aivPwlDb = propagatedPwl.get(node.id) ?? 0;

    // AIV applies primarily at asymmetric discontinuities (tees, stub-ins, reducers, SBCs, valves)
    const isAivDiscontinuity =
      node.kind === "tee" || node.kind === "reducer" || node.kind === "sbc" ||
      node.kind === "valve" || node.kind === "psv" || node.kind === "dead_leg";
    const aivLimitDb = computeAivAllowablePwlDb(
      headerOd, headerWall, node.weldType ?? "unreinforced_stub", node.branchOdMm ?? node.sbc?.branchOdMm
    );
    const aivSource = aivTransport.sources.get(node.id);
    const validAivGeometry=!!headerSeg&&Number.isFinite(headerOd)&&Number.isFinite(headerWall)&&headerWall>0&&headerOd>2*headerWall;
    const aivStatus = aivSource?.status === "held" || (isAivDiscontinuity && propagatedPwl.has(node.id) && !validAivGeometry) ? "held" : isAivDiscontinuity && propagatedPwl.has(node.id) && validAivGeometry ? "diagnostic" : "not_applicable";
    const aivLof = aivStatus === "diagnostic" ? computeAivLofFromMargin(aivPwlDb, aivLimitDb) : 0;

    let cavitationSigma: number | undefined;
    let cavitationLof: number|null = null;
    let cavitationStatus:"diagnostic"|"held"|undefined;
    let cavitationRegime:string|undefined;
    const recommendations: string[] = [];
    if(aivSource?.note) recommendations.push(aivSource.note);
    if(aivSource?.status === "held") summaryFindings.push(`[AIV HELD] ${node.label}: ${aivSource.note}`);

    const cavSeg = resolveNodeHostSegment(segs, node.acousticSource?.hostSegmentId);
    if (node.acousticSource && cavSeg?.fluidPhase === "liquid") {
      const cav = evaluateLiquidCavitation(node.acousticSource);
      cavitationSigma = cav.sigma??undefined;
      cavitationLof = cav.lof;
      cavitationStatus = cavSeg.fitInputBasis === "provisional" ? "held" : cav.status;
      cavitationRegime = cav.physicalRegime;
      if (cav.note) recommendations.push(cav.note);
    }

    let deadLegFreqHz: number | undefined;
    let deadLegStrouhal: number | undefined;
    let deadLegLof = 0;
    let deadLegT26Lof: number | undefined;
    let deadLegT26Ratio: number | undefined;
    let deadLegT26Status: "assessed" | "held" | undefined;
    let deadLegT26Reason: string | undefined;
    let deadLegQwLof: number | undefined;
    const dlSeg = node.deadLeg?.hostSegmentId ? resolveNodeHostSegment(segs, node.deadLeg.hostSegmentId) : segs.length === 1 ? segs[0] : undefined;
    if (node.deadLeg && !dlSeg) { deadLegT26Status = "held"; deadLegT26Reason = "Select an incident host segment; no substitute used."; recommendations.push(deadLegT26Reason); }
    if (node.deadLeg && dlSeg) {
      const mainIdMm = dlSeg.outerDiameterMm - 2 * dlSeg.wallThicknessMm;
      const dl = evaluateDeadLegResonance(node.deadLeg, dlSeg.fluidVelocityMs, dlSeg.speedOfSoundMs, {
        densityKgM3: dlSeg.fluidDensityKgM3,
        viscosityPaS: dlSeg.fluidViscosityPaS,
        mainIdMm,
      });
      deadLegFreqHz = dl.quarterWaveHz;
      deadLegStrouhal = dl.strouhal;
      deadLegLof = dl.lof;
      deadLegT26Lof = dl.t26Lof;
      deadLegT26Ratio = dl.t26Ratio;
      deadLegT26Status = dlSeg.fitInputBasis === "provisional" ? "held" : dl.t26Status;
      deadLegT26Reason = dlSeg.fitInputBasis === "provisional" ? "Host inputs provisional; EI T2.6 not source-qualified." : dl.t26Reason;
      deadLegQwLof = dl.qwLof;
      if (deadLegT26Reason) recommendations.push(deadLegT26Reason);
      if (dl.note) recommendations.push(dl.note);
    }

    let sbcNaturalFreqHz: number | undefined;
    let sbcLof: number|null = null;
    let sbcStatus:"assessed"|"diagnostic"|"held"|undefined;
    if (node.sbc) {
      const host = resolveNodeHostSegment(segs,node.sbc.hostSegmentId);
      const hostFit = host ? segmentResults[host.id] : undefined;
      const parent = hostFit?.fitStatus === "assessed" ? hostFit.fitLof : null;
      const sbcOut = node.sbc.hostSegmentId && !host ? {lof:null,status:"held" as const,note:"SBC explicit host missing.",naturalFreqHz:undefined} : evaluateSbcRisk(node.sbc,parent);
      sbcNaturalFreqHz = sbcOut.naturalFreqHz;
      sbcLof = sbcOut.lof;
      sbcStatus=sbcOut.status;
      if (sbcOut.note) recommendations.push(sbcOut.note);
    }

    let twMountedHz: number | undefined;
    let twFreqRatio: number | undefined;
    let twLof: number|null = null;
    let twStatus:"assessed"|"held"|undefined;
    const twSeg = resolveNodeHostSegment(segs, node.thermowell?.hostSegmentId);
    if(node.thermowell&&!twSeg){twStatus="held";recommendations.push("Thermowell explicit host missing.");}
    if (node.thermowell && twSeg) {
      const twOut = evaluateThermowellRisk(node.thermowell, twSeg);
      twMountedHz = twOut.mountedHz;
      twFreqRatio = twOut.freqRatio;
      twLof = twOut.lof;
      twStatus=twOut.status;
      if (twOut.note) recommendations.push(twOut.note);
    }

    if (aivLof >= 0.5) {
      recommendations.push(
        `HIGH AIV route diagnostic at ${node.label} (P_WL=${aivPwlDb.toFixed(1)} dB vs limit ${aivLimitDb.toFixed(1)} dB): upgrade weld to full-encirclement saddle/forged tee or increase wall thickness.`
      );
    } else if (aivLof >= 0.3) {
      recommendations.push(
        `MEDIUM AIV route diagnostic at ${node.label} (P_WL=${aivPwlDb.toFixed(1)} dB): perform Stage 2/3 shell PSD fatigue check.`
      );
    }

    const candidates: Array<[EiFailureMechanism, number]> = [
      ["FIT", mainlineFitLof],
      ["AIV", aivLof],
      ["CAV", cavitationStatus === "diagnostic" ? cavitationLof??0 : 0],
      ["HFAE", deadLegLof],
      ["SBC", sbcLof??0],
      ["TW", twLof??0],
    ];
    candidates.sort((x, y) => y[1] - x[1]);
    const [nodeMech, nodeLof] = candidates[0];
    const nodeBand = nodeLof < 0.3 && (deadLegT26Status === "held" || aivStatus === "held" || cavitationStatus === "held" || sbcStatus === "held" || twStatus === "held" || segs.some(s => segmentResults[s.id]?.fitStatus !== "assessed")) ? "unassessed" : classifyLofBand(nodeLof);

    if (nodeLof > maxLof) {
      maxLof = nodeLof;
      governingMechanism = nodeMech;
    }
    if (nodeBand === "high") highRiskCount += 1;
    else if (nodeBand === "medium") mediumRiskCount += 1;

    if (deadLegT26Status === "held") summaryFindings.push(`[FIP HELD] ${node.label}: ${deadLegT26Reason ?? "No qualified T2.6 result"}`);
    if (nodeBand === "high" && recommendations.length > 0) {
      summaryFindings.push(`[HIGH ${nodeMech}] ${node.label}: LOF=${nodeLof.toFixed(2)} — ${recommendations[0]}`);
    }

    nodeResults[node.id] = {
      nodeId: node.id,
      aivPwlDb,
      aivLimitDb,
      aivLof,
      aivStatus,
      aivSourceStatus:aivSource?.status,
      aivSourceNote:aivSource?.note,
      aivSourcePwlDb:aivSource?.powerDb,
      cavitationSigma,
      cavitationLof,
      cavitationStatus,
      cavitationRegime,
      deadLegFreqHz,
      deadLegStrouhal,
      deadLegLof,
      deadLegT26Lof,
      deadLegT26Ratio,
      deadLegT26Status,
      deadLegT26Reason,
      deadLegQwLof,
      sbcNaturalFreqHz,
      sbcLof,
      sbcStatus,
      twStatus,
      twMountedHz,
      twFreqRatio,
      twLof: node.thermowell ? twLof : undefined,
      governingMechanism: nodeMech,
      governingLof: nodeLof,
      governingBand: nodeBand,
      recommendations,
    };
  }

  return {
    networkId: spec.id,
    networkName: spec.name,
    evaluatedIso: new Date().toISOString(),
    maxLof,
    governingBand: maxLof < 0.3 && (fitUnassessedCount || fitProvisionalCount || Object.values(nodeResults).some(r=>r.governingBand==="unassessed")) ? "unassessed" : classifyLofBand(maxLof),
    governingMechanism,
    highRiskCount,
    mediumRiskCount,
    fitUnassessedCount,
    fitProvisionalCount,
    segmentResults,
    nodeResults,
    summaryFindings,
  };
}

export class EiAviffEngine implements PipingScreeningPort {
  evaluateNetwork(spec: PipingNetworkSpec): PipingScreeningReport {
    return evaluatePipingNetwork(spec);
  }
  parsePcf(pcfText: string, name?: string): PipingNetworkSpec {
    return parsePcfToPipingNetwork(pcfText, name);
  }
  parseEit(eitText: string, name?: string): EitProjectData {
    return parseEitProject(eitText, name);
  }
  parseUxml(uxmlText: string, name?: string): UxmlParseResult {
    return parseUxmlToPipingNetwork(uxmlText, name);
  }
  exportUxml(spec: PipingNetworkSpec): string {
    return exportPipingNetworkToUxml(spec);
  }
  listPipeSchedules(): readonly PipeScheduleInfo[] {
    return ASME_PIPE_SCHEDULES;
  }
  traceAivPaths(spec: PipingNetworkSpec): AivNetworkPathRow[] {
    return traceAivNetworkPaths(spec);
  }
}
