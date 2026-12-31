import type {ElbowPlugMomentumSpec,ElbowPlugMomentumResult,HorizontalTangent} from "@g3d/core-contracts";
const tangents:Record<HorizontalTangent,[number,number,number]>={"+X":[1,0,0],"-X":[-1,0,0],"+Z":[0,0,1],"-Z":[0,0,-1]};
/** Momentum reaction only: integral of prescribed advected density times centripetal
 * acceleration around a horizontal 90-degree elbow. The unsteady inventory term is
 * included by the material derivative for the prescribed plug advection. No pressure,
 * friction, slip, compressibility, phase change, wall stress or structural transfer. */
export function solveElbowPlugMomentum(s:ElbowPlugMomentumSpec):ElbowPlugMomentumResult {
  const {innerDiameterMm:d,centerlineRadiusM:R,liquidDensityKgM3:rl,gasDensityKgM3:rg,plugVelocityMs:u,plugLengthM:p,sampleCount:n}=s;
  const a=tangents[s.inletTangent],b=tangents[s.outletTangent];
  if(!s.sourceId.trim()||![d,R,rl,rg,u,p,n].every(Number.isFinite)||d<=0||R<d/1000||rg<=0||rl<=rg||u<=0||p<=0||
    !a||!b||a.reduce((sum,x,i)=>sum+x*b[i],0)!==0||!Number.isInteger(n)||n<20||n>10000)throw Error("Reviewed horizontal 90° bend and explicit positive phase/plug inputs required.");
  const L=Math.PI*R/2,area=Math.PI*(d/2000)**2,scale=area*u*u,T=(L+p)/u;
  const e=(x:number)=>a.map((v,i)=>v*Math.cos(x/R)+b[i]*Math.sin(x/R));
  const times=[...Array.from({length:n+1},(_,i)=>i*T/n),L/u,p/u].sort((x,y)=>x-y).filter((x,i,v)=>i===0||x>v[i-1]);
  const samples=times.map(timeS=>{
    const front=Math.min(L,u*timeS),tail=Math.max(0,Math.min(L,u*timeS-p)),f0=e(tail),f1=e(front);
    const excessOverGasN=f0.map((x,i)=>scale*(rl-rg)*(x-f1[i])) as [number,number,number];
    const momentumForceN=excessOverGasN.map((x,i)=>x+scale*rg*(a[i]-b[i])) as [number,number,number];
    if(!momentumForceN.every(Number.isFinite))throw Error("Non-finite momentum source.");
    return {timeS,liquidArcLengthM:Math.max(0,front-tail),excessOverGasN,momentumForceN};
  });
  return {method:"PRESCRIBED_NO_SLIP_PLUG_MOMENTUM",source:{...s},status:"HOLD_TOTAL_FORCE_AND_STRUCTURAL_TRANSFER",bendLengthM:L,samples};
}
