import {
  isCancelBufferTriggered,
  postWorkerMessage,
  type FeaResultPayload,
  type FeaStudySpec,
  type Generic3dDocument,
  type ModalResultPayload,type ModalHarmonicSettings,type ModalHarmonicResultPayload,
  type StressLinearizationPayload,
  type ThermalResultPayload,
  type Vec3,
  type VolumeMeshPayload,
  type VolumetricSlicePayload,
  type WorkerProgress,
  type WorkerRequest,
  type WorkerResponse,
} from "@g3d/core-contracts";
import { auditStudyPreFlight, resolveStudyMaterial } from "./memoryEstimator";
import {solveHarmonicWorker} from "./harmonicSolveWorker";
import { buildRustModalConfig, buildRustShellModalConfig, buildRustShellStaticConfig, buildRustSolveConfig, buildRustThermalConfig } from "./rustConfigAdapter";
import {
  ensureRustFeaWasm,
  executeRustStaticSolve,
} from "./wasmSolverWorker";

export type SolverWorkerReq =
  | WorkerRequest<"init", null>
  | WorkerRequest<"solveStudy", { doc: Generic3dDocument; study: FeaStudySpec; mesh: VolumeMeshPayload; thermalFieldF64?: Float64Array }>
  | WorkerRequest<"solveModal", { doc: Generic3dDocument; study: FeaStudySpec; mesh: VolumeMeshPayload }>
  | WorkerRequest<"solveHarmonic",{doc:Generic3dDocument;study:FeaStudySpec;mesh:VolumeMeshPayload;settings:ModalHarmonicSettings}> | WorkerRequest<"solveThermal", { doc: Generic3dDocument; study: FeaStudySpec; mesh: VolumeMeshPayload }>
  | WorkerRequest<"sliceVolumeMesh", { mesh: VolumeMeshPayload; result: FeaResultPayload; scalarArray: Float32Array; planeNormal: Vec3; planeOffset: number }>
  | WorkerRequest<"linearizeStress", { mesh: VolumeMeshPayload; result: FeaResultPayload; pointA: Vec3; pointB: Vec3; numSamples?: number }>
  | WorkerRequest<"dispose", null>;

self.onmessage = async (ev: MessageEvent<SolverWorkerReq>) => {
  const req = ev.data;
  if (isCancelBufferTriggered(req.cancelBuffer)) {
    self.postMessage({ reqId: req.reqId, kind: "response", ok: false, error: { code: "CANCELLED", message: "Solver job cancelled." } } satisfies WorkerResponse);
    return;
  }
  const emit = (progress: number, stage: string, detail: string) =>
    self.postMessage({ reqId: req.reqId, kind: "progress", progress, stage, detail } satisfies WorkerProgress);

  try {
    if (req.type === "init" || req.type === "dispose") {
      if (req.type === "init") await ensureRustFeaWasm();
      self.postMessage({ reqId: req.reqId, kind: "response", ok: true } satisfies WorkerResponse);
      return;
    }

    if (req.type === "solveStudy") {
      const { doc, study, mesh, thermalFieldF64 } = req.payload;
      emit(10, "audit", "Running pre-flight quality & memory guardrails");
      const { materialName, props } = resolveStudyMaterial(doc, study);
      const warnings = auditStudyPreFlight(study, mesh, materialName, props);
      const fatal = warnings.find((w) => w.severity === "error");
      if (fatal) throw new Error(`[${fatal.code}] ${fatal.message}`);

      if (mesh.elementType === "quad4") {
        if (thermalFieldF64) throw new Error("Coupled thermal-static requires Tet4/Tet10 solid mesh formulation.");
        emit(25, "solve", "Running Rust MITC4 6-DOF Shell faer Cholesky");
        const wasm = await ensureRustFeaWasm();
        const t0 = performance.now();
        const raw = wasm.run_shell_static_wasm(buildRustShellStaticConfig(doc, study, mesh)) as Record<string, unknown>;
        const solveTimeMs = Number((performance.now() - t0).toFixed(2));
        const disp = Float32Array.from(raw.nodal_disp_f32 as ArrayLike<number>);
        const vm = Float32Array.from(raw.nodal_von_mises_f32 as ArrayLike<number>);
        const bend = Float32Array.from(raw.nodal_bending_vm_f32 as ArrayLike<number>);
        const membrane = Float32Array.from(raw.nodal_membrane_vm_f32 as ArrayLike<number>);
        const audit=raw.audit as {total_applied_force_n:[number,number,number];total_reaction_force_n:[number,number,number];force_balance_rel_error:number;total_applied_moment_nm:[number,number,number];total_reaction_moment_nm:[number,number,number];moment_balance_rel_error:number};
        if(!audit)throw new Error("Shell solver binary lacks signed equilibrium audit; rebuild WASM from source.");
        const yieldEff = props.yieldStrengthPa * (props.isAnisotropicFdm ? (props.zAxisStrengthFactor ?? 0.65) : 1);
        const sf = new Float32Array(vm.length);
        let minSafetyFactor = 99.9;
        for (let i = 0; i < vm.length; i += 1) {
          const val = Math.min(99.9, vm[i] > 1 ? yieldEff / vm[i] : 99.9);
          sf[i] = val;
          if (val < minSafetyFactor) minSafetyFactor = val;
        }
        const result: FeaResultPayload = {
          studyId: study.id, solverUsed: "rust_faer_cholesky", dofCount: Number(raw.dof_count), solveTimeMs,
          nodalDisplacementF32: disp, nodalVonMisesPaF32: vm, nodalShellMembraneVmPaF32: membrane,nodalShellBendingVmPaF32: bend, nodalSafetyFactorF32: sf,formulation:"mitc4_6dof",
          maxDisplacementM: Number(raw.max_disp_m), maxVonMisesPa: Number(raw.max_von_mises_pa),
          minSafetyFactor, reactionForceN: audit.total_reaction_force_n, equilibriumAudit:{totalAppliedForceN:audit.total_applied_force_n,totalReactionForceN:audit.total_reaction_force_n,forceBalanceRelError:audit.force_balance_rel_error,totalAppliedMomentNm:audit.total_applied_moment_nm,totalReactionMomentNm:audit.total_reaction_moment_nm,momentBalanceRelError:audit.moment_balance_rel_error},warnings,
        };
        emit(100, "done", `Solved ${result.dofCount.toLocaleString()} shell DOFs in ${solveTimeMs} ms`);
        postWorkerMessage({ reqId: req.reqId, kind: "response", ok: true, result } satisfies WorkerResponse<FeaResultPayload>, [disp.buffer, vm.buffer, membrane.buffer, bend.buffer, sf.buffer]);
        return;
      }

      emit(25, "solve", thermalFieldF64 ? "Solving coupled thermo-mechanical elasticity" : "Running Rust faer supernodal Cholesky");
      const rustConfig = buildRustSolveConfig(doc, study, mesh, thermalFieldF64);
      const connU32 = new Uint32Array(mesh.elementConn.buffer, mesh.elementConn.byteOffset, mesh.elementConn.length);
      const solved = await executeRustStaticSolve(mesh.nodeCoordsF64, connU32, rustConfig);
      const s = solved.summary;
      const result: FeaResultPayload = {
        studyId: study.id, solverUsed: "rust_faer_cholesky", formulation:mesh.elementType === "tet10"?"tet10":"tet4",dofCount: s.dof_count, nnzLower: s.nnz_lower, solveTimeMs: s.solve_time_ms,
        nodalDisplacementF32: solved.buffers.displacements, nodalStressTensorPaF32: solved.buffers.stressTensor,
        nodalPrincipalsPaF32: solved.buffers.principals, nodalVonMisesPaF32: solved.buffers.vonMises,
        nodalTrescaPaF32: solved.buffers.tresca, nodalSafetyFactorF32: solved.buffers.safetyFactor, nodalStressErrorPaF32: solved.buffers.stressError,
        maxDisplacementM: s.max_displacement_m, maxVonMisesPa: s.max_von_mises_pa, maxPrincipalPa: s.max_principal_pa,
        minPrincipalPa: s.min_principal_pa, minSafetyFactor: s.min_safety_factor, reactionForceN: s.audit.total_reaction_force_n,
        equilibriumAudit: {
          totalAppliedForceN: s.audit.total_applied_force_n, totalReactionForceN: s.audit.total_reaction_force_n,
          forceBalanceRelError: s.audit.force_balance_rel_error, totalAppliedMomentNm: s.audit.total_applied_moment_nm,
          totalReactionMomentNm: s.audit.total_reaction_moment_nm, momentBalanceRelError: s.audit.moment_balance_rel_error,
          maxStressDiscontinuityPa: s.audit.max_stress_discontinuity_pa, meanStressDiscontinuityRatio: s.audit.mean_stress_discontinuity_ratio,
        },
        warnings,
      };
      emit(100, "done", `Solved ${result.dofCount.toLocaleString()} DOFs in ${result.solveTimeMs} ms`);
      postWorkerMessage({ reqId: req.reqId, kind: "response", ok: true, result } satisfies WorkerResponse<FeaResultPayload>, solved.transferables);
      return;
    }

    if (req.type === "solveModal") {
      const wasm = await ensureRustFeaWasm();
      const { doc, study, mesh } = req.payload;
      if (mesh.elementType === "quad4") {
        emit(25, "modal", "Running MITC4 6-DOF Shell Subspace Iteration");
        const handle = wasm.run_shell_modal_wasm(buildRustShellModalConfig(doc, study, mesh));
        try {
          const s = handle.summary() as { dof_count: number; total_mass_kg: number; iterations:number; converged: boolean; modes: Array<Record<string, unknown>> };
          const raw6 = handle.take_mode_shapes();
          const nNodes = Math.floor(mesh.nodeCoordsF64.length / 3);
          const nModes = s.modes.length;
          const modeShapesF32 = new Float32Array(nModes * nNodes * 3);
          for (let m = 0; m < nModes; m += 1) {
            const sBase = m * nNodes * 6;
            const dBase = m * nNodes * 3;
            for (let i = 0; i < nNodes; i += 1) {
              modeShapesF32[dBase + i * 3] = raw6[sBase + i * 6];
              modeShapesF32[dBase + i * 3 + 1] = raw6[sBase + i * 6 + 1];
              modeShapesF32[dBase + i * 3 + 2] = raw6[sBase + i * 6 + 2];
            }
          }
          const payload: ModalResultPayload = {
            dofCount:s.dof_count, translationDofCount:nNodes*3, formulation:"mitc4_6dof",totalMassKg:s.total_mass_kg,iterations:s.iterations,converged:s.converged,
            modes: s.modes.map((m) => ({
              modeIndex: m.mode_index as number, frequencyHz: m.frequency_hz as number, omegaRadS: m.omega_rad_s as number,
              participationFactors:m.participation_factors as Vec3,effectiveMassKg:m.effective_mass_kg as Vec3,effectiveMassRatio:m.effective_mass_ratio as Vec3,residualNorm:m.residual_norm as number,
            })),
            modeShapesF32,
          };
          emit(100, "done", `Extracted ${payload.modes.length} MITC4 shell modes`);
          postWorkerMessage({ reqId: req.reqId, kind: "response", ok: true, result: payload } satisfies WorkerResponse<ModalResultPayload>, [modeShapesF32.buffer as ArrayBuffer]);
        } finally { handle.free(); }
        return;
      }
      emit(25, "modal", "Running Shift-Invert Subspace Iteration (faer + Duffy mass)");
      const connU32 = new Uint32Array(mesh.elementConn.buffer, mesh.elementConn.byteOffset, mesh.elementConn.length);
      const handle = wasm.run_modal_wasm(mesh.nodeCoordsF64, connU32, buildRustModalConfig(doc, study, mesh));
      try {
        const s = handle.summary();
        const modeShapesF32 = handle.take_mode_shapes();
        const payload: ModalResultPayload = {
          dofCount:s.dof_count,formulation:mesh.elementType==="tet10"?"tet10":"tet4",totalMassKg:s.total_mass_kg,iterations:s.iterations,converged:s.converged,
          modes: s.modes.map((m: Record<string, unknown>) => ({
            modeIndex: m.mode_index as number, frequencyHz: m.frequency_hz as number, omegaRadS: m.omega_rad_s as number,
            participationFactors: m.participation_factors as Vec3, effectiveMassKg: m.effective_mass_kg as Vec3,
            effectiveMassRatio: m.effective_mass_ratio as Vec3,
          })),
          modeShapesF32,
        };
        emit(100, "done", `Extracted ${payload.modes.length} natural modes`);
        postWorkerMessage({ reqId: req.reqId, kind: "response", ok: true, result: payload } satisfies WorkerResponse<ModalResultPayload>, [modeShapesF32.buffer as ArrayBuffer]);
      } finally { handle.free(); }
      return;
    }

    if(req.type==="solveHarmonic"){
      const {doc,study,mesh,settings}=req.payload;emit(25,"harmonic","Solving modal-superposition solid FE frequency response");
      const result=await solveHarmonicWorker(doc,study,mesh,settings);
      postWorkerMessage({reqId:req.reqId,kind:"response",ok:true,result} satisfies WorkerResponse<ModalHarmonicResultPayload>,[result.peakDispF32.buffer,result.peakVonMisesF32.buffer] as ArrayBuffer[]);
      return;
    }
    if (req.type === "solveThermal") {
      const wasm = await ensureRustFeaWasm();
      const { doc, study, mesh } = req.payload;
      if (mesh.elementType === "quad4") throw new Error("Steady-state 3D thermal requires Tet4/Tet10 solid mesh formulation.");
      emit(25, "thermal", "Solving steady-state 3D heat conduction & convection");
      const connU32 = new Uint32Array(mesh.elementConn.buffer, mesh.elementConn.byteOffset, mesh.elementConn.length);
      const handle = wasm.run_thermal_wasm(mesh.nodeCoordsF64, connU32, buildRustThermalConfig(doc, study, mesh));
      try {
        const s = handle.summary();
        const nodalTempF32 = handle.take_temperatures_f32();
        const nodalTempF64 = handle.take_temperatures_f64();
        const nodalFluxVecF32 = handle.take_flux_vectors();
        const nodalFluxMagF32 = handle.take_flux_magnitudes();
        const payload: ThermalResultPayload = {
          nodeCount: s.node_count, nodalTempF32, nodalTempF64, nodalFluxVecF32, nodalFluxMagF32,
          minTemp: s.min_temp, maxTemp: s.max_temp, maxFluxWm2: s.max_flux_w_m2,
          totalHeatInW: s.audit.total_heat_in_w, totalHeatOutW: s.audit.total_heat_out_w,
          energyBalanceRelError: s.audit.energy_balance_rel_error,
        };
        emit(100, "done", `Thermal range ${payload.minTemp.toFixed(1)}..${payload.maxTemp.toFixed(1)} °C`);
        postWorkerMessage(
          { reqId: req.reqId, kind: "response", ok: true, result: payload } satisfies WorkerResponse<ThermalResultPayload>,
          [nodalTempF32.buffer as ArrayBuffer, nodalTempF64.buffer as ArrayBuffer, nodalFluxVecF32.buffer as ArrayBuffer, nodalFluxMagF32.buffer as ArrayBuffer]
        );
      } finally { handle.free(); }
      return;
    }

    if (req.type === "sliceVolumeMesh") {
      const wasm = await ensureRustFeaWasm();
      const { mesh, result, scalarArray, planeNormal, planeOffset } = req.payload;
      if (mesh.elementType === "quad4") throw new Error("Volumetric slicing applies to Tet4/Tet10 3D volumes (Quad4 shells are 2D surfaces).");
      const connU32 = new Uint32Array(mesh.elementConn.buffer, mesh.elementConn.byteOffset, mesh.elementConn.length);
      const handle = wasm.slice_mesh_wasm(mesh.nodeCoordsF64, connU32, mesh.elementType === "tet10", result.nodalDisplacementF32, scalarArray, planeNormal[0], planeNormal[1], planeNormal[2], planeOffset);
      try {
        const basePositionsF32 = handle.take_base_positions(), displacementsF32 = handle.take_displacements();
        const scalarsF32 = handle.take_scalars(), triElementIds = handle.take_tri_element_ids();
        const payload: VolumetricSlicePayload = {
          basePositionsF32, displacementsF32, scalarsF32, triElementIds,
          triangleCount: handle.triangle_count(), cutAreaM2: handle.cut_area_m2(), minScalar: handle.min_scalar(), maxScalar: handle.max_scalar(),
        };
        postWorkerMessage(
          { reqId: req.reqId, kind: "response", ok: true, result: payload } satisfies WorkerResponse<VolumetricSlicePayload>,
          [basePositionsF32.buffer as ArrayBuffer, displacementsF32.buffer as ArrayBuffer, scalarsF32.buffer as ArrayBuffer, triElementIds.buffer as ArrayBuffer]
        );
      } finally { handle.free(); }
      return;
    }

    if (req.type === "linearizeStress") {
      const wasm = await ensureRustFeaWasm();
      const { mesh, result, pointA, pointB, numSamples } = req.payload;
      if (!result.nodalStressTensorPaF32) throw new Error("Full 6-component Cauchy stress tensor is required for ASME linearization.");
      const connU32 = new Uint32Array(mesh.elementConn.buffer, mesh.elementConn.byteOffset, mesh.elementConn.length);
      const raw = wasm.linearize_stress_wasm(mesh.nodeCoordsF64, connU32, mesh.elementType === "tet10", result.nodalStressTensorPaF32, pointA[0], pointA[1], pointA[2], pointB[0], pointB[1], pointB[2], numSamples ?? 41);
      const payload: StressLinearizationPayload = {
        pointA: raw.point_a, pointB: raw.point_b, thicknessM: raw.thickness_m,
        samples: raw.samples.map((p: Record<string, unknown>) => ({
          distanceM: p.distance_m as number, position: p.position as Vec3, insideSolid: p.inside_solid as boolean,
          stressTensorPa: p.stress_tensor_pa as [number, number, number, number, number, number],
          vonMisesPa: p.von_mises_pa as number, trescaPa: p.tresca_pa as number, principalsPa: p.principals_pa as Vec3,
        })),
        membraneTensorPa: raw.membrane_tensor_pa, bendingTensorPa: raw.bending_tensor_pa,
        membraneVonMisesPa: raw.membrane_von_mises_pa, membraneTrescaPa: raw.membrane_tresca_pa,
        bendingVonMisesPa: raw.bending_von_mises_pa,
        membranePlusBendingAVonMisesPa: raw.membrane_plus_bending_a_von_mises_pa,
        membranePlusBendingBVonMisesPa: raw.membrane_plus_bending_b_von_mises_pa,
        peakAVonMisesPa: raw.peak_a_von_mises_pa, peakBVonMisesPa: raw.peak_b_von_mises_pa,
      };
      self.postMessage({ reqId: req.reqId, kind: "response", ok: true, result: payload } satisfies WorkerResponse<StressLinearizationPayload>);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({
      reqId: req.reqId, kind: "response", ok: false,
      error: { code: message.includes("[CANCELLED]") ? "CANCELLED" : message.includes("[MEMORY_BUDGET_EXCEEDED]") ? "MEMORY_LIMIT" : "SOLVER_ERROR", message },
    } satisfies WorkerResponse);
  }
};
