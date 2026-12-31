import type {SolidTransientInput,SolidTransientReceipt} from "@g3d/core-contracts";
export function validateSolidTransient(input:SolidTransientInput){
 if(!input.reviewConfirmed||!input.sourceId?.trim()||!input.evidenceRef?.trim())throw Error("Explicit reviewed mesh, loads, physical gauge and evidence required");
 const c=input.config;
 if(!c||!Array.isArray(c.node_coords)||!Array.isArray(c.tet10_conn)||!Array.isArray(c.gauge_nodes)||!Array.isArray(c.total_force_history_n)||!Array.isArray(c.surface_tri6)||!Array.isArray(c.fixed_nodes)||c.node_coords.length>36000||c.tet10_conn.length>120000||c.surface_tri6.length>72000||c.total_force_history_n.length>257||c.gauge_nodes.length>16||c.fixed_nodes.length>12000||!Number.isFinite(c.dt_s)||c.dt_s<=0)throw Error("Invalid bounded Tet10 transient input");
 const n=c.node_coords.length/3;
 if(!Number.isInteger(n)||n<10||c.node_coords.some(v=>!Number.isFinite(v))||c.tet10_conn.length<10||c.tet10_conn.length%10||c.surface_tri6.length<6||c.surface_tri6.length%6||c.fixed_nodes.length<3||c.gauge_nodes.length<1||[...c.tet10_conn,...c.surface_tri6,...c.fixed_nodes,...c.gauge_nodes].some(i=>!Number.isInteger(i)||i<0||i>=n)||c.total_force_history_n.length<2||c.total_force_history_n.some(f=>!Array.isArray(f)||f.length!==3||f.some(v=>!Number.isFinite(v)))||c.total_force_history_n[0].some(v=>v!==0)||!c.material||![c.material.youngs_modulus_pa,c.material.density_kg_m3,c.material.yield_strength_pa].every(v=>Number.isFinite(v)&&v>0)||!Number.isFinite(c.material.poissons_ratio)||c.material.poissons_ratio<=-1||c.material.poissons_ratio>=.5||![c.rayleigh_alpha_per_s,c.rayleigh_beta_s].every(v=>Number.isFinite(v)&&v>=0))throw Error("Invalid solid physical inputs, zero-start history, or mesh indices");
 return c;
}
export function solveSolidTransient(input:SolidTransientInput):Promise<SolidTransientReceipt>{
 const config=validateSolidTransient(input);
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL("./solidTransientWorker.ts",import.meta.url),{type:"module"}),timer=setTimeout(()=>{w.terminate();reject(Error("Solid transient worker timed out"));},180000);
  w.onerror=e=>{clearTimeout(timer);w.terminate();reject(Error(e.message))};
  w.onmessage=e=>{clearTimeout(timer);w.terminate();if(e.data.error){reject(Error(e.data.error));return}
   const r=e.data.result as SolidTransientReceipt;
   if(r.method!=="DIRECT_TET10_NEWMARK_RAYLEIGH"||r.status!=="HOLD_DYNAMIC_WELD_DESIGN_QUALIFICATION"||!Number.isFinite(r.mass_kg)||r.mass_kg<=0||r.points.length!==config.total_force_history_n.length||r.points.some((p,i)=>!Number.isFinite(p.time_s)||Math.abs(p.time_s-i*config.dt_s)>1e-10||!Number.isFinite(p.relative_residual)||p.relative_residual>1e-6||p.signed_gauge_stress_pa.length!==config.gauge_nodes.length||p.signed_gauge_stress_pa.some(s=>s.length!==6||s.some(v=>!Number.isFinite(v))))){reject(Error("Invalid solid transient receipt"));return}
   resolve({...r,input});
  };w.postMessage(config)
 });
}
