import type { SurgeNetworkResult, SurgeNetworkSpec, Vec3 } from "@g3d/core-contracts";
import { validateSurgeInput } from "./surgeInputValidation";
import { ensureRustFeaWasm } from "./wasmSolverWorker";

export async function runSurgeNetworkWasmBridge(spec: SurgeNetworkSpec): Promise<SurgeNetworkResult> {
  validateSurgeInput(spec);
  const wasm = await ensureRustFeaWasm();
  const raw = wasm.run_branched_surge_network_wasm({
    fluid_density_kg_m3: spec.fluidDensityKgM3,
    fluid_bulk_modulus_pa: spec.fluidBulkModulusPa,
    pipe_youngs_modulus_pa: spec.pipeYoungsModulusPa,
    vapor_pressure_pa: spec.vaporPressurePa,
    initial_ref_pressure_pa: spec.initialRefPressurePa,
    simulation_time_s: spec.simulationTimeS,
    min_reaches_shortest_pipe: spec.minReachesShortestPipe,
    enable_dvcm: spec.enableDvcm,
    nodes: spec.nodes.map((n) => ({
      id: n.id, position_m: n.positionM, kind: n.kind,
      reservoir_pressure_pa: n.reservoirPressurePa ?? null,
      reservoir_step_pressure_pa: n.reservoirStepPressurePa ?? null,
      valve: n.valve ? {
        downstream_pressure_pa: n.valve.downstreamPressurePa,
        close_start_s: n.valve.closeStartS, close_duration_s: n.valve.closeDurationS,
        closure_exponent: n.valve.closureExponent ?? 1.0,
      } : null,
      pump: n.pump ? {
        suction_pressure_pa: n.pump.suctionPressurePa, rated_head_m: n.pump.ratedHeadM,
        shutoff_head_m: n.pump.shutoffHeadM, rated_flow_m3_s: n.pump.ratedFlowM3s,
        rated_rpm: n.pump.ratedRpm, inertia_kg_m2: n.pump.inertiaKgM2,
        trip_time_s: n.pump.tripTimeS, has_check_valve: n.pump.hasCheckValve,
        use_suter_4quadrant: n.pump.useSuter4Quadrant ?? false,
      } : null,
      surge_vessel: n.surgeVessel ? {
        initial_gas_volume_m3: n.surgeVessel.initialGasVolumeM3,
        polytropic_exponent: n.surgeVessel.polytropicExponent,
        orifice_loss_coeff: n.surgeVessel.orificeLossCoeff,
      } : null,
      air_valve: n.airValve ? { inflow_orifice_mm: n.airValve.inflowOrificeMm, outflow_orifice_mm: n.airValve.outflowOrificeMm, cd: n.airValve.cd ?? 0.65 } : null,
      relief_valve: n.reliefValve ? { set_pressure_pa: n.reliefValve.setPressurePa, full_open_pressure_pa: n.reliefValve.fullOpenPressurePa, full_open_flow_m3_s: n.reliefValve.fullOpenFlowM3s } : null,
    })),
    pipes: spec.pipes.map((p) => ({
      id: p.id, start_node: p.startNode, end_node: p.endNode,
      inner_diameter_mm: p.innerDiameterMm, wall_thickness_mm: p.wallThicknessMm,
      length_override_m: p.lengthOverrideM ?? null, darcy_friction: p.darcyFriction,
      initial_flow_m3_s: p.initialFlowM3s, wave_speed_override_m_s: p.waveSpeedOverrideMs ?? null,
      has_check_valve: Boolean(p.hasCheckValve), check_valve_slam_vel_m_s: p.checkValveSlamVelMs ?? null,
    })),
  });

  return {
    nodeCount: raw.node_count, pipeCount: raw.pipe_count, dtS: raw.dt_s, totalSteps: raw.total_steps,
    peakPressurePa: raw.peak_pressure_pa, minPressurePa: raw.min_pressure_pa,
    maxVaporCavityLiters: raw.max_vapor_cavity_liters, peakBendThrustN: raw.peak_bend_thrust_n,
    cavitationOccurred: Boolean(raw.cavitation_occurred),
    nodeEnvelopes: (raw.node_envelopes ?? []).map((n: Record<string, unknown>) => ({
      nodeId: n.node_id as string, maxPressurePa: n.max_pressure_pa as number,
      minPressurePa: n.min_pressure_pa as number, maxVaporCavityLiters: n.max_vapor_cavity_liters as number,
      peakUnbalancedForceN: n.peak_unbalanced_force_n as number, peakForceVecN: n.peak_force_vec_n as Vec3,
      cavitated: Boolean(n.cavitated),
    })),
    reachEnvelopes: (raw.reach_envelopes ?? []).map((r: Record<string, unknown>) => ({
      pipeId: r.pipe_id as string, waveSpeedMs: r.wave_speed_m_s as number, nominalWaveSpeedMs:r.nominal_wave_speed_m_s as number,waveSpeedAdjustmentPct:r.wave_speed_adjustment_pct as number, numReaches: r.num_reaches as number,
      maxPressurePa: r.max_pressure_pa as number, minPressurePa: r.min_pressure_pa as number,
      peakAxialThrustN: r.peak_axial_thrust_n as number, checkValveSlammed: Boolean(r.check_valve_slammed),
    })),
    history: (raw.history ?? []).map((s: Record<string, unknown>) => ({
      timeS: s.time_s as number, maxNetworkPressurePa: s.max_network_pressure_pa as number,
      minNetworkPressurePa: s.min_network_pressure_pa as number,
      totalVaporCavityLiters: s.total_vapor_cavity_liters as number,
      maxBendThrustN: s.max_bend_thrust_n as number, pumpSpeedRatio: s.pump_speed_ratio as number,
      surgeVesselGasVolM3: s.surge_vessel_gas_vol_m3 as number, nodePressuresPa: s.node_pressures_pa as number[],nodePressureTractionN:s.node_pressure_traction_n as Vec3[],
    })),
  };
}
