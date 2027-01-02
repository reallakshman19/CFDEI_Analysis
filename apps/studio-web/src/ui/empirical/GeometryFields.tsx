import type { EmpiricalFieldMap, EmpiricalFieldProvenance, EmpiricalWorkspaceTabId } from "@g3d/core-contracts";
import {geometryFieldKeys} from "./mechanismAuthoringGeometry";
import { PARAM_BOUNDS, SizeField } from "./parametric2dCore";
type Method=Exclude<EmpiricalWorkspaceTabId,"benchmarks">;
const run=["span_m","od_m","wall_m","route_z_m","elev_y_m"];
export const geometryKeys:Record<Method,string[]>={
  fit:run, mechanical:run, multiphase_slug:[...geometryFieldKeys("multiphase_slug"),"route_z_m","elev_y_m","axis_x_sign"],
  fip_t26:["diameter_m","main_id_m","length_m","span_m","station_frac"],
  aiv_t27:[...geometryFieldKeys("aiv_t27"),"route_z_m","elev_y_m","axis_x_sign"],
  cavitation:[...geometryFieldKeys("cavitation"),"route_z_m","elev_y_m","axis_x_sign"],
  transient:geometryFieldKeys("transient"),
  sbc:["length_m","od_m","id_m","tip_mass_kg"],
  thermowell_ei_t4:["length_m","root_od_m","tip_od_m","bore_m"],
  thermowell_ptc193:["insertion_m","root_od_mm","tip_od_mm","bore_id_mm"],
  b313_elbow:geometryFieldKeys("b313_elbow"),
  bs7608_fatigue:[...geometryFieldKeys("bs7608_fatigue"),"stress_amp_mpa","scf"],
};
export function GeometryFields({method,inputs,commit,provenance}:{
  method:Method;provenance:Record<string,EmpiricalFieldProvenance>;inputs:EmpiricalFieldMap;commit:(key:string,value:string|number)=>void;
}){
  return <div className="flex flex-wrap gap-3 border-b border-slate-800 bg-slate-900 px-3 py-1">
    {geometryKeys[method].map(k=>{
      const bound=PARAM_BOUNDS[k],value=inputs[k];
      const canonical=["aiv_t27","cavitation","multiphase_slug"].includes(method)&&["route_z_m","elev_y_m","axis_x_sign"].includes(k);
      const fallback=canonical&&(value===undefined||value==="")?(k==="axis_x_sign"?1:0):undefined;
      return <div key={k} className="min-w-[150px] max-w-52 flex-1">
        <SizeField provenance={fallback!==undefined?{source:"preset",detail:"Explicit local canonical orientation; review before transfer"}:provenance[k]??{source:"missing"}} label={bound?.label??k.replaceAll("_"," ")} testId={"geometry-"+k} bound={bound}
          value={typeof value==="number"?value:fallback} onClear={()=>commit(k,"")} onCommit={v=>commit(k,v)}/>
      </div>;
    })}
  </div>;
}
