import type {SurfaceTractionHistory,SurfaceTractionDynamicSettings,SurfaceTractionDynamicResult} from "@g3d/core-contracts";
import {buildSurfaceTractionShellConfig} from "./surfaceTractionShell";
import {transferSurfaceTraction} from "./surfaceTractionTransfer";
/** Fixed topology, all simultaneous vector components, no reconstructed phase or invented samples. */
export function prepareSurfaceTractionDynamic(h:SurfaceTractionHistory,s:SurfaceTractionDynamicSettings){
 if(!s.reviewConfirmed||!s.shell.reviewConfirmed||s.initialState!=="STATIC_EQUILIBRIUM_FIRST_SAMPLE"||!s.dampingEvidenceRef?.trim()||!h.historyEvidenceRef?.trim()||
 ![s.rayleighAlphaPerS,s.rayleighBetaS].every(v=>Number.isFinite(v)&&v>=0)||![1,2,4,8].includes(s.substeps)||
 (s.shell.refinementLevels??0)!==0||h.frames.length<2||h.frames.length>129||h.base.targetNodes.length>2000||
 !Array.isArray(s.gaugeNodeIds)||s.gaugeNodeIds.length<1||s.gaugeNodeIds.length>16||new Set(s.gaugeNodeIds).size!==s.gaugeNodeIds.length)throw Error("Review bounded unrefined shell/history, first-sample static equilibrium, nonnegative Rayleigh damping and signed gauge IDs.");
 const dt=h.frames[1].timeS-h.frames[0].timeS;if(!Number.isFinite(dt)||dt<=0||new Set(h.frames.map(f=>f.sourceId)).size!==h.frames.length)throw Error("Distinct exact source samples and positive uniform interval required.");
 const {cfg,nodeIds}=buildSurfaceTractionShellConfig({...h.base,fullPatchReviewed:true},s.shell);
 const index=new Map(nodeIds.map((id,i)=>[id,i]));
 const gauge_nodes=s.gaugeNodeIds.map(id=>{const n=index.get(id);if(n===undefined)throw Error("Gauge not on exact target mesh");return n;});
 const sourceConservation:SurfaceTractionDynamicResult["sourceConservation"]=[];
 const loads_6dof=h.frames.map((f,i)=>{
  if(!Number.isFinite(f.timeS)||Math.abs(f.timeS-h.frames[0].timeS-i*dt)>Math.max(1e-12,dt*1e-7)||f.faceForcesN.length!==h.base.sourceFaces.length)throw Error("Incomplete simultaneous field or nonuniform time grid.");
  const r=transferSurfaceTraction({...h.base,fullPatchReviewed:true,sourceId:f.sourceId,timeS:f.timeS,referenceForceN:f.referenceForceN,referenceMomentNm:f.referenceMomentNm,sourceFaces:h.base.sourceFaces.map((face,j)=>({...face,forceN:f.faceForcesN[j]}))});
  sourceConservation.push({timeS:f.timeS,forceResidualRelative:r.forceResidualRelative,momentResidualRelative:r.momentResidualRelative,virtualWorkResidualRelative:r.virtualWorkResidualRelative});
  const out=Array(nodeIds.length*6).fill(0);for(const n of r.nodalLoads){const j=index.get(n.id)!*6;out.splice(j,6,...n.forceN,...n.coupleNm);}return out;
 });
 return {config:{node_coords:cfg.node_coords,quad_conn:cfg.quad_conn,thickness_m:cfg.thickness_m,youngs_modulus_pa:cfg.youngs_modulus_pa,poissons_ratio:cfg.poissons_ratio,density_kg_m3:cfg.density_kg_m3,supports:cfg.supports,dt_s:dt,substeps:s.substeps,rayleigh_alpha_per_s:s.rayleighAlphaPerS,rayleigh_beta_s:s.rayleighBetaS,loads_6dof,gauge_nodes},sourceDtS:dt,sourceConservation};
}
export function solveSurfaceTractionDynamic(h:SurfaceTractionHistory,s:SurfaceTractionDynamicSettings):Promise<SurfaceTractionDynamicResult>{
 const prep=prepareSurfaceTractionDynamic(h,s);
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL("./surfaceTractionDynamicWorker.ts",import.meta.url),{type:"module"}),timeout=setTimeout(()=>{w.terminate();reject(Error("Transient worker timed out"));},120000);
  w.onerror=e=>{clearTimeout(timeout);w.terminate();reject(Error(e.message))};
  w.onmessage=e=>{clearTimeout(timeout);w.terminate();if(e.data.error){reject(Error(e.data.error));return}
   const r=e.data.result;if(r.points.length!==(h.frames.length-1)*s.substeps+1||r.points.some((p:SurfaceTractionDynamicResult["points"][number])=>!Number.isFinite(p.max_displacement_m)||!Number.isFinite(p.relative_equation_residual)||p.relative_equation_residual>1e-6)){reject(Error("Invalid transient runtime receipt"));return}
   resolve({...r,history:h,settings:s,sourceDtS:prep.sourceDtS,sourceConservation:prep.sourceConservation,limitations:["Linear MITC4, initial static equilibrium at first observed load; explicitly not a zero-state physical startup.","Load vectors interpolated linearly between measured samples; no higher frequency content inferred.","Signed shell top/bottom components in deterministic shared nodal tangent frame (t1 = projected global X unless |nx|≥0.85 then global Z; t2=n×t1). Not a weld detail hotspot or design fatigue verdict.","Independent time-step, mesh, damping, source-bandwidth and actual weld qualification required."]});
  };w.postMessage(prep.config);
 });
}
