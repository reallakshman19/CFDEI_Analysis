import type {SurfaceTractionSource,SurfaceTractionShellSettings,SurfaceTractionShellResult} from "@g3d/core-contracts";
import {refineMappedShell} from "./surfaceTractionShellRefinement";
import {transferSurfaceTraction} from "./surfaceTractionTransfer";
/** Only a reviewed, explicit clamped shell midsurface; output is candidate stress, not weld qualification. */
export function buildSurfaceTractionShellConfig(source:SurfaceTractionSource,settings:SurfaceTractionShellSettings){
 const t=transferSurfaceTraction(source),{thicknessM:th,youngsModulusPa:E,poissonsRatio:nu,densityKgM3:rho,fixedNodeIds:fix}=settings;
 if(!settings.reviewConfirmed||typeof settings.modelEvidenceRef!=="string"||!settings.modelEvidenceRef.trim()||![th,E,nu,rho].every(Number.isFinite)||th<=0||E<=0||nu<=-1||nu>=.5||rho<=0||
 !Array.isArray(fix)||fix.length<3||new Set(fix).size!==fix.length||t.nodalLoads.length>7000||fix.length>=t.nodalLoads.length)throw Error("Explicit reviewed shell midsurface, material, thickness and clamped node identities required.");
 const nodeIds=t.nodalLoads.map(n=>n.id),ids=new Map(nodeIds.map((id,i)=>[id,i])),fixed=fix.map(id=>{const i=ids.get(id);if(i===undefined)throw Error("Clamp identity not on target mesh.");return i;});
 const node_coords=t.nodalLoads.flatMap(n=>n.positionM),quad_conn=source.targetFaces.flatMap(f=>f.nodes.map(id=>ids.get(id)!));
 const p=fixed.map(i=>t.nodalLoads[i].positionM);
 // Noncollinear anchors, not automatic support. One connected target component must be anchored.
 const base=p[0],a=p.reduce((best,q)=>Math.hypot(...q.map((x,k)=>x-base[k]))>Math.hypot(...best.map((x,k)=>x-base[k]))?q:best,p[0]).map((x,k)=>x-base[k]);
 if(!p.some(q=>{const b=q.map((x,k)=>x-base[k]);return Math.hypot(a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])>1e-12;}))throw Error("Clamped nodes are coincident or collinear.");
 const neighbors=Array.from({length:nodeIds.length},()=>new Set<number>());
 for(const f of source.targetFaces){const q=f.nodes.map(id=>ids.get(id)!);for(let i=0;i<4;i++){neighbors[q[i]].add(q[(i+1)%4]);neighbors[q[(i+1)%4]].add(q[i]);}}
 const visited=new Set<number>([fixed[0]]),stack=[fixed[0]];
 while(stack.length){for(const i of neighbors[stack.pop()!])if(!visited.has(i)){visited.add(i);stack.push(i);}}
 if(visited.size!==nodeIds.length)throw Error("Disconnected shell interface; no automatically invented clamps.");
 const cfg={node_coords,quad_conn,thickness_m:th,youngs_modulus_pa:E,poissons_ratio:nu,density_kg_m3:rho,
 supports:fixed.map(node_index=>({node_index,fixed_dofs:[true,true,true,true,true,true]})),uniform_pressure_pa:0,nodal_loads:t.nodalLoads.map((n,node_index)=>({node_index,load_6dof:[...n.forceN,...n.coupleNm]}))};
 return refineMappedShell(cfg,nodeIds,settings.refinementLevels??0);
}
export function solveSurfaceTractionShell(source:SurfaceTractionSource,settings:SurfaceTractionShellSettings):Promise<SurfaceTractionShellResult>{
 const {cfg,nodeIds}=buildSurfaceTractionShellConfig(source,settings);
 const levels=settings.refinementLevels??0;
 // Progressive solves share the isolated worker allocator, and expose actual convergence.
 // A fresh high-level mesh can exhaust the bounded WASM heap despite staged success.
 const configs=Array.from({length:levels+1},(_,i)=>i===levels?cfg:buildSurfaceTractionShellConfig(source,{...settings,refinementLevels:i as 0|1|2}).cfg);
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL("./surfaceTractionShellWorker.ts",import.meta.url),{type:"module"});
  const timeout=setTimeout(()=>{worker.terminate();reject(Error("Explicit static shell worker timed out."));},90000);
  worker.onerror=e=>{clearTimeout(timeout);worker.terminate();reject(Error(e.message));};
  worker.onmessage=e=>{clearTimeout(timeout);worker.terminate();if(e.data.error){reject(Error(e.data.error));return;}
   const r=e.data.result,disp=Array.from(r.nodal_disp_f32 as ArrayLike<number>),stress=Array.from(r.nodal_von_mises_f32 as ArrayLike<number>);
   if(disp.length!==3*nodeIds.length||stress.length!==nodeIds.length||![r.max_disp_m,r.max_von_mises_pa,...disp,...stress].every(Number.isFinite)){reject(Error("Invalid structural result."));return;}
   resolve({method:"LINEAR_MITC4_MAPPED_TRACTION_STATIC",status:"HOLD_WELD_STRESS_AND_FATIGUE",runtime:"ISOLATED_RUST_WASM",sourceId:source.sourceId,targetMeshId:source.targetMeshId,settings:structuredClone(settings),nodeIds,nodeCoordsM:cfg.node_coords,quads:cfg.quad_conn,displacementM:disp,nodalSurfaceVmPa:stress,maxDisplacementM:r.max_disp_m,maxSurfaceVmPa:r.max_von_mises_pa,convergence:e.data.convergence});
  };worker.postMessage(configs);
 });
}
