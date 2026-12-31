import type {EquilibriumFlashSource,EquilibriumFlashSettings,EquilibriumFlashResult} from "@g3d/core-contracts";

/** Adiabatic pressure-controlled cell inventory solve. Isenthalpic throttle into a
 * fixed downstream absolute pressure; m dot given. No momentum or valve pressure
 * prediction. First-order conservative implicit upwind mass/enthalpy update.
 * For each cell: m'−m = dt(Fin−Fout),
 * m'h'−mh = dt(Fin hin−Fout h'). Eliminating Fout gives
 * h'=(m h+dt Fin hin)/(m+dt Fin). m'=V*rho(p,h').
 * The EOS is exact linear saturated specific-volume mixing at the fixed p.
 */
export function solvePressureControlledFlash(s:EquilibriumFlashSource,k:EquilibriumFlashSettings):EquilibriumFlashResult {
 const nums=[s.upstreamPressureAbsPa,s.upstreamTemperatureK,s.upstreamSaturationTemperatureK,
  s.feedPressureAbsPa,s.feedMeasuredTemperatureK,s.feedSaturationTemperatureK,s.upstreamEnthalpyJkg,
  s.satLiquidH_Jkg,s.satVapourH_Jkg,s.satLiquidDensityKgM3,s.satVapourDensityKgM3,
  s.massFlowKgS,s.lengthM,s.diameterM,s.sourceEstimatedQuality,k.cells,k.dtS,k.durationS];
 const steps=Math.round(k.durationS/k.dtS),dx=s.lengthM/k.cells;
 const textOk=(x:unknown)=>typeof x==="string"&&x.trim().length>0&&x.length<=1024;
 if(!nums.every(Number.isFinite)||!k.propertiesReviewed||![s.caseId,s.runId,s.sourceRef,s.paperRef,s.attribution,s.eos,s.eosRef,s.fluid].every(textOk)||
    s.upstreamPhase!=="LIQUID"||s.sourceEstimatedQualityBasis!=="ISENTHALPIC_ESTIMATE_NOT_MEASURED"||
    s.sourceEstimatedQuality<0||s.sourceEstimatedQuality>1||s.upstreamPressureAbsPa<=s.feedPressureAbsPa||s.feedPressureAbsPa<=0||
    s.upstreamTemperatureK<=0||s.upstreamTemperatureK>=s.upstreamSaturationTemperatureK||s.feedSaturationTemperatureK<=0||
    s.feedMeasuredTemperatureK<=0||Math.abs(s.feedMeasuredTemperatureK-s.feedSaturationTemperatureK)>1||
    s.satLiquidDensityKgM3<=s.satVapourDensityKgM3||s.satVapourDensityKgM3<=0||
    s.satVapourH_Jkg<=s.satLiquidH_Jkg||s.upstreamEnthalpyJkg<s.satLiquidH_Jkg||s.upstreamEnthalpyJkg>s.satVapourH_Jkg||
    s.massFlowKgS<=0||s.lengthM<=0||s.diameterM<=0||
    !Number.isInteger(k.cells)||k.cells<8||k.cells>128||k.dtS<=0||k.durationS<=0||
    steps<10||steps>120000||steps*k.cells>10000000||Math.abs(steps*k.dtS-k.durationS)>1e-9*Math.max(1,k.durationS)||
    !Array.isArray(s.measured)||s.measured.length<1||s.measured.length>16||
    s.measured.some(v=>![v.stationM,v.meanVoid,v.sampleCount,v.sampleRateHz].every(Number.isFinite)||v.stationM<=0||v.stationM>s.lengthM||
      v.meanVoid<0||v.meanVoid>1||!Number.isInteger(v.sampleCount)||v.sampleCount<1||v.sampleRateHz<=0||!/^[a-f0-9]{64}$/.test(v.rawSha256)||
      Math.abs(v.stationM/dx-Math.round(v.stationM/dx))>1e-9)||new Set(s.measured.map(v=>v.stationM)).size!==s.measured.length)
   throw Error("Require a reviewed complete subcooled-to-saturated flash receipt, absolute P,T, bounded fixed-pressure mesh/time, and source-aligned measured stations; arbitrary thermodynamic edits need a new EOS receipt.");
 // Use a local enthalpy datum at saturated liquid to avoid cancellation from
 // arbitrary reference enthalpy. Full physical enthalpy receipt remains preserved.
 const latent=s.satVapourH_Jkg-s.satLiquidH_Jkg,energyIn=s.upstreamEnthalpyJkg-s.satLiquidH_Jkg;
 const rl=s.satLiquidDensityKgM3,rg=s.satVapourDensityKgM3,vol=Math.PI*s.diameterM**2/4*dx;
 const massQuality=(e:number)=>e/latent;
 const rho=(e:number)=>1/((1-massQuality(e))/rl+massQuality(e)/rg);
 const alpha=(e:number)=>massQuality(e)*rho(e)/rg;
 const n=k.cells,dt=k.dtS,initial=vol*rl*n;
 const ms=Array<number>(n).fill(vol*rl),es=Array<number>(n).fill(0);
 const sensorIds=s.measured.map(v=>Math.round(v.stationM/dx)-1);
 let inputMass=0,outputMass=0,inputEnergy=0,outputEnergy=0,maxMassErr=0,maxEnergyErr=0;
 const hist=[{timeS:0,stationVoid:sensorIds.map(()=>0)}];
 const stride=Math.max(1,Math.ceil(steps/6000));
 for(let t=1;t<=steps;t++){
  let flow=s.massFlowKgS,ein=energyIn;
  inputMass+=dt*flow;inputEnergy+=dt*flow*ein;
  for(let i=0;i<n;i++){
   const m=ms[i],e=es[i],ep=(m*e+dt*flow*ein)/(m+dt*flow),mp=vol*rho(ep),fout=flow-(mp-m)/dt;
   if(![ep,mp,fout].every(Number.isFinite)||ep<0||ep>latent*(1+1e-12)||mp<=0||fout<0)
    throw Error("Invalid equilibrium FV state; no implicit clamping or reversed flow.");
   const dm=mp-m,dh=mp*ep-m*e,du=dt*(flow-fout),de=dt*(flow*ein-fout*ep);
   maxMassErr=Math.max(maxMassErr,Math.abs(dm-du)/Math.max(mp,m,dt*(flow+fout),1e-30));
   maxEnergyErr=Math.max(maxEnergyErr,Math.abs(dh-de)/Math.max(Math.abs(mp*ep)+Math.abs(m*e),dt*(Math.abs(flow*ein)+Math.abs(fout*ep)),1e-20));
   ms[i]=mp;es[i]=ep;flow=fout;ein=ep;
  }
  outputMass+=dt*flow;outputEnergy+=dt*flow*ein;
  if(t===steps||t%stride===0)hist.push({timeS:t*dt,stationVoid:sensorIds.map(i=>alpha(es[i]))});
 }
 const finalMass=ms.reduce((a,b)=>a+b,0),finalEnergy=ms.reduce((a,m,i)=>a+m*es[i],0);
 const massResidual=finalMass-initial-inputMass+outputMass;
 const enthalpyResidual=finalEnergy-inputEnergy+outputEnergy;
 const relM=Math.abs(massResidual)/Math.max(initial+inputMass,1e-30),relH=Math.abs(enthalpyResidual)/Math.max(inputEnergy,1e-30);
 if(relM>1e-9||relH>1e-9||maxMassErr>1e-9||maxEnergyErr>1e-9)throw Error("Conservative FV mass/enthalpy audit failed.");
 const eq=alpha(energyIn),deviation=Math.max(...es.map(e=>100*Math.abs(alpha(e)-eq)));
 return {method:"PRESSURE_CONTROLLED_1D_FV_EQUILIBRIUM_ENTHALPY",status:"HOLD_3D_VALVE_FLASHING_AND_LOADS",
   source:structuredClone(s),settings:structuredClone(k),maxRelativeCellMassResidual:maxMassErr,maxRelativeCellEnthalpyResidual:maxEnergyErr,
   globalMassResidualKg:massResidual,globalEnthalpyResidualJ:enthalpyResidual,relativeGlobalMassResidual:relM,relativeGlobalEnthalpyResidual:relH,
   inputEnergyJ:inputEnergy,outputEnergyJ:outputEnergy,inputMassKg:inputMass,outputMassKg:outputMass,finalInventoryKg:finalMass,initialInventoryKg:initial,
   finalInventoryJ:finalEnergy,initialInventoryJ:0,equilibriumMassQuality:massQuality(energyIn),equilibriumVoid:eq,
   finalMassQualityMin:Math.min(...es.map(massQuality)),finalMassQualityMax:Math.max(...es.map(massQuality)),
   syntheticStartupHistory:hist,stations:s.measured.map((v,i)=>{const a=alpha(es[sensorIds[i]]),delta=Math.abs(a-v.meanVoid);
    return {stationM:v.stationM,measuredMeanVoid:v.meanVoid,calculatedVoid:a,absoluteErrorPctPoints:100*delta,relativeErrorPct:100*delta/Math.max(v.meanVoid,1e-12)};}),
   steadyDeviationPctPoints:deviation,steadyReached:deviation<.01,
   limitations:["Mass and sensible/latent enthalpy control under imposed downstream absolute pressure and supplied mass flow, not a coupled 3D momentum solver.",
    "Isenthalpic throttle; upstream liquid P,T EOS receipt determines entering enthalpy. No prescribed vapour quality or measured void feeds solver state.",
    "Fixed pressure mixture in local equilibrium, no slip, heat exchange, wall friction, momentum or finite-rate evaporation. No nozzle geometry or pressure loss prediction.",
    "Synthetic initial saturated-liquid inventory; startup history is a numerical control, not the measured steady WMS signal.",
    "Independent WMS cross-section means test homogeneous model applicability; published mass quality is an isenthalpic estimate, not a measured reference.",
    "No collapse shock, flashing load, erosion, fatigue, or industrial qualification. Energy reported relative to saturated liquid enthalpy datum."]};
}
