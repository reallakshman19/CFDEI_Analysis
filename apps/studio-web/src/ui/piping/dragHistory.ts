import registry from "./refinementRecords.json";

// Pinned archive inputs from CFDEI-old 4d2c68d, run-ir03-e1-dfg-matrix.mjs.
// These are source properties of the records, never live solver inputs.
export function dragHistory(){
 return registry.groups.filter(g=>g.id==="DFG-20"||g.id==="DFG-100").flatMap(g=>{
   const re=g.id==="DFG-20"?20:100;
   const diameterM=.1,nu=.001,density=1,meanSpeed=re*nu/diameterM;
   const range=g.metrics.drag!.range!;
   return g.rows.map(r=>{
     if(!("history" in r)||!("drag" in r.actual)||!r.step_s)throw Error("Missing archived DFG history");
     const cd=r.actual.drag,step=r.step_s;
     const history=r.history!,cycles="refined_cycles" in r?r.refined_cycles:undefined;
     const cycle=cycles?.at(-1),previous=cycles?.at(-2);
     const u=step*meanSpeed*r.mesh/diameterM;
     const nearest=Math.min(range[1],Math.max(cd,range[0]));
     return {series:g.id,id:r.id,receipt:r.receipt_sha256,mesh:r.mesh,step,
       sampleStartS:history.physical_window_start_s,endS:history.actual_end_s,
       statistic:re===20?"Sample mean":"Final refined lift cycle maximum",
       startS:cycle?.start_s??history.physical_window_start_s,stopS:cycle?.end_s??history.actual_end_s,
       cd,range,relativeMissPct:100*Math.abs(cd-nearest)/nearest,
       priorMax:previous?.drag_max??null,lastMax:cycle?.drag_max??null,
       cycleShift:cycle&&previous?cycle.drag_max-previous.drag_max:null,
       density,diameterM,meanSpeed,latticeSpeed:u,
       impliedMomentumExchange:cd*u*u*r.mesh/2,
       impliedForcePerLengthNpm:cd*density*meanSpeed**2*diameterM/2};
   });
 });
}
