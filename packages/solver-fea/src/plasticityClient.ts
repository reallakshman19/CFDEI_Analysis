import {advancedWorkerAvailable,invokeAdvancedWasm,cancelAdvancedWasm} from "./multiPhysicsWorkerHost";
import {assertWasmHeapSafe,estimateTetSolidSolveBytes} from "./wasmMemoryGuard";
import type {
  AsmeLocalStrainCheck,
  J2HardeningSpec,
  LoadStepPoint,
  PlasticityPort,
  PlasticityStudyRequest,
  PlasticityStudyResult,
  ThickCylinderLimitRequest,
  ThickCylinderLimitResult,
} from "@g3d/core-contracts";
import { buildRustSolveConfig } from "./rustConfigAdapter";
import { ensureRustFeaWasm } from "./wasmSolverWorker";

export function evalHardeningStressPa(
  youngsModulusPa: number,
  sy0Pa: number,
  hardening: J2HardeningSpec,
  peeq: number
): number {
  const p = Math.max(0, peeq);
  if (hardening.kind === "perfectly_plastic") return sy0Pa;
  if (hardening.kind === "linear_isotropic") {
    const et = Math.max(0, Math.min(youngsModulusPa * 0.999, hardening.tangentModulusPa));
    const h = et > 0 ? (youngsModulusPa * et) / (youngsModulusPa - et) : 0;
    return sy0Pa + h * p;
  }
  const sInf = Math.max(sy0Pa, hardening.saturationStressPa);
  const d = Math.max(0, hardening.exponentDelta);
  return sy0Pa + Math.max(0, hardening.linearHPa) * p + (sInf - sy0Pa) * (1 - Math.exp(-d * p));
}

export function sampleHardeningCurveTs(
  youngsModulusPa: number,
  yieldStrengthPa: number,
  hardening: J2HardeningSpec,
  maxTotalStrain = 0.05
): Array<{ strain: number; stressMpa: number }> {
  const epsY = yieldStrengthPa / Math.max(1e6, youngsModulusPa);
  const pts: Array<{ strain: number; stressMpa: number }> = [
    { strain: 0, stressMpa: 0 },
    { strain: epsY, stressMpa: yieldStrengthPa / 1e6 },
  ];
  const nPost = 28;
  const maxPeeq = Math.max(0.005, maxTotalStrain - epsY);
  for (let i = 1; i <= nPost; i += 1) {
    const peeq = (maxPeeq * i) / nPost;
    const sigPa = evalHardeningStressPa(youngsModulusPa, yieldStrengthPa, hardening, peeq);
    pts.push({ strain: sigPa / youngsModulusPa + peeq, stressMpa: sigPa / 1e6 });
  }
  return pts;
}

/**
 * ASME Section VIII Div. 2 Part 5 (Table 5.7) Local Failure Triaxiality Strain Limit:
 *   eps_L = eps_Lu * exp( - (alpha_sl / (1 + m2)) * (triaxiality - 1/3) )
 */
export function evaluateAsmeLocalStrainLimitTs(
  triaxialityRatio: number,
  maxPeeq: number,
  materialClass: "carbon_steel" | "stainless_304_316" | "aluminum_6061"
): AsmeLocalStrainCheck {
  const params: Record<typeof materialClass, { epsLu: number; m2: number; alphaSl: number }> = {
    carbon_steel:      { epsLu: 0.25, m2: 0.22, alphaSl: 2.2 },
    stainless_304_316: { epsLu: 0.45, m2: 0.45, alphaSl: 0.6 },
    aluminum_6061:     { epsLu: 0.12, m2: 0.15, alphaSl: 2.2 },
  };
  const { epsLu, m2, alphaSl } = params[materialClass];
  const triaxClamped = Math.max(-0.5, Math.min(3.5, triaxialityRatio));
  const localLimit = epsLu * Math.exp(-(alphaSl / (1 + m2)) * (triaxClamped - 1 / 3));
  return {
    triaxialityRatio: Number(triaxClamped.toFixed(3)),
    uniaxialStrainLimit: epsLu,
    localStrainLimit: Number(localLimit.toFixed(4)),
    formingFactorAlphaSl: alphaSl,
    passesLocalFailure: maxPeeq <= localLimit,
  };
}

export function computeLameHillReferenceTs(
  innerRadiusM: number,
  outerRadiusM: number,
  yieldStrengthPa: number
): { lameInitialYieldMpa: number; hillPlasticCollapseMpa: number } {
  const k = Math.max(1.01, outerRadiusM / Math.max(1e-4, innerRadiusM));
  const syMpa = yieldStrengthPa / 1e6;
  return {
    lameInitialYieldMpa: Number(((syMpa / Math.sqrt(3)) * (1 - 1 / (k * k))).toFixed(3)),
    hillPlasticCollapseMpa: Number(((2 / Math.sqrt(3)) * syMpa * Math.log(k)).toFixed(3)),
  };
}

function toRustHardening(h: J2HardeningSpec) {
  if (h.kind === "perfectly_plastic") return { kind: "perfectly_plastic" };
  if (h.kind === "linear_isotropic") return { kind: "linear_isotropic", tangent_modulus_pa: h.tangentModulusPa };
  return {
    kind: "voce_saturation",
    linear_h_pa: h.linearHPa,
    saturation_stress_pa: h.saturationStressPa,
    exponent_delta: h.exponentDelta,
  };
}

function mapLoadCurve(raw: Array<Record<string, number>>): LoadStepPoint[] {
  return (raw ?? []).map((p) => ({
    stepIndex: p.step_index,
    loadFactor: p.load_factor,
    maxDispM: p.max_disp_m,
    maxVonMisesPa: p.max_von_mises_pa,
    maxPeeq: p.max_peeq,
    yieldedGpFraction: p.yielded_gp_fraction,
    newtonIters: p.newton_iters,
    finalResidualRel: p.final_residual_rel,
  }));
}

export class PlasticityClient implements PlasticityPort {
  cancelAdvancedWasm():boolean{return cancelAdvancedWasm(this);}
  sampleHardeningCurve(e: number, sy: number, h: J2HardeningSpec, maxEps = 0.05) {
    return sampleHardeningCurveTs(e, sy, h, maxEps);
  }
  evaluateAsmeLocalStrainLimit(triax: number, peeq: number, mat: "carbon_steel" | "stainless_304_316" | "aluminum_6061") {
    return evaluateAsmeLocalStrainLimitTs(triax, peeq, mat);
  }
  computeLameHillReference(ri: number, ro: number, sy: number) {
    return computeLameHillReferenceTs(ri, ro, sy);
  }

  async solveThickCylinderLimitLoad(req: ThickCylinderLimitRequest): Promise<ThickCylinderLimitResult> {
    if(advancedWorkerAvailable())return invokeAdvancedWasm<ThickCylinderLimitResult>(this,"plasticCylinder",req);
    const wasm = await ensureRustFeaWasm();
    const raw = wasm.run_thick_cylinder_limit_load_wasm({
      inner_radius_m: req.innerRadiusM,
      outer_radius_m: req.outerRadiusM,
      youngs_modulus_pa: req.youngsModulusPa,
      poissons_ratio: req.poissonsRatio,
      yield_strength_pa: req.yieldStrengthPa,
      hardening: toRustHardening(req.hardening),
      design_pressure_pa: req.designPressurePa,
      target_load_factor: req.targetLoadFactor,
      num_load_steps: req.numLoadSteps,
      radial_divisions: req.radialDivisions ?? 5,
      asme_required_margin: req.asmeRequiredMargin ?? 1.5,
    });
    return {
      dofCount: raw.dof_count,
      lameInitialYieldMpa: raw.lame_initial_yield_mpa,
      hillPlasticCollapseMpa: raw.hill_plastic_collapse_mpa,
      achievedPressureMpa: raw.achieved_pressure_mpa,
      achievedLoadFactor: raw.achieved_load_factor,
      firstYieldPressureMpa: raw.first_yield_pressure_mpa ?? undefined,
      maxRadialDispMm: raw.max_radial_disp_mm,
      maxPeeq: raw.max_peeq,
      maxTriaxiality: raw.max_triaxiality,
      collapseDetected: Boolean(raw.collapse_detected),
      asmeLimitLoadPasses: Boolean(raw.asme_limit_load_passes),
      totalNewtonIters: raw.total_newton_iters,
      loadCurve: mapLoadCurve(raw.load_curve),
    };
  }

  async solveMeshPlasticity(req: PlasticityStudyRequest): Promise<PlasticityStudyResult> {
    if(advancedWorkerAvailable())return invokeAdvancedWasm<PlasticityStudyResult>(this,"plasticMesh",req);
    assertWasmHeapSafe(estimateTetSolidSolveBytes(req.mesh.qualityStats.nodeCount,req.mesh.qualityStats.elementCount,req.mesh.elementType,"j2_plasticity"));
    const wasm = await ensureRustFeaWasm();
    const baseCfg = buildRustSolveConfig(req.doc, req.study, req.mesh);
    const connU32 = new Uint32Array(
      req.mesh.elementConn.buffer,
      req.mesh.elementConn.byteOffset,
      req.mesh.elementConn.length
    );
    const handle = wasm.run_j2_plasticity_wasm(req.mesh.nodeCoordsF64, connU32, {
      element_type: baseCfg.element_type,
      material: baseCfg.material,
      hardening: toRustHardening(req.hardening),
      constraints: baseCfg.constraints,
      loads: baseCfg.loads,
      target_load_factor: req.targetLoadFactor,
      num_load_steps: req.numLoadSteps,
      max_newton_iters: 18,
      force_rel_tol: 1e-6,
      max_cutbacks: 6,
      asme_required_margin: req.asmeRequiredMargin ?? 1.5,
      num_threads: null,
    });
    try {
      const s = handle.summary();
      return {
        dofCount: s.dof_count,
        reachedTargetLoad: Boolean(s.reached_target_load),
        collapseDetected: Boolean(s.collapse_detected),
        achievedLoadFactor: s.achieved_load_factor,
        firstYieldLoadFactor: s.first_yield_load_factor ?? undefined,
        maxDisplacementM: s.max_displacement_m,
        maxVonMisesPa: s.max_von_mises_pa,
        maxPeeq: s.max_peeq,
        maxTriaxiality: s.max_triaxiality,
        asmeLimitLoadPasses: Boolean(s.asme_limit_load_passes),
        totalNewtonIters: s.total_newton_iters,
        loadCurve: mapLoadCurve(s.load_curve),
        nodalDispF32: handle.take_displacements(),
        nodalVonMisesF32: handle.take_von_mises(),
        nodalPeeqF32: handle.take_peeq(),
        nodalTriaxialityF32: handle.take_triaxiality(),
      };
    } finally {
      handle.free();
    }
  }
}
