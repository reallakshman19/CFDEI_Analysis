import {describe,it,expect} from "vitest";
import {FluidDynamicsEngine} from "@g3d/solver-fea";
const engine=new FluidDynamicsEngine();
const spec={sourceId:"synthetic prescribed slug",innerDiameterMm:100,centerlineRadiusM:.2,liquidDensityKgM3:1000,
  gasDensityKgM3:10,plugVelocityMs:2,plugLengthM:.4,inletTangent:"+X" as const,outletTangent:"+Z" as const,sampleCount:80};
describe("CA-EI07 prescribed plug momentum source only",()=>{
 it("matches independent quadrature over each occupied bend arc and signed liquid/gas limits",()=>{
   const r=engine.solveElbowPlugMomentum(spec),A=Math.PI*.05**2,L=Math.PI*.2/2;
   const gas=10*A*4,water=1000*A*4;
   expect(r.samples[0].momentumForceN).toEqual([gas,0,-gas]);
   expect(r.samples.at(-1)!.momentumForceN[0]).toBeCloseTo(gas,9);
   for(const q of r.samples){
     const a=Math.max(0,Math.min(L,2*q.timeS-.4)),b=Math.min(L,2*q.timeS);
     let x=0,z=0;const ds=(b-a)/10000;
     for(let i=0;i<10000;i++){const t=(a+(i+.5)*ds)/.2;x+=Math.sin(t)*ds/.2;z-=Math.cos(t)*ds/.2;}
     expect(q.momentumForceN[0]).toBeCloseTo(gas+A*4*990*x,6);expect(q.momentumForceN[2]).toBeCloseTo(-gas+A*4*990*z,6);
     if(q.liquidArcLengthM>=L-1e-10){expect(q.momentumForceN[0]).toBeCloseTo(water,9);expect(q.momentumForceN[2]).toBeCloseTo(-water,9);}
   }
   expect(r.status).toBe("HOLD_TOTAL_FORCE_AND_STRUCTURAL_TRANSFER");
 });
 it("preserves 3D axis rotation and refuses unsupported geometry",()=>{
   const a=engine.solveElbowPlugMomentum(spec),b=engine.solveElbowPlugMomentum({...spec,inletTangent:"+Z",outletTangent:"-X"});
   a.samples.forEach((v,i)=>{expect(b.samples[i].momentumForceN[0]).toBeCloseTo(-v.momentumForceN[2],9);expect(b.samples[i].momentumForceN[2]).toBeCloseTo(v.momentumForceN[0],9);});
   expect(()=>engine.solveElbowPlugMomentum({...spec,outletTangent:"-X"})).toThrow();
 });
});
