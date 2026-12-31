import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {refineMappedShell} from "../packages/solver-fea/src/surfaceTractionShellRefinement.ts";
import {transferSurfaceTraction} from "../packages/solver-fea/src/surfaceTractionTransfer.ts";
const root=resolve(process.argv[2]),out=resolve(process.argv[3]);mkdirSync(out,{recursive:true});
const cases=["bodyfit_elbow_8","bodyfit_elbow_12","bodyfit_elbow_16"];
function nativeReceipt(target,cfg,nodeIds){
 mkdirSync(target,{recursive:true});
 writeFileSync(resolve(target,"shell-config.json"),JSON.stringify(cfg));
 const csv=(name,rows)=>writeFileSync(resolve(target,name),rows.map(r=>r.join(",")).join("\n")+"\n");
 csv("native-coords.csv",nodeIds.map((_,i)=>cfg.node_coords.slice(3*i,3*i+3)));
 csv("native-quads.csv",Array.from({length:cfg.quad_conn.length/4},(_,i)=>cfg.quad_conn.slice(4*i,4*i+4)));
 csv("native-supports.csv",cfg.supports.map(v=>[v.node_index]));
 csv("native-loads.csv",cfg.nodal_loads.map(v=>[v.node_index,...v.load_6dof]));
 csv("native-material.csv",[[cfg.thickness_m,cfg.youngs_modulus_pa,cfg.poissons_ratio,cfg.density_kg_m3]]);
 writeFileSync(resolve(target,"node-ids.json"),JSON.stringify(nodeIds));
}
for(const name of cases){
 const dir=resolve(root,name),sourceSpec=JSON.parse(readFileSync(resolve(dir,"case-input.json"),"utf8"));
 const radius=sourceSpec.pipeIdMm/2000,R=2*radius*sourceSpec.bendRadiusRatio;
 assert.equal(sourceSpec.domainMode,"internal_pipe_bend");assert.equal(sourceSpec.internalMeshMethod,"body_fitted_elbow");
 // Deliberately synthetic reviewed wall/material/clamp control, not actual pipe design.
 const thickness=.001,offset=thickness/2;
 for(const basis of ["pressure","total"]){
  if(process.argv.includes("--pressure-only")&&basis==="total")continue;
  const s=JSON.parse(readFileSync(resolve(dir,"surface-traction-"+basis+"-source.json"),"utf8"));
  const minX=Math.min(...s.sourceVertices.map(p=>p.positionM[0]));
  const sourceById=new Map(s.sourceVertices.map(v=>[v.id,v.positionM]));
  let maxRadiusDeviationM=0;
  s.targetNodes=s.targetNodes.map(n=>{
   const p=sourceById.get(n.sourceVertexId);const [x,y,z]=p;
   let c;if(x<=1e-10)c=[x,0,0];else if(y>=R-1e-10)c=[R,y,0];else{const angle=Math.atan2(x,R-y);c=[R*Math.sin(angle),R*(1-Math.cos(angle)),0];}
   const r=p.map((x,i)=>x-c[i]),rnorm=Math.hypot(...r);maxRadiusDeviationM=Math.max(maxRadiusDeviationM,Math.abs(rnorm-radius));assert(Math.abs(rnorm-radius)<=.01*radius,[name,p,c,rnorm,radius]);
   return {...n,positionM:p.map((v,i)=>v+offset*r[i]/rnorm)};
  });
  s.targetMeshId="SYNTHETIC_MIDSURFACE_1mm:"+s.sourceMeshId;s.maxOffsetM=offset;s.fullPatchReviewed=true;
  const fixedNodeIds=s.targetNodes.filter(n=>Math.abs(sourceById.get(n.sourceVertexId)[0]-minX)<1e-10).map(n=>n.id);
  assert.equal(fixedNodeIds.length,4*sourceSpec.bodyFitSectionCells);
  const settings={reviewConfirmed:true,modelEvidenceRef:"Synthetic benchmark: 1 mm wall shell midsurface, E=200 GPa, nu=.3, density=7850, exact inlet ring clamped, outlet free; actual source wall-load snapshot only, no end caps, no prestress. Not an industrial weld or allowable.",thicknessM:thickness,youngsModulusPa:200e9,poissonsRatio:.3,densityKgM3:7850,fixedNodeIds};
  const t=transferSurfaceTraction(s),nodeIds=t.nodalLoads.map(n=>n.id),index=new Map(nodeIds.map((id,i)=>[id,i]));
  const cfg={node_coords:t.nodalLoads.flatMap(n=>n.positionM),quad_conn:s.targetFaces.flatMap(f=>f.nodes.map(id=>index.get(id))),thickness_m:thickness,youngs_modulus_pa:settings.youngsModulusPa,poissons_ratio:settings.poissonsRatio,density_kg_m3:settings.densityKgM3,
   supports:fixedNodeIds.map(id=>({node_index:index.get(id),fixed_dofs:[true,true,true,true,true,true]})),uniform_pressure_pa:0,nodal_loads:t.nodalLoads.map((n,node_index)=>({node_index,load_6dof:[...n.forceN,...n.coupleNm]}))};
  const target=resolve(out,name+"_"+basis);mkdirSync(target,{recursive:true});
  nativeReceipt(target,cfg,nodeIds);
  writeFileSync(resolve(target,"source.json"),JSON.stringify({...s,fullPatchReviewed:false}));
  writeFileSync(resolve(target,"settings.json"),JSON.stringify({...settings,reviewConfirmed:false}));
  writeFileSync(resolve(target,"node-ids.json"),JSON.stringify(nodeIds));writeFileSync(resolve(target,"geometry-receipt.json"),JSON.stringify({nominalFluidRadiusM:radius,maxRadiusDeviationM,physicalOffsetM:offset,scope:"Offset actual faceted source geometry using analytic centerline radial direction; synthetic wall/material/clamp."}));console.log(name,basis,nodeIds.length,"clamps",fixedNodeIds.length,"radius deviation m",maxRadiusDeviationM);
  if(name==="bodyfit_elbow_8"||basis==="total"){
   const level=name==="bodyfit_elbow_8"?2:1,refined=refineMappedShell(cfg,nodeIds,level),refDir=resolve(out,name+"_"+basis+"_refined");
   nativeReceipt(refDir,refined.cfg,refined.nodeIds);
   writeFileSync(resolve(refDir,"source.json"),JSON.stringify({...s,fullPatchReviewed:false}));
   writeFileSync(resolve(refDir,"settings.json"),JSON.stringify({...settings,refinementLevels:level,reviewConfirmed:false}));
   writeFileSync(resolve(refDir,"refinement.json"),JSON.stringify({level,originalTargetNodes:nodeIds.length,derivedNodes:refined.nodeIds.length,originalNodalLoads:cfg.nodal_loads.length,sourceMeshId:s.sourceMeshId,originalTargetMeshId:s.targetMeshId}));
  }
 }
}
