import {advancedWorkerAvailable,invokeAdvancedWasm,cancelAdvancedWasm} from "./multiPhysicsWorkerHost";
import type {
  AsmePcc1BoltCheck,
  BoltedFlangeSubmodelResult,
  BoltedFlangeSubmodelSpec,
  ContactMpcPort,
  PipeShoeContactResult,
  PipeShoeContactSpec,
  RadialContactProfilePoint,
} from "@g3d/core-contracts";
import { ensureRustFeaWasm } from "./wasmSolverWorker";

/**
 * Instant ASME PCC-1 / VDI 2230 analytical pre-check for bolted flange joint seating,
 * joint stiffness ratio C = k_b / (k_b + k_g), and bolt tensile utilization.
 */
export function evaluateAsmePcc1EstimateTs(
  spec: BoltedFlangeSubmodelSpec,
  boltRootDiameterMm = 20.0
): AsmePcc1BoltCheck {
  const nBolts = Math.max(4, Math.round(spec.numBolts));
  const aBoltOneM2 = Math.PI * 0.25 * Math.pow(Math.max(4, boltRootDiameterMm) * 0.001, 2);
  const totalBoltAreaMm2 = aBoltOneM2 * nBolts * 1e6;

  const rIn = Math.max(0.01, spec.innerRadiusM);
  const rGask = Math.max(rIn + 0.005, spec.gasketOuterRadiusM);
  const gasketAreaM2 = Math.PI * (rGask * rGask - rIn * rIn);
  const kGaskPerBolt = (spec.gasketStiffnessNm3 * gasketAreaM2) / nBolts;
  const cFactor = spec.boltStiffnessNm / Math.max(1.0, spec.boltStiffnessNm + kGaskPerBolt);

  const fHydroTotN = spec.internalPressurePa * Math.PI * rIn * rIn + spec.externalAxialTensionN;
  const fPreTotN = spec.boltPreloadN * nBolts;
  const fOpBoltN = Math.max(0, spec.boltPreloadN + cFactor * (fHydroTotN / nBolts));
  const fGaskOpTotN = Math.max(0, fOpBoltN * nBolts - fHydroTotN);

  return {
    totalBoltAreaMm2: Number(totalBoltAreaMm2.toFixed(1)),
    gasketAreaMm2: Number((gasketAreaM2 * 1e6).toFixed(1)),
    hydrostaticEndForceKn: Number((fHydroTotN / 1000).toFixed(2)),
    initialGasketStressMpa: Number((fPreTotN / Math.max(1e-8, gasketAreaM2) / 1e6).toFixed(2)),
    operatingGasketStressMpa: Number((fGaskOpTotN / Math.max(1e-8, gasketAreaM2) / 1e6).toFixed(2)),
    boltTensileStressMpa: Number((fOpBoltN / Math.max(1e-8, aBoltOneM2) / 1e6).toFixed(1)),
    jointStiffnessFactorC: Number(cFactor.toFixed(4)),
    estimatedOperatingBoltKn: Number((fOpBoltN / 1000).toFixed(2)),
  };
}

export function evaluateShoeBreakawayEstimateTs(spec: PipeShoeContactSpec): {
  predictedState: "STICK" | "SLIDING" | "LIFT_OFF";
  breakawayForceKn: number;
  netDrivingForceKn: number;
} {
  if (spec.verticalLoadN >= 0) {
    return {
      predictedState: "LIFT_OFF",
      breakawayForceKn: 0,
      netDrivingForceKn: Number((Math.abs(spec.lateralLoadN) / 1000).toFixed(2)),
    };
  }
  const nDown = -spec.verticalLoadN;
  const fBreak = Math.max(0, spec.frictionMu) * nDown;
  const fLat = Math.abs(spec.lateralLoadN);
  return {
    predictedState: fLat > fBreak ? "SLIDING" : "STICK",
    breakawayForceKn: Number((fBreak / 1000).toFixed(2)),
    netDrivingForceKn: Number((Math.max(0, fLat - fBreak) / 1000).toFixed(2)),
  };
}

export class ContactMpcClient implements ContactMpcPort {
  cancelAdvancedWasm():boolean{return cancelAdvancedWasm(this);}
  evaluateAsmePcc1Estimate(spec: BoltedFlangeSubmodelSpec, boltRootDiameterMm = 20.0): AsmePcc1BoltCheck {
    return evaluateAsmePcc1EstimateTs(spec, boltRootDiameterMm);
  }

  evaluateShoeBreakawayEstimate(spec: PipeShoeContactSpec) {
    return evaluateShoeBreakawayEstimateTs(spec);
  }

  async solveBoltedFlangeSubmodel(spec: BoltedFlangeSubmodelSpec): Promise<BoltedFlangeSubmodelResult> {
    if(advancedWorkerAvailable())return invokeAdvancedWasm<BoltedFlangeSubmodelResult>(this,"flange",spec);
    const wasm = await ensureRustFeaWasm();
    const raw = wasm.run_bolted_flange_contact_wasm({
      inner_radius_m: spec.innerRadiusM,
      outer_radius_m: spec.outerRadiusM,
      gasket_outer_radius_m: spec.gasketOuterRadiusM,
      bolt_circle_radius_m: spec.boltCircleRadiusM,
      flange_thickness_m: spec.flangeThicknessM,
      num_bolts: spec.numBolts,
      bolt_preload_n: spec.boltPreloadN,
      bolt_stiffness_n_m: spec.boltStiffnessNm,
      gasket_stiffness_n_m3: spec.gasketStiffnessNm3,
      internal_pressure_pa: spec.internalPressurePa,
      external_axial_tension_n: spec.externalAxialTensionN,
      min_gasket_seating_mpa: spec.minGasketSeatingMpa,
    });
    const radialProfile: RadialContactProfilePoint[] = (raw.radial_profile ?? []).map((p: Record<string, number>) => ({
      radiusMm: p.radius_mm,
      contactPressureMpa: p.contact_pressure_mpa,
      axialGapMm: p.axial_gap_mm,
    }));
    return {
      dofCount: raw.dof_count,
      converged: Boolean(raw.converged),
      boltPreloadKn: raw.bolt_preload_kn,
      boltOperatingKn: raw.bolt_operating_kn,
      pryingIncreasePct: raw.prying_increase_pct,
      gasketAvgPressureMpa: raw.gasket_avg_pressure_mpa,
      gasketMinPressureMpa: raw.gasket_min_pressure_mpa,
      gasketMaxPressureMpa: raw.gasket_max_pressure_mpa,
      gasketLiftoffFraction: raw.gasket_liftoff_fraction,
      maxFlangeVmMpa: raw.max_flange_vm_mpa,
      passesLeakTightness: Boolean(raw.passes_leak_tightness),
      radialProfile,
    };
  }

  async solvePipeShoeSubmodel(spec: PipeShoeContactSpec): Promise<PipeShoeContactResult> {
    if(advancedWorkerAvailable())return invokeAdvancedWasm<PipeShoeContactResult>(this,"shoe",spec);
    const wasm = await ensureRustFeaWasm();
    const raw = wasm.run_pipe_shoe_liftoff_wasm({
      shoe_length_m: spec.shoeLengthM,
      shoe_width_m: spec.shoeWidthM,
      shoe_height_m: spec.shoeHeightM,
      friction_mu: spec.frictionMu,
      vertical_load_n: spec.verticalLoadN,
      lateral_load_n: spec.lateralLoadN,
      pipe_lateral_stiffness_n_m: spec.pipeLateralStiffnessNm,
    });
    return {
      dofCount: raw.dof_count,
      converged: Boolean(raw.converged),
      stateLabel: raw.state_label as PipeShoeContactResult["stateLabel"],
      normalReactionKn: raw.normal_reaction_kn,
      frictionReactionKn: raw.friction_reaction_kn,
      coulombBreakawayKn: raw.coulomb_breakaway_kn,
      maxLateralDispMm: raw.max_lateral_disp_mm,
      maxLiftoffGapMm: raw.max_liftoff_gap_mm,
      maxPenetrationMm: raw.max_penetration_mm,
      maxVonMisesMpa: raw.max_von_mises_mpa,
    };
  }
}
