import {solveReviewedBranchedAcoustic} from "./reviewedBranchedAcoustic";
import type {ReviewedBranchedAcousticInput} from "@g3d/core-contracts";
import {advancedWorkerAvailable,invokeAdvancedWasm,cancelAdvancedWasm} from "./multiPhysicsWorkerHost";
import {assertWasmHeapSafe,estimateAcousticNetworkBytes} from "./wasmMemoryGuard";
import type {
  AcousticNetworkPort,
  AcousticNetworkResult,
  AcousticNetworkSpec,
  Api618SpeedSweepResult,
  Api618SpeedSweepSpec,
  CompressorCylinderSpec,
  CompressorHarmonicResult,
  Vec3,
} from "@g3d/core-contracts";
import { solveBranchedAcousticNetworkTs, synthesizeCompressorHarmonicsTs } from "./acousticNetworkTs";
import { runApi618SpeedSweepWasmBridge, solveApi618SpeedSweepTs } from "./api618SpeedSweep";
import { ensureRustFeaWasm } from "./wasmSolverWorker";

export { solveBranchedAcousticNetworkTs, synthesizeCompressorHarmonicsTs };

export class AcousticNetworkClient implements AcousticNetworkPort {
  solveReviewedBranchedAcoustic(input:ReviewedBranchedAcousticInput){return solveReviewedBranchedAcoustic(input);}
  cancelAdvancedWasm():boolean{return cancelAdvancedWasm(this);}
  synthesizeCompressorHarmonics(spec: CompressorCylinderSpec): CompressorHarmonicResult {
    return synthesizeCompressorHarmonicsTs(spec);
  }
  solveNetworkFastTs(spec: AcousticNetworkSpec): AcousticNetworkResult {
    return solveBranchedAcousticNetworkTs(spec);
  }
  async solveNetworkWasm(spec: AcousticNetworkSpec): Promise<AcousticNetworkResult> {
    if(advancedWorkerAvailable())return invokeAdvancedWasm<AcousticNetworkResult>(this,"acoustic",spec);
    assertWasmHeapSafe(estimateAcousticNetworkBytes(spec.nodes.length,Math.max(spec.numFreqSteps,spec.discreteFreqsHz?.length??0)));
    const wasm = await ensureRustFeaWasm();
    const raw = wasm.run_branched_acoustic_network_wasm({
      fluid_density_kg_m3: spec.fluidDensityKgM3,
      speed_of_sound_m_s: spec.speedOfSoundMs,
      kinematic_viscosity_m2_s: spec.kinematicViscosityM2s ?? 1.2e-5,
      line_pressure_pa: spec.linePressurePa,
      nodes: spec.nodes.map((n) => ({
        id: n.id, position_m: n.positionM, bc_kind: n.bcKind,
        anechoic_id_mm: n.anechoicIdMm ?? null, bottle_volume_m3: n.bottleVolumeM3 ?? null, dead_leg: n.deadLeg ?? null,
      })),
      pipes: spec.pipes.map((p) => ({
        id: p.id, start_node: p.startNode, end_node: p.endNode, inner_diameter_mm: p.innerDiameterMm,
        length_override_m: p.lengthOverrideM ?? null, damping_factor: p.dampingFactor ?? 0.012,
      })),
      orifices: (spec.orifices ?? []).map((o) => ({
        id: o.id, start_node: o.startNode, end_node: o.endNode,
        resistance_pa_s_m3: o.resistancePaSM3, inertance_kg_m4: o.inertanceKgM4 ?? null,
      })),
      sources: spec.sources.map((s) => ({ node_index: s.nodeIndex, q_re_m3_s: s.qReM3s, q_im_m3_s: s.qImM3s })),
      freq_min_hz: spec.freqMinHz, freq_max_hz: spec.freqMaxHz, num_freq_steps: spec.numFreqSteps,
      discrete_freqs_hz: spec.discreteFreqsHz ?? [],
    });
    return {
      nodeCount: raw.node_count, pipeCount: raw.pipe_count,
      peakFrequencyHz: raw.peak_frequency_hz, peakPulsationPpPa: raw.peak_pulsation_pp_pa,
      peakPulsationPct: raw.peak_pulsation_pct, peakShakingForceN: raw.peak_shaking_force_n,
      passesApi618: Boolean(raw.passes_api618), acousticModesHz: raw.acoustic_modes_hz ?? [],
      nodePeaks: (raw.node_peaks ?? []).map((p: Record<string, unknown>) => ({
        nodeId: p.node_id as string, peakFrequencyHz: p.peak_frequency_hz as number,
        peakPulsationPpPa: p.peak_pulsation_pp_pa as number, peakPulsationPct: p.peak_pulsation_pct as number,
        api618LimitPctAtPeak: p.api618_limit_pct_at_peak as number, passesApi618: Boolean(p.passes_api618),
      })),
      reachPeakForces: (raw.reach_peak_forces ?? []).map((r: Record<string, unknown>) => ({
        pipeId: r.pipe_id as string, peakFrequencyHz: r.peak_frequency_hz as number,
        peakForceN: r.peak_force_n as number, peakForceVecN: r.peak_force_vec_n as Vec3,
      })),
      spectrum: (raw.spectrum ?? []).map((s: Record<string, unknown>) => ({
        frequencyHz: s.frequency_hz as number, maxPulsationPpPa: s.max_pulsation_pp_pa as number,
        maxPulsationPct: s.max_pulsation_pct as number, api618LimitPct: s.api618_limit_pct as number,
        maxShakingForceN: s.max_shaking_force_n as number, nodePpPa: s.node_pp_pa as number[],
      })),
    };
  }
  solveApi618SpeedSweepFastTs(spec: Api618SpeedSweepSpec): Api618SpeedSweepResult {
    return solveApi618SpeedSweepTs(spec);
  }
  solveApi618SpeedSweepWasm(spec: Api618SpeedSweepSpec): Promise<Api618SpeedSweepResult> {
    if(advancedWorkerAvailable())return invokeAdvancedWasm<Api618SpeedSweepResult>(this,"speedSweep",spec);
    return runApi618SpeedSweepWasmBridge(spec);
  }
}
