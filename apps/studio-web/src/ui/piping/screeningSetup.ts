import type {EmpiricalCalculatorPort} from "@g3d/core-contracts";
import type {EmpiricalFieldMap as MapOfFields,EmpiricalMethodId,InstalledLayout,PipingNetworkSpec as Net,PipingSegmentSpec as Span} from "@g3d/core-contracts";
export type Method=Exclude<EmpiricalMethodId,"benchmarks">;
const bore=(s:Span)=>(s.outerDiameterMm-2*s.wallThicknessMm)/1000;
export function closedBranches(net:Net,layout:InstalledLayout,main:Span){
 const ids=[main.startNodeId,main.endNodeId];
 const tips=new Set(net.nodes.filter(n=>n.kind==="dead_leg"&&layout.edges.get(n.id)?.length===1).map(n=>n.id));
 const branches=new Set(net.nodes.filter(n=>ids.includes(n.id)&&n.kind==="tee"&&layout.edges.get(n.id)?.length===3)
   .map(n=>layout.bodies.get(n.id)?.ports[2]?.span).filter(Boolean));
 return net.segments.filter(s=>s.id!==main.id&&branches.has(s.id)&&
   (ids.includes(s.startNodeId)&&tips.has(s.endNodeId)||ids.includes(s.endNodeId)&&tips.has(s.startNodeId)));
}
export function spanFields(method:Method,s:Span,l:InstalledLayout,branch?:Span):MapOfFields{
 const id=bore(s),reach=l.spans.get(s.id)?.length;
 const fluid={density_kg_m3:s.fluidDensityKgM3,velocity_m_s:s.fluidVelocityMs,viscosity_pa_s:s.fluidViscosityPaS};
 switch(method){
  case "fip_t26":return {...fluid,sound_m_s:s.speedOfSoundMs,main_id_m:id,
    diameter_m:branch?bore(branch):undefined,length_m:branch?l.spans.get(branch.id)?.length:undefined};
  case "fit":return {...fluid,units:"SI",phase:s.fluidPhase==="two_phase"?"multiphase":s.fluidPhase,flow_basis:"velocity",
    od_m:s.outerDiameterMm/1000,wall_m:s.wallThicknessMm/1000,id_m:id,span_m:reach,support:s.supportClass};
  case "transient":return {pipe_id_m:id,reach_m:reach,density_kg_m3:s.fluidDensityKgM3,phase:s.fluidPhase};
  case "aiv_t27":return {main_od_mm:s.outerDiameterMm,main_wall_mm:s.wallThicknessMm};
  case "cavitation":return {phase:s.fluidPhase,pressure_basis:"absolute"};
  default:return {};
 }
}
export function runScreen(engine:EmpiricalCalculatorPort,method:Method,inputs:MapOfFields,axis:string,list:string){
 if(method==="fip_t26"&&["end_correction_factor","velocity_m_s"].some(k=>inputs[k]==null||String(inputs[k]).trim()===""))
   throw Error("Enter the velocity and reviewed end correction");
 if(!axis)return [{inputs,result:engine.evaluate(method,inputs)}];
 const lengthKey=method==="fit"?"span_m":"length_m";
 if(!["fit","fip_t26"].includes(method)||![lengthKey,"velocity_m_s"].includes(axis))throw Error("Choose a supported sweep variable");
 if(method==="fit"&&axis==="velocity_m_s"&&(inputs.flow_basis!=="velocity"||inputs.phase==="multiphase"))
   throw Error("Use an explicit single-phase velocity basis");
 const xs=list.split(",").map(s=>{
   const v=+s;
   if(!s.trim()||!Number.isFinite(v)||v<0||(axis===lengthKey&&v===0))throw Error("Use positive lengths or nonnegative velocities");
   return v;
 });
 if(xs.length<2||xs.length>12||new Set(xs).size!==xs.length)throw Error("Use 2–12 distinct values");
 return xs.map(x=>{
   const fields={...inputs,[axis]:x};
   return {inputs:fields,result:engine.evaluate(method,fields)};
 });
}
