import type {NonlinearPipeStressSpec,Vec3,StraightPipeHarmonicLoad,StraightPipeHarmonicSettings,StraightPipeHarmonicResult} from "@g3d/core-contracts";

type Complex={re:number;im:number};
export type {StraightPipeHarmonicLoad,StraightPipeHarmonicSettings} from "@g3d/core-contracts";
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=(a:Vec3):Vec3=>{const l=Math.hypot(...a);if(l<=1e-12||!Number.isFinite(l))throw Error("Invalid beam axis");return a.map(x=>x/l) as Vec3;};
const merge=(basis:Vec3[],v:number[]):Vec3=>[0,1,2].map(k=>basis.reduce((s,b,i)=>s+b[k]*v[i],0)) as Vec3;
/** Solve complex linear system with scaled partial pivoting; no SPD assumption at resonance. */
function solveComplex(k:Float64Array,m:Float64Array,n:number,omega:number,eta:number,force:Complex[]):Complex[]{
 const re=new Float64Array(n*n),im=new Float64Array(n*n),fr=Float64Array.from(force.map(x=>x.re)),fi=Float64Array.from(force.map(x=>x.im));
 const scale=new Float64Array(n);
 for(let i=0;i<n;i++)for(let j=0;j<n;j++){const q=i*n+j;re[q]=k[q]-omega**2*m[q];im[q]=eta*k[q];scale[i]=Math.max(scale[i],Math.hypot(re[q],im[q]));}
 for(let i=0;i<n;i++){
  let p=i,best=-1;for(let r=i;r<n;r++){const s=Math.hypot(re[r*n+i],im[r*n+i])/Math.max(scale[r],1e-300);if(s>best){best=s;p=r;}}
  if(!Number.isFinite(best)||best<1e-13)throw Error("Harmonic system singular or unresolved resonance");
  if(p!==i){for(let c=i;c<n;c++){const a=i*n+c,b=p*n+c;[re[a],re[b]]=[re[b],re[a]];[im[a],im[b]]=[im[b],im[a]];}[fr[i],fr[p]]=[fr[p],fr[i]];[fi[i],fi[p]]=[fi[p],fi[i]];[scale[i],scale[p]]=[scale[p],scale[i]];}
  const a=i*n+i,den=re[a]**2+im[a]**2;
  for(let r=i+1;r<n;r++){
   const q=r*n+i,ur=(re[q]*re[a]+im[q]*im[a])/den,ui=(im[q]*re[a]-re[q]*im[a])/den;
   for(let c=i+1;c<n;c++){const b=r*n+c,t=i*n+c;re[b]-=ur*re[t]-ui*im[t];im[b]-=ur*im[t]+ui*re[t];}
   fr[r]-=ur*fr[i]-ui*fi[i];fi[r]-=ur*fi[i]+ui*fr[i];re[q]=0;im[q]=0;
  }
 }
 const out:Complex[]=Array.from({length:n},()=>({re:0,im:0}));
 for(let i=n-1;i>=0;i--){let vr=fr[i],vi=fi[i];for(let j=i+1;j<n;j++){const q=i*n+j;vr-=re[q]*out[j].re-im[q]*out[j].im;vi-=re[q]*out[j].im+im[q]*out[j].re;}const q=i*n+i,den=re[q]**2+im[q]**2;out[i]={re:(vr*re[q]+vi*im[q])/den,im:(vi*re[q]-vr*im[q])/den};}
 if(out.some(x=>!Number.isFinite(x.re)||!Number.isFinite(x.im)))throw Error("Nonfinite harmonic displacement");
 return out;
}
function response(n:number,L:number,EA:number,EI:number,mass:number,omega:number,eta:number,force:Complex,axial:boolean){
 const stride=axial?1:2,free=n*stride,l=L/n,K=new Float64Array(free*free),M=new Float64Array(free*free);
 const k=axial?[[1,-1],[-1,1]].map(r=>r.map(x=>x*EA/l)):[[12,6*l,-12,6*l],[6*l,4*l*l,-6*l,2*l*l],[-12,-6*l,12,-6*l],[6*l,2*l*l,-6*l,4*l*l]].map(r=>r.map(x=>x*EI/l**3));
 const m=axial?[[2,1],[1,2]].map(r=>r.map(x=>x*mass*l/6)):[[156,22*l,54,-13*l],[22*l,4*l*l,13*l,-3*l*l],[54,13*l,156,-22*l],[-13*l,-3*l*l,-22*l,4*l*l]].map(r=>r.map(x=>x*mass*l/420));
 for(let e=0;e<n;e++)for(let i=0;i<stride*2;i++)for(let j=0;j<stride*2;j++){const r=e*stride+i-stride,c=e*stride+j-stride;if(r>=0&&c>=0){K[r*free+c]+=k[i][j];M[r*free+c]+=m[i][j];}}
 const F=Array.from({length:free},()=>({re:0,im:0}));F[(n-1)*stride]=force;
 const q=solveComplex(K,M,free,omega,eta,F);
 let residual=0,scale=0;for(let i=0;i<free;i++){let fr=-F[i].re,fi=-F[i].im;for(let j=0;j<free;j++){const s=i*free+j,re=K[s]-omega**2*M[s],im=eta*K[s];fr+=re*q[j].re-im*q[j].im;fi+=re*q[j].im+im*q[j].re;scale+=Math.hypot(re,im)*Math.hypot(q[j].re,q[j].im);}residual+=Math.hypot(fr,fi);}
 const relativeResidual=residual/Math.max(scale,Math.hypot(force.re,force.im),1e-300);
 if(relativeResidual>1e-9)throw Error("Harmonic equation residual exceeds candidate tolerance");
 const rootDerivative=axial?{re:q[0].re/l,im:q[0].im/l}:{re:6*q[0].re/l**2-2*q[1].re/l,im:6*q[0].im/l**2-2*q[1].im/l};
 return {rootDerivative,tip:q[(n-1)*stride],translations:[{re:0,im:0},...Array.from({length:n},(_,i)=>q[i*stride])],relativeResidual};
}
/** Linear, small-displacement Euler–Bernoulli beam FE, straight one-member fixed-free only.
 * Complex force is a specified coherent zero-to-peak phasor; no pressure prestress, FSI,
 * friction, or fatigue claim. Axial mass is metal only; transverse mass includes explicitly
 * co-moving contained fluid and insulation. Never applies or modifies static OCC loads. */
export function solveStraightPipeHarmonicCandidate(spec:NonlinearPipeStressSpec,load:StraightPipeHarmonicLoad,settings:StraightPipeHarmonicSettings):StraightPipeHarmonicResult{
 if(!spec.reviewedSource||spec.nodesM.length!==2||spec.elements.length!==1||spec.supports.length!==1||spec.supports[0].kind!=="anchor"||spec.reviewedSource.nodeIds.length!==2||new Set(spec.reviewedSource.nodeIds).size!==2||spec.referenceCase||spec.rigidBodies?.length||spec.junctions?.length||spec.kinematicLinks?.length)throw Error("Reviewed straight two-node cantilever with one anchor required");
 const e=spec.elements[0],anchor=spec.supports[0].nodeIndex,tip=1-anchor;
 if(![0,1].includes(anchor)||e.startNode===e.endNode||![e.startNode,e.endNode].includes(anchor)||![e.startNode,e.endNode].includes(tip)||e.fittingKind!=="straight"||e.physicalArc||e.physicalTaper||e.sourceChord||e.pressurePa!==0||e.deltaTempC!==0||e.corrosionAllowanceMm&&e.corrosionAllowanceMm!==0||spec.reviewedSource.nodeIds[tip]!==load.nodeId||!load.evidenceRef.trim())throw Error("Exact free-end identity and explicitly unprestressed straight section required");
 if(!Number.isFinite(load.frequencyHz)||load.frequencyHz<0||![...load.peakForceRealN,...load.peakForceImagN].every(Number.isFinite)||!Number.isInteger(settings.meshElements)||settings.meshElements<1||settings.meshElements>32||!Number.isFinite(settings.lossFactor)||settings.lossFactor<0||settings.lossFactor>.5||settings.massModel!=="AXIAL_METAL_ONLY_TRANSVERSE_ENTRAINED_CONTENTS")throw Error("Explicit bounded harmonic settings required");
 const mat=spec.materialByElement?.[e.id]??spec;
 const E=mat.youngsModulusPa,rho=mat.metalDensityKgM3,fluid=e.fluidDensityKgM3,insulation=e.insulationMassKgM;
 const r=e.outerDiameterMm*.0005,ri=r-e.wallThicknessMm*.001;
 if(![E,rho,r,ri,fluid,insulation].every(x=>typeof x==="number"&&Number.isFinite(x))||E<=0||rho<=0||ri<=0||ri>=r||fluid<0||insulation!<0)throw Error("Explicit material, bore, fluid and insulation required");
 const delta=spec.nodesM[tip].map((x,k)=>x-spec.nodesM[anchor][k]) as Vec3,L=Math.hypot(...delta),x=unit(delta),y=unit(cross(Math.abs(x[2])<.9?[0,0,1]:[0,1,0],x)),z=cross(x,y),basis=[x,y,z];
 if(L/(2*r)<20)throw Error("Slender Euler–Bernoulli domain requires length/OD >= 20");
 const A=Math.PI*(r*r-ri*ri),I=Math.PI*(r**4-ri**4)/4,metalMass=rho*A,transverseMass=metalMass+fluid*Math.PI*ri*ri+insulation!;
 const freq=load.frequencyHz,omega=2*Math.PI*freq;
 const results=basis.map((b,i)=>response(settings.meshElements,L,E*A,E*I,i===0?metalMass:transverseMass,omega,settings.lossFactor,{re:dot(load.peakForceRealN,b),im:dot(load.peakForceImagN,b)},i===0));
 const tipRealM=merge(basis,results.map(q=>q.tip.re)),tipImagM=merge(basis,results.map(q=>q.tip.im));
 const rr=dot(tipRealM,tipRealM),ii=dot(tipImagM,tipImagM),riPhase=dot(tipRealM,tipImagM);
 return {method:"LINEAR_EULER_BERNOULLI_3D_STRAIGHT_PIPE_HARMONIC_CANDIDATE" as const,disposition:"BOUNDED_STRUCTURAL_RESPONSE_ONLY" as const,frequencyHz:freq,loadNodeId:load.nodeId,sourceNetworkId:spec.reviewedSource.networkId,sourceMemberId:e.id,tipRealM,tipImagM,tipPeakMagnitudeM:Math.sqrt((rr+ii+Math.hypot(rr-ii,2*riPhase))/2),tipComplexRssM:Math.sqrt(rr+ii),axialMassKgM:metalMass,transverseMassKgM:transverseMass,equationResidual:Math.max(...results.map(q=>q.relativeResidual)),meshElements:settings.meshElements,axis:x,
 rootAxialStressPa:{re:E*results[0].rootDerivative.re,im:E*results[0].rootDerivative.im},
 rootBendingSurfaceStressRealPa:merge(basis,[0,-E*r*results[1].rootDerivative.re,-E*r*results[2].rootDerivative.re]),
 rootBendingSurfaceStressImagPa:merge(basis,[0,-E*r*results[1].rootDerivative.im,-E*r*results[2].rootDerivative.im]),
 translations:results[0].translations.map((_,i)=>({stationM:L*i/settings.meshElements,peakRealM:merge(basis,results.map(q=>q.translations[i].re)),peakImagM:merge(basis,results.map(q=>q.translations[i].im))})),limitations:["one slender unprestressed fixed-free straight pipe","no torsional moment, pressure prestress, or friction","no FSI; axial metal-only and transverse full entrainment","nominal linear root section stress only; no weld hot-spot, stress concentration, or fatigue qualification"]};
}
