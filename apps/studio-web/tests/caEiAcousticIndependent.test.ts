import { describe, expect, it } from "vitest";
import type { AcousticNetworkSpec, AcousticNetBcKind } from "@g3d/core-contracts";
import { solveBranchedAcousticNetworkTs } from "@g3d/solver-fea";

// Closed-form transmission line: prescribed inlet volume-flow phasor Q.
// Uniform tube, no lateral branch or mean flow, explicit attenuation per radian.
// Zc=rho*c/A; gamma=(damp+i)*omega/c; source P/Q is Zc*tanh(gamma L)
// for a pressure-release end, Zc*coth(gamma L) for rigid closure, Zc for matched Zc.
const rho=20, c=400, diameterM=.2, length=3.5, damp=.005, Q=.001;
const A=Math.PI*diameterM**2/4, Z=rho*c/A;
function spec(kind:AcousticNetBcKind,phase=0):AcousticNetworkSpec {
 return {fluidDensityKgM3:rho,speedOfSoundMs:c,kinematicViscosityM2s:0,linePressurePa:4e6,
  nodes:[{id:"src",positionM:[0,0,0],bcKind:"internal"},{id:"end",positionM:[length,0,0],bcKind:kind,anechoicIdMm:200}],
  pipes:[{id:"pipe",startNode:0,endNode:1,innerDiameterMm:200,dampingFactor:damp}],
  sources:[{nodeIndex:0,qReM3s:Q*Math.cos(phase),qImM3s:Q*Math.sin(phase)}],freqMinHz:7,freqMaxHz:97,numFreqSteps:90,discreteFreqsHz:[17,33,80]};
}
function independent(kind:AcousticNetBcKind,f:number){
 const b=2*Math.PI*f*length/c, a=damp*b;
 const sinh2=Math.sinh(a)**2+Math.sin(b)**2, cosh2=Math.sinh(a)**2+Math.cos(b)**2;
 const p0=Q*Z*(kind==="open"?Math.sqrt(sinh2/cosh2):kind==="closed"?Math.sqrt(cosh2/sinh2):1);
 const p1=kind==="open"?0:Q*Z*(kind==="closed"?1/Math.sqrt(sinh2):Math.exp(-a));
 // Pressure difference amplitude for the reduced-order reach model (not a physical elbow thrust).
 const diff=kind==="open"?p0:kind==="closed"?Q*Z*Math.sqrt(((Math.cosh(a)*Math.cos(b)-1)**2+(Math.sinh(a)*Math.sin(b))**2)/sinh2):Q*Z*Math.hypot(1-Math.exp(-a)*Math.cos(b),Math.exp(-a)*Math.sin(b));
 return {p0:2*p0,p1:2*p1,reach:A*diff};
}
function verify(actual:number,ref:number){expect(Math.abs(actual-ref)).toBeLessThan(Math.max(1e-8,Math.abs(ref)*1e-9));}

describe("CA-EI03 independent complex acoustic transmission-line witnesses",()=>{
 for(const kind of ["open","closed","anechoic"] as const){
  it(`${kind}: exact source/end peak-to-peak pressure and reach amplitude`,()=>{
   const actual=solveBranchedAcousticNetworkTs(spec(kind));
   const observations=[];
   for(const f of [17,33,80]){
    const s=actual.spectrum.find(x=>x.frequencyHz===f)!;
    const ref=independent(kind,f);
    verify(s.nodePpPa[0],ref.p0);verify(s.nodePpPa[1],ref.p1);verify(s.maxShakingForceN,ref.reach);
    observations.push({f,ref,actual:s.nodePpPa,reach:s.maxShakingForceN});
   }
   console.log("CA-EI03 exact wave",JSON.stringify({kind,observations}));
  });
 }
 it("global phase rotation is amplitude-invariant; opposed source phasors cancel",()=>{
  const a=solveBranchedAcousticNetworkTs(spec("anechoic")), b=solveBranchedAcousticNetworkTs(spec("anechoic",Math.PI/2));
  const opposite=spec("anechoic");opposite.sources.push({nodeIndex:0,qReM3s:-Q,qImM3s:0});
  const cancelled=solveBranchedAcousticNetworkTs(opposite);
  for(let i=0;i<a.spectrum.length;i++){
   verify(a.spectrum[i].maxPulsationPpPa,b.spectrum[i].maxPulsationPpPa);
   verify(cancelled.spectrum[i].maxPulsationPpPa,0);verify(cancelled.spectrum[i].maxShakingForceN,0);
  }
 });
});
