import {stationSolve} from "./teeStations";
import {advancedWorkerAvailable,invokeAdvancedWasm,cancelAdvancedWasm} from "./multiPhysicsWorkerHost";
import {assertWasmHeapSafe,estimateShellSubmodelBytes} from "./wasmMemoryGuard";
import type {
  Iec60534AcousticSpec,
  Iec60534SpectrumResult,
  ShellModalBandMode,
  TeeAiv3dPsdRequest,
  TeeAiv3dPsdResult,
  TeeAivPolarFatigueAngle,
  TeeAivPsdFreqPoint,
  TeeModalBandRequest,
  TeeModalBandResult,
  TeeSubmodelMeshPayload,
  TeeSubmodelMeshSpec,
  TeeSubmodelPort,
  TeeSubmodelStaticRequest,
  TeeSubmodelStaticResult,
  TeeWeldHotspotAngle,
} from "@g3d/core-contracts";
import { ensureRustFeaWasm } from "./wasmSolverWorker";
import { computeIec60534SpectrumTs } from "./iec60534Engine";

/**
 * Exact TypeScript geometric mirror of Rust `generate_conformal_pipe_tee_mesh`
 * so the 3D conformal O-grid quad shell mesh renders live in Three.js as the engineer edits
 * dimensions, and topology can be falsified deterministically in Vitest.
 */
export function buildConformalTeePreviewMeshTs(spec: TeeSubmodelMeshSpec, extended = false): TeeSubmodelMeshPayload {
  const tH = spec.headerWallMm * 0.001;
  const tB = spec.branchWallMm * 0.001;
  const rH = 0.5 * (spec.headerOdMm * 0.001 - tH);
  const rB = 0.5 * (spec.branchOdMm * 0.001 - tB);
  if (tH <= 1e-4 || tB <= 1e-4 || rH <= tH || rB <= tB) {
    throw new Error("Invalid header or branch OD/wall thickness.");
  }
  const useExtended=extended && rB>=0.88*rH;
  if(useExtended&&(!Number.isFinite(rB)||!Number.isFinite(rH)||rB>rH*(1+1e-12)))throw Error("Extended tee branch mean radius exceeds header.");
  if (!extended && rB >= 0.88 * rH) {
    throw new Error("Conformal O-grid tee requires branch mean radius < 0.88 * header mean radius.");
  }

  const lH = Math.max(spec.headerLengthM, rB * 5);
  const lB = Math.max(spec.branchLengthM, rB * 2);
  const nCircRaw = Math.max(16, Math.min(64, Math.round(spec.nCirc ?? 24)));
  const nCirc = Math.ceil(nCircRaw / 8) * 8;
  const q = nCirc / 4;
  const m = nCirc / 8;

  const nRings = Math.max(4, Math.min(16, Math.round(spec.nRings ?? 6)));
  const nBack = Math.max(4, Math.min(24, Math.round(spec.nBack ?? 8)));
  const nEnd = Math.max(2, Math.min(16, Math.round(spec.nEnd ?? 4)));
  const nBranch = Math.max(4, Math.min(16, Math.round(spec.nBranch ?? 6)));

  const tPad = Math.max(0, spec.padThicknessMm ?? 0) * 0.001;
  const padOuterR = Math.max(0, spec.padOuterRadiusMm ?? 0) * 0.001;

  const limit=useExtended?1:0.999;
  const phiIntMax = Math.asin(Math.max(-limit, Math.min(limit, rB / rH)));
  const sIntMax = rH * phiIntMax;
  const sPatch = Math.min(rH * Math.PI * (useExtended?0.84:0.62), Math.max(sIntMax + 2.5 * tH, sIntMax * (useExtended?1.38:1.65)));
  const xPatch = Math.min(lH * (useExtended?0.42:0.4), Math.max(rB + 2.5 * tH, rB * (useExtended?1.65:1.75)));

  const drRef = Math.max(1e-4, Math.min(xPatch - rB, sPatch - sIntMax));
  const u04 = Math.min(0.22, (0.4 * tH) / drRef);
  const u10 = Math.max(u04 + 0.04, Math.min(0.5, (1.0 * tH) / drRef));
  const ringU = [0, u04, u10];
  const rem = nRings - 2;
  for (let k = 1; k <= rem; k += 1) ringU.push(u10 + (1 - u10) * (k / rem));

  const outerRect = (icIn: number): [number, number] => {
    const ic = icIn % nCirc;
    if (ic <= m) return [xPatch, (ic / m) * sPatch];
    if (ic <= 3 * m) return [xPatch * (1 - 2 * ((ic - m) / (2 * m))), sPatch];
    if (ic <= 5 * m) return [-xPatch, sPatch * (1 - 2 * ((ic - 3 * m) / (2 * m)))];
    if (ic <= 7 * m) return [-xPatch * (1 - 2 * ((ic - 5 * m) / (2 * m))), -sPatch];
    return [xPatch, -sPatch * (1 - (ic - 7 * m) / m)];
  };

  const headerXyz = (x: number, s: number): [number, number, number] => {
    const phi = s / rH;
    return [x, rH * Math.cos(phi), rH * Math.sin(phi)];
  };

  const coords: number[] = [];
  const quads: number[] = [];
  const elemThick: number[] = [];
  const elemRegion: number[] = [];

  const addNode = (p: [number, number, number]): number => {
    const id = coords.length / 3;
    coords.push(p[0], p[1], p[2]);
    return id;
  };

  // 1. Header O-grid rings
  const ringNodes: number[][] = [];
  for (const u of ringU) {
    const row: number[] = [];
    for (let ic = 0; ic < nCirc; ic += 1) {
      const a = (2 * Math.PI * ic) / nCirc;
      const xIn = rB * Math.cos(a);
      const sIn = rH * Math.asin(Math.max(-limit, Math.min(limit, (rB * Math.sin(a)) / rH)));
      const [xOut, sOut] = outerRect(ic);
      row.push(addNode(headerXyz((1 - u) * xIn + u * xOut, (1 - u) * sIn + u * sOut)));
    }
    ringNodes.push(row);
  }

  for (let ir = 0; ir < nRings; ir += 1) {
    const rMid = rB + 0.5 * (ringU[ir] + ringU[ir + 1]) * drRef;
    const onPad = tPad > 1e-6 && padOuterR > rB && rMid <= padOuterR;
    for (let ic = 0; ic < nCirc; ic += 1) {
      const icN = (ic + 1) % nCirc;
      quads.push(ringNodes[ir][ic], ringNodes[ir][icN], ringNodes[ir + 1][icN], ringNodes[ir + 1][ic]);
      elemThick.push(onPad ? tH + tPad : tH);
      elemRegion.push(onPad ? 1 : 0);
    }
  }

  // 2. Back of header
  const outer = ringNodes[nRings];
  const sBackStart = sPatch;
  const sBackEnd = 2 * Math.PI * rH - sPatch;
  const backGrid: number[][] = [];
  for (let ib = 0; ib <= nBack; ib += 1) {
    if (ib === 0) backGrid.push(Array.from({ length: q + 1 }, (_, ix) => outer[m + ix]));
    else if (ib === nBack) backGrid.push(Array.from({ length: q + 1 }, (_, ix) => outer[7 * m - ix]));
    else {
      const s = sBackStart + (ib / nBack) * (sBackEnd - sBackStart);
      backGrid.push(Array.from({ length: q + 1 }, (_, ix) => addNode(headerXyz(xPatch * (1 - (2 * ix) / q), s))));
    }
  }
  for (let ib = 0; ib < nBack; ib += 1) {
    for (let ix = 0; ix < q; ix += 1) {
      quads.push(backGrid[ib][ix], backGrid[ib][ix + 1], backGrid[ib + 1][ix + 1], backGrid[ib + 1][ix]);
      elemThick.push(tH); elemRegion.push(0);
    }
  }

  // 3. +X and -X end barrels
  const ringPosX = [...Array.from({ length: q + 1 }, (_, k) => outer[(7 * m + k) % nCirc]), ...Array.from({ length: nBack - 1 }, (_, i) => backGrid[i + 1][0])];
  const ringNegX = [...Array.from({ length: q + 1 }, (_, k) => outer[5 * m - k]), ...Array.from({ length: nBack - 1 }, (_, i) => backGrid[i + 1][q])];
  const nCTot = ringPosX.length;

  let prev = ringPosX;
  for (let ie = 1; ie <= nEnd; ie += 1) {
    const x = xPatch + (0.5 * lH - xPatch) * (ie / nEnd);
    const next = prev.map((nid) => addNode([x, coords[nid * 3 + 1], coords[nid * 3 + 2]]));
    for (let k = 0; k < nCTot; k += 1) {
      const kn = (k + 1) % nCTot;
      quads.push(prev[k], prev[kn], next[kn], next[k]);
      elemThick.push(tH); elemRegion.push(0);
    }
    prev = next;
  }

  prev = ringNegX;
  for (let ie = 1; ie <= nEnd; ie += 1) {
    const x = -xPatch - (0.5 * lH - xPatch) * (ie / nEnd);
    const next = prev.map((nid) => addNode([x, coords[nid * 3 + 1], coords[nid * 3 + 2]]));
    for (let k = 0; k < nCTot; k += 1) {
      const kn = (k + 1) % nCTot;
      quads.push(prev[k], next[k], next[kn], prev[kn]);
      elemThick.push(tH); elemRegion.push(0);
    }
    prev = next;
  }

  // 4. Branch extrusion along +Y
  const yTop = rH + lB;
  const yMinToe = Math.min(...ringNodes[0].map((n) => coords[n * 3 + 1]));
  const hRef = Math.max(0.02, yTop - yMinToe);
  const b04 = Math.min(0.2, (0.4 * tB) / hRef);
  const b10 = Math.max(b04 + 0.04, Math.min(0.45, (1.0 * tB) / hRef));
  const bFracs = [0, b04, b10];
  const remB = nBranch - 2;
  for (let k = 1; k <= remB; k += 1) bFracs.push(b10 + (1 - b10) * (k / remB));

  const branchRings: number[][] = [ringNodes[0]];
  for (let ib = 1; ib < bFracs.length; ib += 1) {
    const u = bFracs[ib];
    branchRings.push(ringNodes[0].map((toeN) => addNode([
      coords[toeN * 3],
      coords[toeN * 3 + 1] + u * (yTop - coords[toeN * 3 + 1]),
      coords[toeN * 3 + 2],
    ])));
  }
  for (let ib = 0; ib < branchRings.length - 1; ib += 1) {
    for (let ic = 0; ic < nCirc; ic += 1) {
      const icN = (ic + 1) % nCirc;
      quads.push(branchRings[ib][ic], branchRings[ib + 1][ic], branchRings[ib + 1][icN], branchRings[ib][icN]);
      elemThick.push(tB); elemRegion.push(2);
    }
  }

  return {
    nodeCount: coords.length / 3,
    quadCount: quads.length / 4,
    nodeCoordsF32: Float32Array.from(coords),
    quadConnU32: Uint32Array.from(quads),
    elemThicknessM: Float32Array.from(elemThick),
    elemRegion: Uint8Array.from(elemRegion),
    weldToeRing: Uint32Array.from(ringNodes[0]),
    header04tRing: Uint32Array.from(ringNodes[1]),
    header10tRing: Uint32Array.from(ringNodes[2]),
    branch04tRing: Uint32Array.from(branchRings[1]),
    branch10tRing: Uint32Array.from(branchRings[2]),
    headerMeanRadiusM: rH,
    branchMeanRadiusM: rB,
  };
}

function toRustMeshCfg(s: TeeSubmodelMeshSpec) {
  return {
    header_od_mm: s.headerOdMm,
    header_wall_mm: s.headerWallMm,
    header_length_m: s.headerLengthM,
    branch_od_mm: s.branchOdMm,
    branch_wall_mm: s.branchWallMm,
    branch_length_m: s.branchLengthM,
    pad_thickness_mm: s.padThicknessMm ?? null,
    pad_outer_radius_mm: s.padOuterRadiusMm ?? null,
    n_circ: s.nCirc ?? 24,
    n_rings: s.nRings ?? 6,
    n_back: s.nBack ?? 8,
    n_end: s.nEnd ?? 4,
    n_branch: s.nBranch ?? 6,
  };
}

export class TeeSubmodelClient implements TeeSubmodelPort {
  cancelAdvancedWasm():boolean{return cancelAdvancedWasm(this);}
  buildPreviewMesh(spec: TeeSubmodelMeshSpec): TeeSubmodelMeshPayload {
    return buildConformalTeePreviewMeshTs(spec, true);
  }

  computeIec60534Spectrum(spec: Iec60534AcousticSpec): Iec60534SpectrumResult {
    return computeIec60534SpectrumTs(spec);
  }

  async solveStaticSubmodel(req: TeeSubmodelStaticRequest): Promise<TeeSubmodelStaticResult> {
    if(advancedWorkerAvailable())return invokeAdvancedWasm<TeeSubmodelStaticResult>(this,"teeStatic",req);
    const preview=buildConformalTeePreviewMeshTs(req.mesh);assertWasmHeapSafe(estimateShellSubmodelBytes(preview.nodeCount,preview.quadCount,"static"));
    const wasm = await ensureRustFeaWasm();
    if(req.borePressure&&!req.stationLayout)throw Error("Bore transfer needs positioned weld stations.");
    if(req.relativeRotation&&(!req.rightHand||!req.borePressure||req.stationLayout!=="graded"))
      throw Error("Use graded stations, bore transfer and right-hand moments for relative rotation.");
    if(req.stationLayout){
      const solve=req.relativeRotation?await (await import("./teeRelative")).relativeStatic():wasm.run_shell_static_wasm;
      return stationSolve(wasm.generate_tee_shell_mesh_wasm(toRustMeshCfg(req.mesh)),req,solve);
    }
    const raw = wasm.run_tee_pressure_submodel_wasm({
      mesh: toRustMeshCfg(req.mesh),
      youngs_modulus_pa: req.youngsModulusPa,
      poissons_ratio: req.poissonsRatio,
      density_kg_m3: req.densityKgM3,
      internal_pressure_pa: req.internalPressurePa,
      branch_moment_nm: req.rightHand?req.branchMomentNm.map(x=>-x):req.branchMomentNm,
    });

    const polarHotspots: TeeWeldHotspotAngle[] = (raw.polar_hotspots ?? []).map((p: Record<string, number>) => ({
      angleDeg: p.angle_deg,
      header04tMpa: p.header_04t_mpa,
      header10tMpa: p.header_10t_mpa,
      headerHotspotMpa: p.header_hotspot_mpa,
      branch04tMpa: p.branch_04t_mpa,
      branch10tMpa: p.branch_10t_mpa,
      branchHotspotMpa: p.branch_hotspot_mpa,
    }));

    return {
      nodeCount: raw.node_count,
      quadCount: raw.quad_count,
      dofCount: raw.dof_count,
      barlowHoopMpa: raw.barlow_hoop_mpa,
      maxDispMm: raw.max_disp_mm,
      maxVonMisesMpa: raw.max_von_mises_mpa,
      maxHeaderHotspotMpa: raw.max_header_hotspot_mpa,
      maxBranchHotspotMpa: raw.max_branch_hotspot_mpa,
      governingScf: raw.governing_scf,
      saddleHotspotMpa: raw.saddle_hotspot_mpa,
      crotchHotspotMpa: raw.crotch_hotspot_mpa,
      polarHotspots,
      nodeCoordsF32: Float32Array.from(raw.node_coords_f32),
      quadConnU32: Uint32Array.from(raw.quad_conn_u32),
      nodalDispF32: Float32Array.from(raw.nodal_disp_f32),
      nodalVonMisesF32: Float32Array.from(raw.nodal_von_mises_f32),
      elemRegion: Uint8Array.from(raw.elem_region),
      weldToeRing: Uint32Array.from(raw.weld_toe_ring),
    };
  }

  async solveModalBand(req: TeeModalBandRequest): Promise<TeeModalBandResult> {
    if(advancedWorkerAvailable())return invokeAdvancedWasm<TeeModalBandResult>(this,"teeModal",req);
    const preview=buildConformalTeePreviewMeshTs(req.mesh);assertWasmHeapSafe(estimateShellSubmodelBytes(preview.nodeCount,preview.quadCount,"modal_band"));
    const wasm = await ensureRustFeaWasm();
    const tee = wasm.generate_tee_shell_mesh_wasm(toRustMeshCfg(req.mesh));
    const handle = wasm.run_shell_modal_band_wasm({
      base: {
        node_coords: tee.node_coords,
        quad_conn: tee.quad_conn,
        thickness_m: req.mesh.headerWallMm * 0.001,
        elem_thickness_m: tee.elem_thickness_m,
        youngs_modulus_pa: req.youngsModulusPa,
        poissons_ratio: req.poissonsRatio,
        density_kg_m3: req.densityKgM3,
        supports: tee.supports,
        num_modes: req.modesPerShift ?? 6,
        shift_freq_hz: 0.5 * (req.freqMinHz + req.freqMaxHz),
        max_iterations: 35,
        rel_tol: 1e-5,
      },
      freq_min_hz: req.freqMinHz,
      freq_max_hz: req.freqMaxHz,
      modes_per_shift: req.modesPerShift ?? 6,
      num_shifts: req.numShifts ?? 3,
    });
    try {
      const s = handle.summary();
      const modeShapesF32 = handle.take_mode_shapes();
      const modes: ShellModalBandMode[] = (s.modes ?? []).map((m: Record<string, number>) => ({
        modeIndex: m.mode_index,
        frequencyHz: m.frequency_hz,
        omegaRadS: m.omega_rad_s,
        residualNorm: m.residual_norm,
      }));
      return {
        dofCount: s.dof_count,
        totalMassKg: s.total_mass_kg,
        converged: Boolean(s.converged),
        modes,
        modeShapesF32,
      };
    } finally {
      handle.free();
    }
  }

  async solveTeeAiv3dPsd(req: TeeAiv3dPsdRequest): Promise<TeeAiv3dPsdResult> {
    if(advancedWorkerAvailable())return invokeAdvancedWasm<TeeAiv3dPsdResult>(this,"teePsd",req);
    const preview=buildConformalTeePreviewMeshTs(req.mesh);assertWasmHeapSafe(estimateShellSubmodelBytes(preview.nodeCount,preview.quadCount,"aiv_3d_psd"));
    const wasm = await ensureRustFeaWasm();
    const raw = wasm.run_tee_aiv_3d_psd_wasm({
      mesh: toRustMeshCfg(req.mesh),
      acoustic: {
        p1_pa: req.acoustic.p1Pa,
        p2_pa: req.acoustic.p2Pa,
        mass_flow_kg_s: req.acoustic.massFlowKgS,
        temp_k: req.acoustic.tempK,
        molecular_weight: req.acoustic.molecularWeight,
        gamma: req.acoustic.gamma ?? 1.3,
        fl_factor: req.acoustic.flFactor ?? 0.85,
        fd_modifier: req.acoustic.fdModifier ?? 0.45,
        pipe_id_mm: req.acoustic.pipeIdMm,
        upstream_attenuation_db: req.acoustic.upstreamAttenuationDb ?? 0,
      },
      youngs_modulus_pa: req.youngsModulusPa,
      poissons_ratio: req.poissonsRatio,
      density_kg_m3: req.densityKgM3,
      damping_ratio: req.dampingRatio,
      weld_class: req.weldClass,
      scf: req.scf ?? 1.0,
      exposure_hours: req.exposureHours,
      freq_min_hz: req.freqMinHz,
      freq_max_hz: req.freqMaxHz,
      modes_per_shift: req.modesPerShift ?? 5,
      num_shifts: req.numShifts ?? 3,
    });

    const polarFatigue: TeeAivPolarFatigueAngle[] = (raw.polar_fatigue ?? []).map((p: Record<string, number>) => ({
      angleDeg: p.angle_deg,
      headerRms04tMpa: p.header_rms_04t_mpa,
      headerRms10tMpa: p.header_rms_10t_mpa,
      headerHotspotRmsMpa: p.header_hotspot_rms_mpa,
      headerDirlikLifeHours: p.header_dirlik_life_hours,
      branchRms04tMpa: p.branch_rms_04t_mpa,
      branchRms10tMpa: p.branch_rms_10t_mpa,
      branchHotspotRmsMpa: p.branch_hotspot_rms_mpa,
      branchDirlikLifeHours: p.branch_dirlik_life_hours,
    }));

    const governingPsdCurve: TeeAivPsdFreqPoint[] = (raw.governing_psd_curve ?? []).map((p: Record<string, number>) => ({
      frequencyHz: p.frequency_hz,
      wallPressurePsdPa2Hz: p.wall_pressure_psd_pa2_hz,
      governingHotspotPsdMpa2Hz: p.governing_hotspot_psd_mpa2_hz,
    }));

    const iecRaw = raw.iec_spectrum;
    const iecSpectrum: Iec60534SpectrumResult = {
      regime: iecRaw.regime,
      pressureRatioP1P2: iecRaw.pressure_ratio_p1_p2,
      gasDensityDownstreamKgM3: iecRaw.gas_density_downstream_kg_m3,
      speedOfSoundMs: iecRaw.speed_of_sound_m_s,
      mechanicalStreamPowerW: iecRaw.mechanical_stream_power_w,
      acousticEfficiency: iecRaw.acoustic_efficiency,
      totalInternalPwlDb: iecRaw.total_internal_pwl_db,
      peakFrequencyHz: iecRaw.peak_frequency_hz,
      totalWallRmsPressurePa: iecRaw.total_wall_rms_pressure_pa,
      cutOnModes: (iecRaw.cut_on_modes ?? []).map((m: Record<string, number>) => ({
        circM: m.circ_m, radialN: m.radial_n, besselZero: m.bessel_zero, cutOnFreqHz: m.cut_on_freq_hz,
      })),
      bands: (iecRaw.bands ?? []).map((b: Record<string, number>) => ({
        centerFreqHz: b.center_freq_hz, bandwidthHz: b.bandwidth_hz, bandPwlDb: b.band_pwl_db,
        wallPressurePsdPa2Hz: b.wall_pressure_psd_pa2_hz, cutOnModeCount: b.cut_on_mode_count,
      })),
    };

    return {
      nodeCount: raw.node_count,
      quadCount: raw.quad_count,
      dofCount: raw.dof_count,
      extractedModeCount: raw.extracted_mode_count,
      modeFrequenciesHz: raw.mode_frequencies_hz ?? [],
      iecSpectrum,
      maxNodalRmsVmMpa: raw.max_nodal_rms_vm_mpa,
      governingHeaderHotspotRmsMpa: raw.governing_header_hotspot_rms_mpa,
      governingBranchHotspotRmsMpa: raw.governing_branch_hotspot_rms_mpa,
      governingHotspotAngleDeg: raw.governing_hotspot_angle_deg,
      governingDirlikLifeHours: raw.governing_dirlik_life_hours,
      governingRayleighLifeHours: raw.governing_rayleigh_life_hours,
      governingDirlikDamage: raw.governing_dirlik_damage,
      passesDirlik: Boolean(raw.passes_dirlik),
      polarFatigue,
      governingPsdCurve,
      nodeCoordsF32: Float32Array.from(raw.node_coords_f32),
      quadConnU32: Uint32Array.from(raw.quad_conn_u32),
      nodalRmsVmPaF32: Float32Array.from(raw.nodal_rms_vm_pa_f32),
      elemRegion: Uint8Array.from(raw.elem_region),
      weldToeRing: Uint32Array.from(raw.weld_toe_ring),
    };
  }
}
