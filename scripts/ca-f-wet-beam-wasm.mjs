import fs from "node:fs";
import {resolve} from "node:path";
import init,{run_pipe_beam_modal_wasm} from "../packages/solver-fea/src/wasm-shell-candidate/fea_kernel_rs.js";
await init({module_or_path:fs.readFileSync("packages/solver-fea/src/wasm-shell-candidate/fea_kernel_rs_bg.wasm")});
const root=resolve(process.argv[2]),c=JSON.parse(fs.readFileSync(resolve(root,"wet-40.json"))),rows=[];
for(const n of [10,20,40,60]){
 const dry={...c.beamDry,nodes_m:Array.from({length:n+1},(_,i)=>[c.settings.lengthM*i/n,0,0]),segments:Array.from({length:n},(_,i)=>({...c.beamDry.segments[0],start_node:i,end_node:i+1}))};
 const a=run_pipe_beam_modal_wasm(dry),b=run_pipe_beam_modal_wasm({...dry,fluid_density_kg_m3:c.settings.fluidDensityKgM3});
 const error=(x,y)=>100*Math.abs(x-y)/y;
 rows.push({n,dry:a,wet:b,dryErrorsPct:a.modes.map(m=>error(m.frequency_hz,c.handDryHz)),wetErrorsPct:b.modes.map(m=>error(m.frequency_hz,c.handWetHz)),dryMassErrorPct:error(a.total_mass_kg,c.steelMassKg),wetMassErrorPct:error(b.total_mass_kg,c.steelMassKg+c.fluidMassKg)});
}
for(const r of rows)r.status=Math.max(...r.dryErrorsPct,...r.wetErrorsPct,r.dryMassErrorPct,r.wetMassErrorPct)<=5?"WITHIN_ANALYTIC_CONTROL":"HOLD_BEAM_DIFFERENCE";
fs.writeFileSync(resolve(root,"wet-beam-comparison.json"),JSON.stringify({handDryHz:c.handDryHz,handWetHz:c.handWetHz,rows},null,2));console.log(rows.map(r=>({n:r.n,dry:r.dryErrorsPct,wet:r.wetErrorsPct,status:r.status})));
