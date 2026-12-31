import type {ReviewedBranchedAcousticInput,ReviewedBranchedAcousticResult,Vec3} from "@g3d/core-contracts";
import {solveBranchedAcousticNetworkTs} from "./acousticNetworkTs";
type C={re:number;im:number};
const add=(a:C,b:C):C=>({re:a.re+b.re,im:a.im+b.im});
const mul=(a:C,b:C):C=>({re:a.re*b.re-a.im*b.im,im:a.re*b.im+a.im*b.re});
const abs=(a:C)=>Math.hypot(a.re,a.im);
const scale=(x:C,a:number):C=>({re:x.re*a,im:x.im*a});
const div=(a:C,b:C):C=>{const d=b.re*b.re+b.im*b.im;if(!(d>1e-40)||!Number.isFinite(d))throw Error("Unresolved acoustic transfer coefficient");return {re:(a.re*b.re+a.im*b.im)/d,im:(a.im*b.re-a.re*b.im)/d};};
const zero=():C=>({re:0,im:0});
/** Explicit pipe-only network source phasor, independently reconstructed nodal flow
 * residual. No inferred caps, no force envelope transfer, no physical tee wall pressure. */
export function solveReviewedBranchedAcoustic(input:ReviewedBranchedAcousticInput):ReviewedBranchedAcousticResult{
 const s=input.network,f=input.frequencyHz,n=s.nodes.length,w=2*Math.PI*f,rho=s.fluidDensityKgM3,c=s.speedOfSoundMs,nu=s.kinematicViscosityM2s;
 if(!input.sourceId.trim()||!input.sourceReviewed||![f,rho,c,nu,s.linePressurePa,s.freqMinHz,s.freqMaxHz].every(v=>typeof v==="number"&&Number.isFinite(v))||
 f<.05||f<s.freqMinHz||f>s.freqMaxHz||rho<.1||c<20||nu!<0||s.linePressurePa<1e4||n<2||n>64||s.pipes.length<1||s.pipes.length>128||
 s.orifices?.length||s.nodes.some(v=>!v.id.trim()||v.positionM.length!==3||!v.positionM.every(Number.isFinite)||v.deadLeg||v.bottleVolumeM3||
 !["internal","open","closed","anechoic"].includes(v.bcKind)||v.bcKind==="anechoic"&&(!Number.isFinite(v.anechoicIdMm)||v.anechoicIdMm!<5||f*v.anechoicIdMm!/1000/c>.5))||
 new Set(s.nodes.map(v=>v.id)).size!==n||new Set(s.pipes.map(p=>p.id)).size!==s.pipes.length||!s.sources.length||
 s.sources.some(v=>!Number.isInteger(v.nodeIndex)||v.nodeIndex<0||v.nodeIndex>=n||s.nodes[v.nodeIndex].bcKind==="open"||![v.qReM3s,v.qImM3s].every(Number.isFinite)))throw Error("Explicit reviewed straight plane-wave pipe network and physical source properties required; implicit devices or boundaries held.");
 const neighbors=Array.from({length:n},()=>[] as number[]);
 const props=s.pipes.map(p=>{
  if(!p.id.trim()||![p.startNode,p.endNode].every(i=>Number.isInteger(i)&&i>=0&&i<n)||p.startNode===p.endNode||
   p.lengthOverrideM!==undefined||!Number.isFinite(p.innerDiameterMm)||p.innerDiameterMm<5||f*p.innerDiameterMm/1000/c>.5||
   !Number.isFinite(p.dampingFactor)||p.dampingFactor!<1e-4)throw Error("Each explicit straight pipe requires physical length, bore, attenuation and plane-wave domain.");
  const i=p.startNode,j=p.endNode,a=s.nodes[i].positionM,b=s.nodes[j].positionM,d=b.map((v,k)=>v-a[k]) as Vec3,L=Math.hypot(...d);
  if(L<.001||!Number.isFinite(L))throw Error("Invalid or coincident pipe endpoints");
  neighbors[i].push(j);neighbors[j].push(i);
  const D=p.innerDiameterMm/1000,A=Math.PI*D*D/4,Z=rho*c/A,ar=(p.dampingFactor!*w/c+Math.sqrt(nu!*w/(2*c*c))/D)*L,ai=w/c*L;
  if(ar>50)throw Error("Acoustic attenuation outside bounded transfer domain");
  const sh={re:Math.sinh(ar)*Math.cos(ai),im:Math.cosh(ar)*Math.sin(ai)},ch={re:Math.cosh(ar)*Math.cos(ai),im:Math.sinh(ar)*Math.sin(ai)};
  return {p,i,j,L,A,axis:d.map(x=>x/L) as Vec3,self:div(ch,scale(sh,Z)),mut:div({re:-1,im:0},scale(sh,Z))};
 });
 const visited=new Set<number>([0]),queue=[0];while(queue.length){for(const j of neighbors[queue.shift()!])if(!visited.has(j)){visited.add(j);queue.push(j);}}
 if(visited.size!==n||s.nodes.some((v,i)=>v.bcKind!=="internal"&&neighbors[i].length!==1))throw Error("Disconnected network or non-terminal acoustic boundary");
 const capIds=input.reviewedPhysicalCapNodeIds;
 if(new Set(capIds).size!==capIds.length||capIds.some(id=>!s.nodes.some((v,i)=>v.id===id&&v.bcKind==="closed"&&neighbors[i].length===1)))throw Error("Physical pressure caps must be explicitly reviewed closed terminals.");
 let P:readonly C[]|undefined;
 solveBranchedAcousticNetworkTs({...s,freqMinHz:f,freqMaxHz:f,numFreqSteps:20,discreteFreqsHz:[f]},(at,p)=>{if(at===f)P=p;});
 if(!P||P.length!==n||P.some(p=>![p.re,p.im].every(Number.isFinite)))throw Error("Unresolved coherent pressures");
 const pressure=P,net=Array.from({length:n},zero),norm=new Float64Array(n);
 for(const p of props){const qi=add(mul(p.self,pressure[p.i]),mul(p.mut,pressure[p.j])),qj=add(mul(p.self,pressure[p.j]),mul(p.mut,pressure[p.i]));
  net[p.i]=add(net[p.i],qi);net[p.j]=add(net[p.j],qj);norm[p.i]+=abs(qi);norm[p.j]+=abs(qj);}
 for(const q of s.sources){const v={re:q.qReM3s,im:q.qImM3s};net[q.nodeIndex]=add(net[q.nodeIndex],scale(v,-1));norm[q.nodeIndex]+=abs(v);}
 for(let i=0;i<n;i++)if(s.nodes[i].bcKind==="anechoic"){const A=Math.PI*(s.nodes[i].anechoicIdMm!/2000)**2,v=scale(pressure[i],A/(rho*c));net[i]=add(net[i],v);norm[i]+=abs(v);}
 const overall=Math.max(1e-25,...norm);let residual=0;for(let i=0;i<n;i++){if(s.nodes[i].bcKind==="open"){if(abs(pressure[i])>1e-8)throw Error("Open pressure condition failed");}
 else residual=Math.max(residual,abs(net[i])/Math.max(overall,norm[i]));}
 if(!Number.isFinite(residual)||residual>1e-8)throw Error("Independent nodal flow conservation failed.");
 const capSources=capIds.map(id=>{
  const i=s.nodes.findIndex(v=>v.id===id),p=props.find(v=>v.i===i||v.j===i)!,axis=scaleVec(p.axis,p.j===i?1:-1);
  return {nodeId:id,pipeId:p.p.id,positionM:s.nodes[i].positionM,forceRealN:scaleVec(axis,p.A*pressure[i].re),forceImagN:scaleVec(axis,p.A*pressure[i].im)};
 });
 return {method:"PIPE_ONLY_COHERENT_ACOUSTIC_ADMITTANCE",status:"HOLD_TOTAL_STRUCTURAL_TRANSFER",input:JSON.parse(JSON.stringify(input)),sourceKey:JSON.stringify(s),nodePressures:pressure.map((p,i)=>({nodeId:s.nodes[i].id,realPa:p.re,imagPa:p.im})),capSources,maxRelativeFlowResidual:residual};
}
function scaleVec(v:Vec3,s:number):Vec3{return v.map(x=>x*s) as Vec3;}
