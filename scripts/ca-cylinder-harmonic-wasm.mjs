import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
const folder=resolve(process.argv[2]),mod=await import(pathToFileURL(resolve(folder,"fea_kernel_rs.js")).href);
await mod.default({module_or_path:readFileSync(resolve(folder,"fea_kernel_rs_bg.wasm"))});
const cases=[],R=.25,t=.005,L=.5,E=200e9,nu=.3,rho=7850,eta=.02,p=1e5,nz=4,f0=Math.sqrt(E/(rho*(1-nu*nu)))/(2*Math.PI*R),u0=(1-nu*nu)*p*R*R/(E*t);
for(const nc of [24,48,96]){
 const nodes=[],quad=[],supports=[];
 for(let j=0;j<=nz;j++)for(let i=0;i<nc;i++){
  const a=2*Math.PI*i/nc,id=j*nc+i;nodes.push(R*Math.cos(a),R*Math.sin(a),L*j/nz);
  supports.push({node_index:id,fixed_dofs:[j===0&&i===nc/4,j===0&&(i===0||i===nc/2),true,false,false,false]});
  if(j<nz){const k=j*nc+(i+1)%nc;quad.push(id,k,k+nc,id+nc);}
 }
 for(const ratio of [.1,.5,.8,1.2]){
  const n=quad.length/4,req={node_coords:nodes,quad_conn:quad,elem_thickness_m:Array(n).fill(t),youngs_modulus_pa:E,poissons_ratio:nu,density_kg_m3:rho,
   supports,frequency_hz:f0*ratio,loss_factor:eta,pressure_real_pa:Array(n).fill(p),pressure_imag_pa:Array(n).fill(0)};
  const r=mod.run_shell_harmonic_pressure_candidate_wasm(req);
  let re=0,im=0;for(let i=nc*2;i<nc*3;i++){re+=(r.real_u[i*6]*nodes[3*i]+r.real_u[6*i+1]*nodes[3*i+1])/R/nc;im+=(r.imag_u[i*6]*nodes[3*i]+r.imag_u[6*i+1]*nodes[3*i+1])/R/nc;}
  const den=(1-ratio*ratio)**2+eta**2,ar=u0*(1-ratio*ratio)/den,ai=-u0*eta/den,errorPct=100*Math.hypot(re-ar,im-ai)/Math.hypot(ar,ai);
  const row={nc,ratio,frequencyHz:req.frequency_hz,radialRealM:re,radialImagM:im,referenceRealM:ar,referenceImagM:ai,errorPct,residual:r.relative_equation_residual,status:errorPct<=5?"WITHIN":"HOLD_DIFFERENCE"};
  assert(Number.isFinite(errorPct)&&r.relative_equation_residual<=1e-6);cases.push(row);console.log(JSON.stringify(row));
 }
}
writeFileSync(resolve(folder,"harmonic-wasm-receipt.json"),JSON.stringify(cases,null,2));
