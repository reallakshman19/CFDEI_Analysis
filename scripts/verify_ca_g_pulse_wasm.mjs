import assert from "node:assert/strict";
import fs from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
const root=resolve(process.argv[2]),runtime=resolve(process.argv[3]);
const wasm=await import(pathToFileURL(resolve(runtime,"fea_kernel_rs.js")));
await wasm.default({module_or_path:fs.readFileSync(resolve(runtime,"fea_kernel_rs_bg.wasm"))});
const rows=[];
for(const n of [32,64,128])for(const sign of [1,-1]){
 const f=JSON.parse(fs.readFileSync(resolve(root,`pulse-${sign}-${n}.json`)));
 const shell=wasm.run_shell_traction_transient_wasm(f.shell),solid=wasm.run_solid_traction_transient_wasm(f.control.solidInput.config);
 assert.equal(shell.points.length,2*n+1);assert.equal(solid.points.length,n+1);assert(Math.abs(solid.mass_kg-2.355)<1e-10);
 for(const [r,key] of [[shell,"relative_equation_residual"],[solid,"relative_residual"]])assert(Math.max(...r.points.map(p=>p[key]))<1e-6);
 const receipt={n,sign,shell,solid};rows.push(receipt);
 fs.writeFileSync(resolve(root,`wasm-${sign}-${n}.json`),JSON.stringify(receipt));
}
const same=(a,b,field,stride=1,sign=1)=>{
 let sum=0,den=0,peak=0,err=0;
 for(let i=0;i<a.points.length;i++){
  const x=a.points[i][field].flat(),y=b.points[stride*i][field].flat();
  for(let j=0;j<x.length;j++){sum+=(x[j]-sign*y[j])**2;den+=y[j]**2;peak=Math.max(peak,Math.abs(y[j]));err=Math.max(err,Math.abs(x[j]-sign*y[j]));}
 }
 return {rmsPct:100*Math.sqrt(sum/Math.max(den,1e-40)),peakScaledPct:100*err/Math.max(peak,1e-20)};
};
const report={orientation:[],refinement:[]};
const fields=[["shell","gauge_u_m"],["solid","gauge_displacement_m"],["solid","signed_gauge_stress_pa"]];
for(const n of [32,64,128]){
 const p=rows.find(x=>x.n===n&&x.sign===1),q=rows.find(x=>x.n===n&&x.sign===-1);
 for(const [m,f] of fields){const metric=same(p[m],q[m],f,1,-1);assert(metric.peakScaledPct<1e-4);report.orientation.push({n,method:m,field:f,...metric});}
}
for(const n of [32,64]){
 const a=rows.find(x=>x.n===n&&x.sign===1),b=rows.find(x=>x.n===2*n&&x.sign===1);
 for(const [m,f] of [...fields,["shell","gauge_top_pa"],["shell","gauge_bottom_pa"]]){
  const metric=same(a[m],b[m],f,2);report.refinement.push({n,finer:2*n,method:m,field:f,...metric});
 }
}
fs.writeFileSync(resolve(root,"wasm-signed-comparison.json"),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
const final=report.refinement.filter(r=>r.n===64);
assert(final.every(x=>x.rmsPct<5),"Time refinement not qualified; inspect evidence.");
