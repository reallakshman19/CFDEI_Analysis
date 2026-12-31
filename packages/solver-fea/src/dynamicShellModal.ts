import type {SurfaceTractionHistory,SurfaceTractionDynamicSettings,DynamicShellModalReceipt} from "@g3d/core-contracts";
import {prepareSurfaceTractionDynamic} from "./surfaceTractionDynamic";
export function prepareDynamicShellModal(h:SurfaceTractionHistory,s:SurfaceTractionDynamicSettings){
 const {config:c}=prepareSurfaceTractionDynamic(h,s);
 return {node_coords:c.node_coords,quad_conn:c.quad_conn,thickness_m:c.thickness_m,youngs_modulus_pa:c.youngs_modulus_pa,poissons_ratio:c.poissons_ratio,density_kg_m3:c.density_kg_m3,supports:c.supports,num_modes:6,max_iterations:120,rel_tol:1e-12};
}
export function solveDynamicShellModal(h:SurfaceTractionHistory,s:SurfaceTractionDynamicSettings):Promise<DynamicShellModalReceipt>{
 const cfg=prepareDynamicShellModal(h,s);
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL("./dynamicShellModalWorker.ts",import.meta.url),{type:"module"}),timer=setTimeout(()=>{w.terminate();reject(Error("Modal worker timeout"));},120000);
  w.onerror=e=>{clearTimeout(timer);w.terminate();reject(Error(e.message))};
  w.onmessage=e=>{clearTimeout(timer);w.terminate();if(e.data.error){reject(Error(e.data.error));return}
   const r=e.data.result;
   if(!Array.isArray(r.modes)||!r.modes.length||!Number.isFinite(r.total_mass_kg)||r.modes.some((m:{frequency_hz:number;residual_norm:number})=>!Number.isFinite(m.frequency_hz)||m.frequency_hz<=0||!Number.isFinite(m.residual_norm)))return reject(Error("Invalid modal receipt"));
   resolve({method:"MITC4_DRY_MODAL_RAYLEIGH",status:"HOLD_PHYSICAL_DAMPING_AND_MODAL_QUALIFICATION",sourceMeshId:h.base.sourceMeshId,targetMeshId:h.base.targetMeshId,settings:s,converged:r.converged,totalMassKg:r.total_mass_kg,modes:r.modes.map((m:{frequency_hz:number;omega_rad_s:number;residual_norm:number})=>({frequencyHz:m.frequency_hz,residual:m.residual_norm,rayleighDampingRatio:s.rayleighAlphaPerS/(2*m.omega_rad_s)+s.rayleighBetaS*m.omega_rad_s/2}))});
  };w.postMessage(cfg);
 });
}
