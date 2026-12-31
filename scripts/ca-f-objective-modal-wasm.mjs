import assert from "node:assert/strict";
import fs from "node:fs";
import {resolve} from "node:path";
const root=resolve(process.argv[2]),runtime=resolve(process.argv[3]);
const api=await import(resolve(runtime,"fea_kernel_rs.js"));await api.default({module_or_path:fs.readFileSync(resolve(runtime,"fea_kernel_rs_bg.wasm"))});
const rows=[];for(const n of [20,40,60,80]){
 const c=JSON.parse(fs.readFileSync(resolve(root,"wet-"+n+".json"))),solves=[];
 for(const tag of ["dry","wet"]){const h=api.run_shell_modal_objective_wasm({...c[tag],rel_tol:1e-8});try{solves.push(h.summary())}finally{h.free()}}
 const [a,b]=solves,err=(x,y)=>100*Math.abs(x-y)/y;
 const beamDry={...c.beamDry,nodes_m:Array.from({length:n+1},(_,i)=>[c.settings.lengthM*i/n,0,0]),segments:Array.from({length:n},(_,i)=>({...c.beamDry.segments[0],start_node:i,end_node:i+1}))};
 const ba=api.run_pipe_beam_modal_stable_wasm(beamDry),bb=api.run_pipe_beam_modal_stable_wasm({...beamDry,fluid_density_kg_m3:c.settings.fluidDensityKgM3});
 const row={n,handDryHz:c.handDryHz,handWetHz:c.handWetHz,objectiveDry:a,objectiveWet:b,stableBeamDry:ba,stableBeamWet:bb,shellDryErrorsPct:a.modes.map(m=>err(m.frequency_hz,c.handDryHz)),shellWetErrorsPct:b.modes.map(m=>err(m.frequency_hz,c.handWetHz)),stableBeamDryErrorsPct:ba.modes.map(m=>err(m.frequency_hz,c.handDryHz)),stableBeamWetErrorsPct:bb.modes.map(m=>err(m.frequency_hz,c.handWetHz))};
 assert(Math.max(...row.stableBeamDryErrorsPct,...row.stableBeamWetErrorsPct)<1);
 rows.push(row);console.log(n,JSON.stringify({shellDry:row.shellDryErrorsPct,shellWet:row.shellWetErrorsPct,beamDry:row.stableBeamDryErrorsPct,beamWet:row.stableBeamWetErrorsPct}));
}
fs.writeFileSync(resolve(root,"objective-modal-comparison.json"),JSON.stringify({status:"HOLD_GENERAL_FSI_AND_PHYSICAL_DAMPING",rows},null,2));
