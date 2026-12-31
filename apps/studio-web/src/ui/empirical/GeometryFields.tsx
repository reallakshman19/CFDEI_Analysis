import type { EmpiricalFieldMap, EmpiricalFieldProvenance, EmpiricalWorkspaceTabId } from "@g3d/core-contracts";
import { PARAM_BOUNDS, SizeField } from "./parametric2dCore";
type Method=Exclude<EmpiricalWorkspaceTabId,"benchmarks">;
const run=["span_m","od_m","wall_m","route_z_m","elev_y_m"];
export const geometryKeys:Record<Method,string[]>={
  fit:run, mechanical:run, multiphase_slug:[...run,"bend_angle_deg","outlet_m"],
  fip_t26:["diameter_m","main_id_m","length_m","span_m","station_frac"],
  aiv_t27:["main_od_mm","main_wall_mm","branch_od_mm","span_m","length_m","station_frac"],
  cavitation:["pipe_id_m","span_m","station_frac"],
  transient:["reach_m","pipe_id_m","route_z_m","elev_y_m"],
  sbc:["length_m","od_m","id_m","tip_mass_kg"],
  thermowell_ei_t4:["length_m","root_od_m","tip_od_m","bore_m"],
  thermowell_ptc193:["insertion_m","root_od_mm","tip_od_mm","bore_id_mm"],
  b313_elbow:["od_mm","wall_mm","bend_radius_m","bend_angle_deg"],
  bs7608_fatigue:["wall_mm","od_mm","stress_amp_mpa","scf"],
};
export function GeometryFields({method,inputs,commit,provenance}:{
  method:Method;provenance:Record<string,EmpiricalFieldProvenance>;inputs:EmpiricalFieldMap;commit:(key:string,value:string|number)=>void;
}){
  return <div className="flex flex-wrap gap-3 border-b border-slate-800 bg-slate-900 px-3 py-1">
    {geometryKeys[method].map(k=>{
      const bound=PARAM_BOUNDS[k],value=inputs[k];
      return <div key={k} className="min-w-24 max-w-44 flex-1">
        <SizeField provenance={provenance[k]??((k==="route_z_m"||k==="elev_y_m")?{source:"preset",detail:"Coplanar 0 m"}:{source:"missing"})} label={bound?.label??k.replaceAll("_"," ")} testId={"geometry-"+k} bound={bound}
          value={typeof value==="number"?value:undefined} onClear={()=>commit(k,"")} onCommit={v=>commit(k,v)}/>
      </div>;
    })}
  </div>;
}
