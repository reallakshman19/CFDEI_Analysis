import type {FeaStudySpec,Generic3dDocument,VolumeMeshPayload,ModalHarmonicSettings,ModalHarmonicResultPayload,Vec3} from "@g3d/core-contracts";
import {auditStudyPreFlight,resolveStudyMaterial} from "./memoryEstimator";
import {buildRustModalConfig} from "./rustConfigAdapter";
import {ensureRustFeaWasm} from "./wasmSolverWorker";
export async function solveHarmonicWorker(doc:Generic3dDocument,study:FeaStudySpec,mesh:VolumeMeshPayload,settings:ModalHarmonicSettings):Promise<ModalHarmonicResultPayload>{
 if(mesh.elementType==="quad4")throw Error("Harmonic solid FE kernel does not implement MITC4 shell response.");
 const {materialName,props}=resolveStudyMaterial(doc,study),fatal=auditStudyPreFlight(study,mesh,materialName,props).find(w=>w.severity==="error");if(fatal)throw Error(fatal.message);
 if(!Number.isInteger(settings.numModes)||settings.numModes<1||settings.numModes>24||!Number.isInteger(settings.numFreqSteps)||settings.numFreqSteps<10||settings.numFreqSteps>1000)throw Error("Use 1–24 modes and 10–1000 sweep intervals.");
 const e=settings.excitation,excitation=e.kind==="base_acceleration"?{kind:e.kind,direction:e.direction,amplitude_m_s2:e.amplitudeMs2}:e.kind==="base_velocity"?{kind:e.kind,direction:e.direction,amplitude_m_s:e.amplitudeMs}:{kind:e.kind,node_indices:e.nodeIndices,force_amplitude_n:e.forceAmplitudeN};
 const base=buildRustModalConfig(doc,study,mesh),wasm=await ensureRustFeaWasm(),conn=new Uint32Array(mesh.elementConn.buffer,mesh.elementConn.byteOffset,mesh.elementConn.length);
 const h=wasm.run_modal_harmonic_wasm(mesh.nodeCoordsF64,conn,{...base,num_modes:settings.numModes,excitation,damping_ratio:settings.dampingRatio,freq_min_hz:settings.freqMinHz,freq_max_hz:settings.freqMaxHz,num_freq_steps:settings.numFreqSteps,probe_node_index:settings.probeNodeIndex??null});
 try{const s=h.summary();return {dofCount:s.dof_count,peakFrequencyHz:s.peak_frequency_hz,peakDispM:s.peak_disp_m,peakVonMisesPa:s.peak_von_mises_pa,peakNodeIndex:s.peak_node_index,peakDispF32:h.take_peak_displacements(),peakVonMisesF32:h.take_peak_von_mises(),modes:s.modes.map((m:Record<string,unknown>)=>({modeIndex:m.mode_index as number,frequencyHz:m.frequency_hz as number,omegaRadS:m.omega_rad_s as number,participationFactors:m.participation_factors as Vec3,effectiveMassKg:m.effective_mass_kg as Vec3,effectiveMassRatio:m.effective_mass_ratio as Vec3})),frf:s.frf.map((r:Record<string,number>)=>({frequencyHz:r.frequency_hz,maxDispM:r.max_disp_m,probeDispM:r.probe_disp_m,probePhaseDeg:r.probe_phase_deg,maxVonMisesPa:r.max_von_mises_pa}))};}finally{h.free();}
}
