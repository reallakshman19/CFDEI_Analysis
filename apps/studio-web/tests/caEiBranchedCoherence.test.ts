import {describe,it,expect} from "vitest";
import type {ReviewedBranchedAcousticInput} from "@g3d/core-contracts";
import {solveReviewedBranchedAcoustic} from "@g3d/solver-fea";
const base:ReviewedBranchedAcousticInput={sourceId:"synthetic orthogonal star",sourceReviewed:true,frequencyHz:17,
 reviewedPhysicalCapNodeIds:["X","Y","Z"],network:{fluidDensityKgM3:20,speedOfSoundMs:340,kinematicViscosityM2s:0,linePressurePa:4e6,
 nodes:[{id:"J",positionM:[0,0,0],bcKind:"internal"},{id:"X",positionM:[2,0,0],bcKind:"closed"},{id:"Y",positionM:[0,3,0],bcKind:"closed"},{id:"Z",positionM:[0,0,4],bcKind:"closed"}],
 pipes:[{id:"PX",startNode:0,endNode:1,innerDiameterMm:100,dampingFactor:.01},{id:"PY",startNode:0,endNode:2,innerDiameterMm:80,dampingFactor:.01},{id:"PZ",startNode:0,endNode:3,innerDiameterMm:60,dampingFactor:.01}],
 sources:[{nodeIndex:0,qReM3s:.001,qImM3s:.0003}],freqMinHz:1,freqMaxHz:90,numFreqSteps:20}};
type C=[number,number];const div=(a:C,b:C):C=>[(a[0]*b[0]+a[1]*b[1])/(b[0]**2+b[1]**2),(a[1]*b[0]-a[0]*b[1])/(b[0]**2+b[1]**2)];
describe("CA-EI03 coherent branched source and explicit cap loads",()=>{
 for(const f of [17,33,80])it("matches independent terminal impedance star "+f,()=>{
  const input={...base,frequencyHz:f},r=solveReviewedBranchedAcoustic(input),k=2*Math.PI*f/340;
  const branches=[2,3,4].map((L,i)=>{const a=.01*k*L,b=k*L,C:C=[Math.cosh(a)*Math.cos(b),Math.sinh(a)*Math.sin(b)],S:C=[Math.sinh(a)*Math.cos(b),Math.cosh(a)*Math.sin(b)],area=Math.PI*([.1,.08,.06][i]/2)**2,t=div(S,C);return {C,y:[t[0]*area/6800,t[1]*area/6800] as C,area};});
  const sum=branches.reduce((v,b)=>[v[0]+b.y[0],v[1]+b.y[1]] as C,[0,0] as C),p0=div([.001,.0003],sum);
  expect(Math.abs(r.nodePressures[0].realPa-p0[0])/Math.hypot(...p0)).toBeLessThan(1e-9);
  branches.forEach((b,i)=>{const p=div(p0,b.C);expect(Math.hypot(r.nodePressures[i+1].realPa-p[0],r.nodePressures[i+1].imagPa-p[1])/Math.hypot(...p)).toBeLessThan(1e-9);
   expect(r.capSources[i].forceRealN[i]).toBeCloseTo(p[0]*b.area,8);expect(r.capSources[i].forceImagN[i]).toBeCloseTo(p[1]*b.area,8);});
  expect(r.maxRelativeFlowResidual).toBeLessThan(1e-8);expect(r.status).toBe("HOLD_TOTAL_STRUCTURAL_TRANSFER");
 });
 it("rejects unreviewed caps and geometric overrides",()=>{
  expect(()=>solveReviewedBranchedAcoustic({...base,reviewedPhysicalCapNodeIds:["J"]})).toThrow();
  const network=structuredClone(base.network);network.pipes[0].lengthOverrideM=5;
  expect(()=>solveReviewedBranchedAcoustic({...base,network})).toThrow();
 });
});
