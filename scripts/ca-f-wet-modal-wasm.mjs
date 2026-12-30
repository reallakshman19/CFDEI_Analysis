import assert from "node:assert/strict";
import fs from "node:fs";
import {resolve} from "node:path";
import init,{run_shell_modal_wasm} from "../packages/solver-fea/src/wasm-shell-candidate/fea_kernel_rs.js";
await init({module_or_path:fs.readFileSync("packages/solver-fea/src/wasm-shell-candidate/fea_kernel_rs_bg.wasm")});
const root=resolve(process.argv[2]),rows=[];
for(const n of [20,40,60]){
 const c=JSON.parse(fs.readFileSync(resolve(root,"wet-"+n+".json"))),solves=[];
 for(const tag of ["dry","wet"]){const h=run_shell_modal_wasm(c[tag]);try{solves.push(h.summary())}finally{h.free()}}
 const [a,b]=solves;
 const row={axialElements:n,settings:c.settings,steelMassKg:c.steelMassKg,fluidMassKg:c.fluidMassKg,handDryHz:c.handDryHz,handWetHz:c.handWetHz,dry:a,wet:b,dryFrequencyErrorPct:100*Math.abs(a.modes[0].frequency_hz-c.handDryHz)/c.handDryHz,wetFrequencyErrorPct:100*Math.abs(b.modes[0].frequency_hz-c.handWetHz)/c.handWetHz,dryMassErrorPct:100*Math.abs(a.total_mass_kg-c.steelMassKg)/c.steelMassKg,wetMassErrorPct:100*Math.abs(b.total_mass_kg-c.steelMassKg-c.fluidMassKg)/(c.steelMassKg+c.fluidMassKg),massScalingFrequencyErrorPct:100*Math.abs(b.modes[0].frequency_hz/a.modes[0].frequency_hz-Math.sqrt(c.steelMassKg/(c.steelMassKg+c.fluidMassKg)))/Math.sqrt(c.steelMassKg/(c.steelMassKg+c.fluidMassKg))};
 assert(row.massScalingFrequencyErrorPct<.01);rows.push(row);console.log(n,JSON.stringify({dry:a.modes[0].frequency_hz,wet:b.modes[0].frequency_hz,dryError:row.dryFrequencyErrorPct,wetError:row.wetFrequencyErrorPct,dryMassError:row.dryMassErrorPct,wetMassError:row.wetMassErrorPct,converged:[a.converged,b.converged]}));
}
const a=rows.at(-2),b=rows.at(-1),meshChangePct=100*Math.abs(b.wet.modes[0].frequency_hz-a.wet.modes[0].frequency_hz)/b.wet.modes[0].frequency_hz;
fs.writeFileSync(resolve(root,"wet-modal-comparison.json"),JSON.stringify({status:"HOLD_GENERAL_FSI_AND_PHYSICAL_DAMPING",boundedWithin5Pct:b.wetFrequencyErrorPct<=5&&b.dryFrequencyErrorPct<=5&&b.wetMassErrorPct<=1&&meshChangePct<=5,meshChangePct,rows},null,2));
