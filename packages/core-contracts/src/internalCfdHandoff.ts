import type { OpenFoamCaseSpec } from "./cfdContracts";
import { computeBelfroidSlugging } from "./eiFvCorrelations";
import type { PipingNetworkSpec, PipingNodeSpec, PipingSegmentSpec } from "./pipingContracts";

/**
 * Builds an internal pipe-flow OpenFOAM case specification directly from a selected
 * Piping (EI) node (e.g., dead-leg tee / valve) or segment (single-phase bend or 2P slug bend).
 */
export function buildInternalCfdSpecFromPiping(input: {
  network: PipingNetworkSpec;
  node?: PipingNodeSpec;
  segment?: PipingSegmentSpec;
}): OpenFoamCaseSpec {
  const refSeg =
    input.segment ??
    (input.node
      ? input.network.segments.find((s) => s.startNodeId === input.node!.id || s.endNodeId === input.node!.id)
      : input.network.segments[0]);

  const odMm = refSeg?.outerDiameterMm ?? 168.3;
  const wallMm = refSeg?.wallThicknessMm ?? 7.11;
  const pipeIdMm = Math.max(25, odMm - 2 * wallMm);
  const rho = Math.max(0.2, refSeg?.fluidDensityKgM3 ?? 18);
  const vel = Math.max(1, Math.abs(refSeg?.fluidVelocityMs ?? 30));
  const mu = refSeg?.fluidViscosityPaS ?? (refSeg?.fluidPhase === "liquid" ? 1e-3 : refSeg?.fluidPhase === "two_phase" ? 2e-4 : 1.5e-5);
  const nu = Math.max(1e-7, mu / rho);
  const c = Math.max(50, refSeg?.speedOfSoundMs ?? (refSeg?.fluidPhase === "liquid" ? 1250 : 420));
  const pBarg = refSeg ? Math.max(0, refSeg.operatingPressurePa / 1e5 - 1.01325) : 10;

  if (input.node && (input.node.deadLeg || input.node.kind === "dead_leg" || input.node.kind === "tee")) {
    const branchIdMm = input.node.deadLeg?.branchIdMm ?? Math.max(20, (input.node.branchOdMm ?? odMm * 0.5) - 2 * wallMm * 0.8);
    const deadLegLengthM = input.node.deadLeg?.lengthM ?? Math.max(0.25, 2.5 * (branchIdMm / 1000));
    const analyticalQuarterWaveHz = c / (4 * (deadLegLengthM + 0.4 * (branchIdMm / 1000)));
    const safeTag = input.node.label.replace(/[^A-Za-z0-9_-]/g, "_");
    return {
      caseName: `${safeTag}_FIP_Tee`,
      domainMode: "internal_deadleg_tee",
      solver: refSeg?.fluidPhase === "liquid" ? "pimpleFoam" : "rhoPimpleFoam",
      turbulence: "kOmegaSSTDDES",
      inletVelocityMs: [vel, 0, 0],
      kinematicViscosityM2s: nu,
      fluidDensityKgM3: rho,
      ambientTempK: input.node.acousticSource?.tempK ?? 310,
      operatingPressureBarg: pBarg,
      gasMolarWeightKgKmol: input.node.acousticSource?.molecularWeight ?? 20,
      gamma: input.node.acousticSource?.gamma ?? 1.3,
      pipeIdMm: Number(pipeIdMm.toFixed(1)),
      branchIdMm: Number(branchIdMm.toFixed(1)),
      deadLegLengthM: Number(deadLegLengthM.toFixed(4)),
      speedOfSoundMs: c,
      analyticalQuarterWaveHz: Number(analyticalQuarterWaveHz.toFixed(1)),
      snappyRefinementLevel: 2,
      boundaryLayerCount: 3,
      maxIterations: 240,
      enableWakeRefinement: true,
    };
  }

  const isTwoPhase = refSeg?.fluidPhase === "two_phase";
  const slugRef = isTwoPhase
    ? computeBelfroidSlugging({
        liquidDensityKgM3: rho,
        mixtureVelocityMs: vel,
        innerDiameterM: pipeIdMm / 1000,
        surfaceTensionNm: 0.03,
        pressureBarg: pBarg,
      })
    : null;
  const segTag = (refSeg?.label ?? "Pipe_Bend").replace(/[^A-Za-z0-9_-]/g, "_");

  return {
    caseName: `${segTag}_${isTwoPhase ? "VOF" : "LES"}`,
    domainMode: "internal_pipe_bend",
    solver: isTwoPhase ? "interFoam" : "pimpleFoam",
    turbulence: isTwoPhase ? "kOmegaSST" : "dynamicKEqn",
    inletVelocityMs: [vel, 0, 0],
    kinematicViscosityM2s: nu,
    fluidDensityKgM3: rho,
    ambientTempK: 300,
    surfaceTensionNm: 0.03,
    operatingPressureBarg: pBarg,
    pipeIdMm: Number(pipeIdMm.toFixed(1)),
    bendRadiusRatio: 1.5,
    speedOfSoundMs: c,
    belfroidReferenceFRmsN: slugRef ? Number(slugRef.fRmsN.toFixed(1)) : undefined,
    snappyRefinementLevel: 2,
    boundaryLayerCount: 3,
    maxIterations: 240,
    enableWakeRefinement: true,
  };
}
