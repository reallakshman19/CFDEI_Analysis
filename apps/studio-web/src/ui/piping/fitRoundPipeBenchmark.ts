import type {CfdExporterPort,OpenFoamCaseSpec} from "@g3d/core-contracts";
import {decodeFrozen,sha256} from "./caG05Benchmark";
export const FIT_ROUND_SOURCE={head:"16539f5af8fe4d749061385d06599ce38a9f38c3",artifact:18438740992,archiveSha256:"8fdcabed7105c7c3d55e5c1fe2e67056c4c4f45b4fe43ba158536f8c8e651373",packetSha256:"b35d9020746db69a5dd4e483157b79a5909e44e9b471ea5e2bab3922bd9de51a"};
type Cell=[number,number,number,number,number,number,number];
type Case={nr:number;cells:Cell[];inlet:number[];outlet:number[];deck:Record<string,string>;sourceFields:Record<string,string>};
export type RoundPacket={head:string;artifact:number;archiveSha256:string;solverVersion:string;cases:Case[]};
export async function loadRoundPipe():Promise<RoundPacket>{
 const r=await fetch(new URL("benchmarks/fit-fip/round-pipe.bin",document.baseURI));if(!r.ok)throw Error("Archived CFD packet unavailable.");
 const p=await decodeFrozen<RoundPacket>(new Uint8Array(await r.arrayBuffer()),FIT_ROUND_SOURCE.packetSha256);
 if(p.head!==FIT_ROUND_SOURCE.head||p.artifact!==FIT_ROUND_SOURCE.artifact||p.archiveSha256!==FIT_ROUND_SOURCE.archiveSha256||p.solverVersion!=="v2512"||p.cases.map(c=>c.nr).join(",")!=="16,32,48")throw Error("Unexpected CFD source scope.");
 return p;
}
const D=.04,R=D/2,L=2,U=.05,nu=1e-5,rho=1000;
const sum=(a:number[])=>a.reduce((s,v)=>s+v,0);
export function roundPipeReplay(p:RoundPacket){
 const rows=p.cases.map(c=>{
  if(c.cells.length!==40*c.nr||c.inlet.length!==c.nr||c.outlet.length!==c.nr||c.cells.some(v=>v.length!==7||!v.every(Number.isFinite))||![...c.inlet,...c.outlet].every(Number.isFinite))throw Error("Invalid archived CFD cells or signed flux.");
  const s=c.cells.filter(v=>v[0]>L/4&&v[0]<3*L/4);if(!s.length)throw Error("No developed-region cell data");
  const x=s.map(v=>1-(Math.hypot(v[1],v[2])/R)**2),profileRmsPct=100*Math.sqrt(sum(s.map((v,i)=>(v[3]-2*U*x[i])**2+v[4]**2+v[5]**2))/s.length)/U;
  const mx=sum(s.map(v=>v[0]))/s.length,mp=sum(s.map(v=>v[6]))/s.length;
  const gradient=-rho*sum(s.map(v=>(v[0]-mx)*(v[6]-mp)))/sum(s.map(v=>(v[0]-mx)**2)),amp=sum(s.map((v,i)=>x[i]*v[3]))/sum(x.map(v=>v*v));
  const shear=2*rho*nu*amp/R,inlet=sum(c.inlet)*72,outlet=sum(c.outlet)*72,flow=(outlet-inlet)/2;
  const refs={gradient:32*rho*nu*U/D**2,shear:8*rho*nu*U/D,centerline:2*U,flow:Math.PI*R*R*U};
  const err=(v:number,t:number)=>100*Math.abs(v-t)/t;
  const errors=[profileRmsPct,err(gradient,refs.gradient),err(shear,refs.shear),err(amp,refs.centerline),err(flow,refs.flow)],fluxImbalancePct=100*Math.abs(inlet+outlet)/refs.flow;
  return {nr:c.nr,cells:c.cells.length,profileRmsPct,gradientPaM:gradient,wallShearPa:shear,centerlineMs:amp,signedInletM3s:inlet,signedOutletM3s:outlet,flow,refs,errors,fluxImbalancePct,passed:errors.every(v=>Number.isFinite(v)&&v<=5)&&fluxImbalancePct<=1&&inlet<0&&outlet>0};
 });
 return {source:FIT_ROUND_SOURCE,status:rows.every(r=>r.passed)?"PASS":"FAIL",execution:"REPLAYED_ACTUAL_CFD_FIELDS",rows,engineeringStatus:"LAMINAR_CONTROL_ONLY_TURBULENT_FORCE_NOT_QUALIFIED"};
}
export function roundPipeSpec(nr:number):OpenFoamCaseSpec{
 if(![16,32,48].includes(nr))throw Error("Unknown mesh level");
 return {caseName:"round_pipe_"+nr,domainMode:"laminar_round_pipe",pipeIdMm:40,channelLengthM:2,channelNx:40,channelNy:nr,solver:"simpleFoam",turbulence:"laminar",inletVelocityMs:[.05,0,0],kinematicViscosityM2s:1e-5,fluidDensityKgM3:1000,maxIterations:2000};
}
export async function roundPipeDeck(port:CfdExporterPort,p:RoundPacket,nr:number){
 const source=p.cases.find(c=>c.nr===nr);if(!source)throw Error("Missing exact deck manifest");
 const b=port.generateOpenFoamCase(roundPipeSpec(nr)),hashes=await Promise.all(b.files.map(async f=>({path:f.path,hash:await sha256(new TextEncoder().encode(f.content))})));
 if(hashes.length!==Object.keys(source.deck).length||hashes.some(f=>source.deck[f.path]!==f.hash))throw Error("Generated deck differs from original.");
 return port.packOpenFoamTar(b);
}
