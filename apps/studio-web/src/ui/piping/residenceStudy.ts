import type {bindFlow} from "./installedDomain";
import type {Record3D} from "./phaseBalance";
import {compareSteps} from "./pressurePair";
type Bound=ReturnType<typeof bindFlow>;

/** Nominal hydraulic residence, not particle age or a criterion for fully developed flow. */
export function residenceScale({mapping:m,spec}:Bound){
 let volumeM3=0;
 for(let i=1;i<m.stations.length;i++){
   const a=m.stations[i-1],b=m.stations[i],dx=b.xM-a.xM;
   if(!(dx>0&&a.boreM>0&&b.boreM>0))throw Error("Check the hydraulic section lengths and bores.");
   volumeM3+=Math.PI*dx*(a.boreM**2+a.boreM*b.boreM+b.boreM**2)/12;
 }
 const flowM3s=Math.PI*m.boreM**2/4*spec.inletVelocityMs[0];
 const seconds=volumeM3/flowM3s;
 if(!Number.isFinite(seconds)||seconds<=0)throw Error("Check the inlet flow and installed volume.");
 return {volumeM3,flowM3s,seconds};
}

export function residenceStudy(bound:Bound,source:Record3D,fine:Record3D,requested:number,relative:boolean){
 if(!Number.isFinite(requested)||requested<=0)throw Error("Enter positive residence times.");
 const {spec}=bound,scale=residenceScale(bound);
 const end=(spec.stratifiedSlugControl??spec.cavitationVenturi)!.durationS;
 const requestedStart=end-requested*scale.seconds;
 const start=Math.max(source.rows[0]?.timeS,fine.rows[0]?.timeS,spec.inletRampS??0,requestedStart);
 const pressure=compareSteps(bound,source,fine,start,relative);
 const coverage=(end-start)/scale.seconds;
 const clipped=start>requestedStart;
 function integrate(data:Record3D){
   const rows=data.rows;
   let qIn=0,qOut=0,mIn=0,mOut=0,initial=0,steps=0;
   const native=rows[0].inKgS!=null;
   for(let i=1;i<rows.length;i++){
     const a=rows[i-1],b=rows[i];
     const dt=Math.min(b.timeS,end)-Math.max(a.timeS,start);
     if(dt<=0)continue;
     if(!steps)initial=a.waterM3+(b.waterM3-a.waterM3)*(Math.max(start,a.timeS)-a.timeS)/(b.timeS-a.timeS);
     steps++;qIn+=b.inM3s*dt;qOut+=b.outM3s*dt;
     if(native){mIn+=b.inKgS!*dt;mOut+=b.outKgS!*dt;}
   }
   const delta=rows[rows.length-1].waterM3-initial;
   const result={steps,volumeInM3:qIn,volumeOutM3:qOut,throughputs:qIn/scale.volumeM3,waterChangeM3:delta,
     inventoryPct:100*delta/scale.volumeM3};
   const gas=spec.stratifiedSlugControl?.gasDensityKgM3,rho=spec.fluidDensityKgM3;
   if(!native||gas===undefined)return {...result,transport:undefined};
   if(!(rho>gas&&gas>0&&mIn>0))throw Error("Check native transport, units and density contrast.");
   // For two constant densities and conserved phase volumes,
   // rhoPhi = rho_l * alphaPhi + rho_g * (phi - alphaPhi).
   const liquidIn=(mIn-gas*qIn)/(rho-gas),liquidOut=(mOut-gas*qOut)/(rho-gas);
   const gasIn=qIn-liquidIn,gasOut=qOut-liquidOut;
   const residual=mIn-mOut-(rho-gas)*delta;
   return {...result,transport:{mIn,mOut,massPct:100*residual/mIn,
     liquidIn,liquidOut,gasIn,gasOut,liquidResidualM3:liquidIn-liquidOut-delta,
     gasResidualM3:gasIn-gasOut+delta}};
 }
 const coarse=integrate(source),refined=integrate(fine);
 // Test persistence over the preceding disjoint interval. Avoid declaring a
 // short favourable interval representative of the entire transient.
 const priorStart=start-requested*scale.seconds;
 const available=Math.max(source.rows[0].timeS,fine.rows[0].timeS,spec.inletRampS??0);
 const prior=!clipped&&priorStart>=available?compareSteps(bound,source,fine,priorStart,relative,start):undefined;
 const shift=(a:number,b:number)=>b===0?a===0?0:null:100*(a-b)/Math.abs(b);
 const persistence=prior?.rows.map((last,i)=>{
   const row=pressure.rows[i];
   const coarseShiftPct=shift(row.firstPa,last.firstPa),fineShiftPct=shift(row.secondPa,last.secondPa);
   return {fromInletM:row.fromInletM,previous:last,coarseShiftPct,fineShiftPct,
     stable:!row.review&&!last.review&&[coarseShiftPct,fineShiftPct].every(x=>x!==null&&Math.abs(x)<=5)};
 });
 const review=clipped||pressure.review||[coarse,refined].some(x=>x.steps<2||!x.transport||Math.abs(x.transport.massPct)>1);
 return {persistence,priorStart:prior?.start,scale,requested,coverage,clipped,start,end,relative,coarse,refined,pressure,review,
   sources:[source.digest,fine.digest],basis:"Volume divided by design flow. Right-end flux integration, interpolated starting inventory. Phase split from native mass and total volume flux for constant densities only. No structural transfer."};
}
