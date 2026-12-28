import type {WaterHammerMocSpec,WaterHammerMocResult} from "@g3d/core-contracts";
import {validateWaterHammerInput} from "./surgeInputValidation";
import {ensureRustFeaWasm} from "./wasmSolverWorker";
export async function solveWaterHammerMocWasm(s:WaterHammerMocSpec):Promise<WaterHammerMocResult>{
 validateWaterHammerInput(s);const wasm=await ensureRustFeaWasm();
 const r=wasm.run_water_hammer_moc_wasm({pipe_length_m:s.pipeLengthM,inner_diameter_mm:s.innerDiameterMm,wall_thickness_mm:s.wallThicknessMm,pipe_youngs_modulus_pa:s.pipeYoungsModulusPa,fluid_density_kg_m3:s.fluidDensityKgM3,fluid_bulk_modulus_pa:s.fluidBulkModulusPa,wave_speed_override_m_s:s.waveSpeedOverrideMs??null,darcy_friction:s.darcyFriction,reservoir_pressure_pa:s.reservoirPressurePa,initial_velocity_m_s:s.initialVelocityMs,valve_closure_time_s:s.valveClosureTimeS,simulation_time_s:s.simulationTimeS,num_reaches:s.numReaches,vapor_pressure_pa:s.vaporPressurePa??2339});
 return {waveSpeedMs:r.wave_speed_m_s,criticalTime2LaS:r.critical_time_2l_a_s,joukowskySurgePa:r.joukowsky_surge_pa,peakPressurePa:r.peak_pressure_pa,minPressurePa:r.min_pressure_pa,peakThrustN:r.peak_thrust_n,cavitationOccurred:r.cavitation_occurred,dtS:r.dt_s,pressureDatum:r.pressure_datum,vaporFloorGaugePa:r.vapor_floor_gauge_pa,requestedDurationS:r.requested_duration_s,actualDurationS:r.actual_duration_s,history:(r.history??[]).map((x:Record<string,number>)=>({timeS:x.time_s,valvePressurePa:x.valve_pressure_pa,midpointPressurePa:x.midpoint_pressure_pa,valveVelocityMs:x.valve_velocity_m_s,unbalancedThrustN:x.unbalanced_thrust_n}))};
}
