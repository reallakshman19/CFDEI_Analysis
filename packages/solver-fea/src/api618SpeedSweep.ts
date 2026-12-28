import type {
  Api618RpmPoint,
  Api618SpeedSweepResult,
  Api618SpeedSweepSpec,
} from "@g3d/core-contracts";
import {
  solveBranchedAcousticNetworkTs,
  synthesizeCompressorHarmonicsTs,
} from "./acousticNetworkTs";
import { validateAcousticInput } from "./acousticValidation";
import { ensureRustFeaWasm } from "./wasmSolverWorker";

/** Exact TS mirror of Rust `solve_api618_speed_sweep` (API 618 Design Approach 3 Variable-Speed Sweep). */
export function solveApi618SpeedSweepTs(spec: Api618SpeedSweepSpec): Api618SpeedSweepResult {
  if (!Number.isFinite(spec.rpmMin) || !Number.isFinite(spec.rpmMax) || spec.rpmMax <= spec.rpmMin || spec.rpmMin <= 10) {
    throw new Error("API 618 speed sweep requires 10 < rpmMin < rpmMax.");
  }
  if (!Number.isInteger(spec.numRpmSteps) || spec.numRpmSteps < 5 || spec.numRpmSteps > 120 || !Number.isInteger(spec.injectionNodeIndex) || spec.injectionNodeIndex < 0 || spec.injectionNodeIndex >= spec.network.nodes.length || spec.network.nodes[spec.injectionNodeIndex].bcKind === "open") throw new Error("Invalid RPM intervals or injection node.");
  validateAcousticInput({...spec.network,sources:[{nodeIndex:spec.injectionNodeIndex,qReM3s:0,qImM3s:0}]});
  const steps = spec.numRpmSteps;
  const sweep: Api618RpmPoint[] = [];

  for (let i = 0; i <= steps; i += 1) {
    const rpm = spec.rpmMin + (spec.rpmMax - spec.rpmMin) * (i / steps);
    const comp = synthesizeCompressorHarmonicsTs({ ...spec.compressor, rpm });

    let rssSq = 0;
    let maxOrdPct = 0;
    let govOrd = 1;
    let govFreq = comp.fundamentalHz;
    let govLim = 7.0;
    let maxForce = 0;
    let passesRpm = true;

    for (const h of comp.harmonics) {
      if (h.amplitudeM3s < 1e-6) continue;
      const res = solveBranchedAcousticNetworkTs({
        ...spec.network,
        sources: [{
          nodeIndex: spec.injectionNodeIndex,
          qReM3s: h.qReM3s,
          qImM3s: h.qImM3s,
        }],
        freqMinHz: Math.max(0.1, h.frequencyHz - 0.01),
        freqMaxHz: h.frequencyHz + 0.01,
        numFreqSteps: 1,
        discreteFreqsHz: [h.frequencyHz],
      });
      let bestPt = res.spectrum[0];
      for (const pt of res.spectrum) {
        if (Math.abs(pt.frequencyHz - h.frequencyHz) < Math.abs(bestPt.frequencyHz - h.frequencyHz)) {
          bestPt = pt;
        }
      }
      rssSq += bestPt.maxPulsationPct * bestPt.maxPulsationPct;
      if (bestPt.maxShakingForceN > maxForce) maxForce = bestPt.maxShakingForceN;
      if (bestPt.maxPulsationPct > bestPt.api618LimitPct) passesRpm = false;
      if (bestPt.maxPulsationPct > maxOrdPct) {
        maxOrdPct = bestPt.maxPulsationPct;
        govOrd = h.order;
        govFreq = h.frequencyHz;
        govLim = bestPt.api618LimitPct;
      }
    }

    const rssPct = Math.sqrt(rssSq);
    if (rssPct > 7.0) passesRpm = false;
    sweep.push({
      rpm: Number(rpm.toFixed(1)),
      fundamentalHz: Number(comp.fundamentalHz.toFixed(3)),
      governingOrder: govOrd,
      governingFreqHz: Number(govFreq.toFixed(2)),
      rssPulsationPct: Number(rssPct.toFixed(3)),
      maxOrderPulsationPct: Number(maxOrdPct.toFixed(3)),
      api618LimitPct: Number(govLim.toFixed(3)),
      maxShakingForceN: Number(maxForce.toFixed(1)),
      passesApi618: passesRpm,
    });
  }

  let worstRpm = sweep[0].rpm, worstOrd = sweep[0].governingOrder, worstPct = 0, worstForce = 0;
  let passesAll = true;
  const criticalRpms: number[] = [];

  for (const pt of sweep) {
    if (!pt.passesApi618) { passesAll = false; criticalRpms.push(pt.rpm); }
    if (pt.maxOrderPulsationPct > worstPct) { worstPct = pt.maxOrderPulsationPct; worstRpm = pt.rpm; worstOrd = pt.governingOrder; }
    if (pt.maxShakingForceN > worstForce) worstForce = pt.maxShakingForceN;
  }

  return {
    worstRpm,
    worstOrder: worstOrd,
    worstPulsationPct: worstPct,
    worstShakingForceN: worstForce,
    passesAllSpeeds: passesAll,
    criticalRpms,
    sweep,
  };
}

export async function runApi618SpeedSweepWasmBridge(spec: Api618SpeedSweepSpec): Promise<Api618SpeedSweepResult> {
  const wasm = await ensureRustFeaWasm();
  const raw = wasm.run_api618_speed_sweep_wasm({
    network: {
      fluid_density_kg_m3: spec.network.fluidDensityKgM3,
      speed_of_sound_m_s: spec.network.speedOfSoundMs,
      kinematic_viscosity_m2_s: spec.network.kinematicViscosityM2s ?? 1.2e-5,
      line_pressure_pa: spec.network.linePressurePa,
      nodes: spec.network.nodes.map((n) => ({
        id: n.id, position_m: n.positionM, bc_kind: n.bcKind,
        anechoic_id_mm: n.anechoicIdMm ?? null, bottle_volume_m3: n.bottleVolumeM3 ?? null, dead_leg: n.deadLeg ?? null,
      })),
      pipes: spec.network.pipes.map((p) => ({
        id: p.id, start_node: p.startNode, end_node: p.endNode, inner_diameter_mm: p.innerDiameterMm,
        length_override_m: p.lengthOverrideM ?? null, damping_factor: p.dampingFactor ?? 0.012,
      })),
      orifices: (spec.network.orifices ?? []).map((o) => ({
        id: o.id, start_node: o.startNode, end_node: o.endNode,
        resistance_pa_s_m3: o.resistancePaSM3, inertance_kg_m4: o.inertanceKgM4 ?? null,
      })),
      sources: [],
      freq_min_hz: spec.network.freqMinHz, freq_max_hz: spec.network.freqMaxHz,
      num_freq_steps: spec.network.numFreqSteps, discrete_freqs_hz: [],
    },
    compressor: {
      rpm: spec.compressor.rpm, bore_mm: spec.compressor.boreMm, stroke_mm: spec.compressor.strokeMm,
      rod_diameter_mm: spec.compressor.rodDiameterMm, conrod_length_mm: spec.compressor.conrodLengthMm,
      double_acting: spec.compressor.doubleActing, clearance_fraction: spec.compressor.clearanceFraction,
      pressure_ratio: spec.compressor.pressureRatio, gamma: spec.compressor.gamma,
      throw_phases_deg: spec.compressor.throwPhasesDeg, max_harmonic_order: spec.compressor.maxHarmonicOrder,
    },
    injection_node_index: spec.injectionNodeIndex,
    rpm_min: spec.rpmMin,
    rpm_max: spec.rpmMax,
    num_rpm_steps: spec.numRpmSteps,
  });

  return {
    worstRpm: raw.worst_rpm,
    worstOrder: raw.worst_order,
    worstPulsationPct: raw.worst_pulsation_pct,
    worstShakingForceN: raw.worst_shaking_force_n,
    passesAllSpeeds: Boolean(raw.passes_all_speeds),
    criticalRpms: raw.critical_rpms ?? [],
    sweep: (raw.sweep ?? []).map((p: Record<string, unknown>) => ({
      rpm: p.rpm as number,
      fundamentalHz: p.fundamental_hz as number,
      governingOrder: p.governing_order as number,
      governingFreqHz: p.governing_freq_hz as number,
      rssPulsationPct: p.rss_pulsation_pct as number,
      maxOrderPulsationPct: p.max_order_pulsation_pct as number,
      api618LimitPct: p.api618_limit_pct as number,
      maxShakingForceN: p.max_shaking_force_n as number,
      passesApi618: Boolean(p.passes_api618),
    })),
  };
}
