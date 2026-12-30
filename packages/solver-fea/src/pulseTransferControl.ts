import type {SurfaceTractionSource,SurfaceTractionHistory,SurfaceTractionDynamicSettings,PulseTransferControl,Vec3} from "@g3d/core-contracts";
import {auditTractionImpulse} from "./tractionImpulse";
import {pulseSolidMesh} from "./pulseSolidMesh";
/** Explicit synthetic control, not a CFD solution, measured pulse or qualified fatigue load.
 * Full coupon includes zero-loaded faces; pressure acts only on x=.2–.3, z=±.05. */
export function createPulseTransferControl(orientation:1|-1=1,originX=0,steps=32):PulseTransferControl{
 if(![1,-1].includes(orientation)||![0,.1].includes(originX)||![16,32,64,128].includes(steps))throw Error("Explicit bounded pulse control choices required.");
 const nx=6,nz=2,vertices=Array.from({length:(nx+1)*(nz+1)},(_,i)=>({id:"p"+i,positionM:[Math.floor(i/(nz+1))*.05,0,.05-(i%(nz+1))*.05] as Vec3}));
 const faces=Array.from({length:nx*nz},(_,i)=>{
  const n=Math.floor(i/nz)*(nz+1)+i%nz,ids=[n,n+nz+1,n+nz+2,n+1];
  if(orientation<0)ids.reverse();
  return {id:"f"+i,vertices:ids.map(j=>"p"+j) as [string,string,string,string],centroidM:[(Math.floor(i/nz)+.5)*.05,0,.05-(i%nz+.5)*.05] as Vec3,forceN:[0,0,0] as Vec3};
 });
 const base:SurfaceTractionSource={sourceId:"synthetic-pulse-zero",sourceMeshId:"coupon-pressure-6x2",targetMeshId:"coupon-shell-6x2",frameId:"global-SI",patchId:"complete coupon top",evidenceRef:"Analytic 1000 Pa triangular pulse, 4 ms, .01 m², origin x=.00/.10 m, face orientation sign",timeS:0,loadBasis:"PRESSURE_ONLY",pressureBasis:"Synthetic signed incremental pressure, uniform normal traction on marked patch",fullPatchReviewed:true,expectedFaceCount:faces.length,maxOffsetM:.005,momentOriginM:[originX,0,0],sourceVertices:vertices,sourceFaces:faces,targetNodes:vertices.map(p=>({...p,sourceVertexId:p.id,positionM:[p.positionM[0],-.005,p.positionM[2]]})),targetFaces:faces.map(f=>({sourceFaceId:f.id,nodes:f.vertices})),referenceForceN:[0,0,0],referenceMomentNm:[0,0,0]};
 const dtS=.004/steps;
 const areaVectors=faces.map(f=>{
  const p=f.vertices.map(id=>vertices.find(v=>v.id===id)!.positionM);
  const a=p[1].map((x,j)=>x-p[0][j]),b=p[3].map((x,j)=>x-p[0][j]);
  return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]] as Vec3;
 });
 const frames=Array.from({length:steps+1},(_,i)=>{
  const pressure=1000*(1-Math.abs(2*i/steps-1)),F=orientation*pressure*.01;
  // Each loaded face has .0025 m² and oriented normal +/-Y; independent closed form F=pA and M=r×F.
  return {sourceId:"pulse-"+i,timeS:i*dtS,faceForcesN:faces.map((_,j)=>areaVectors[j].map(v=>j>=8?pressure*v:0) as Vec3),referenceForceN:[0,F,0] as Vec3,referenceMomentNm:[0,0,(.25-originX)*F] as Vec3};
 });
 const history:SurfaceTractionHistory={base,historyEvidenceRef:"Synthetic independent triangular pulse, no measured multiphase source",frames};
 const shellSettings:SurfaceTractionDynamicSettings={shell:{reviewConfirmed:true,modelEvidenceRef:"Synthetic 0.3 x 0.1 m coupon, wall 10 mm clamp x≤.05 m",thicknessM:.01,youngsModulusPa:200e9,poissonsRatio:.3,densityKgM3:7850,fixedNodeIds:vertices.filter(p=>p.positionM[0]<=.05+1e-12).map(p=>p.id)},reviewConfirmed:true,rayleighAlphaPerS:0,rayleighBetaS:0,dampingEvidenceRef:"Undamped synthetic control; no measured damping",substeps:2,gaugeNodeIds:["p16"],initialState:"STATIC_EQUILIBRIUM_FIRST_SAMPLE"};
 return {method:"SYNTHETIC_TRIANGULAR_PRESSURE_PULSE",history,shellSettings,solidInput:pulseSolidMesh(auditTractionImpulse(history).samples.map(f=>f.targetForceN),dtS),orientation,originX,dtS};
}
