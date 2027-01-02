import type {CfdExporterPort,OpenFoamCaseSpec,FluidDynamicsPort,ElbowPlugMomentumSpec,ElbowPlugMomentumResult,Vec3} from "@g3d/core-contracts";
import type {ShellSubmodelRenderData} from "@g3d/viewport-gpu";
import {sha256} from "./caG05Benchmark";
import {tubeOverlay} from "./fitFipBenchmarks";
import {MOHMMED_SLUG_SETTINGS,WASP_SLUG_SETTINGS} from "../StratifiedSlugControlFields";

export const WASP_ID="CA-G04-WASP-SLUG-REPLAY",H02_ID="CA-H02-MOHMMED-SLUG-REPLAY",ELBOW_ID="CA-EI07-PRESCRIBED-ELBOW-MOMENTUM";
export const SLUG_IDS=[WASP_ID,H02_ID,ELBOW_ID] as const;
export const SLUG_PACKET_SHA="7c2f35f41b022e4261efa2c11adfe343acc4d2967a361786454708be8ebba075";
export const WASP_TAGS=["coarse","fine","fine_time","fine_seed"] as const,H02_TAGS=["h02_coarse","h02_fine"] as const;
export type SlugTag=typeof WASP_TAGS[number]|typeof H02_TAGS[number];
type Model=NonNullable<OpenFoamCaseSpec["stratifiedSlugControl"]>;
type SpeedEvents={events:unknown[];frequencyHz:number};
type WasStation={stationM:number;samples:number;weightedMeanHoldup:number;peakHoldup:number;thresholdCrossings:Record<string,number>;candidateFrequencyHz:number;qualifiedFastFrontEvents:number|null;fastFrontFrequencyHz:number|null;velocityDiscrimination?:Record<string,SpeedEvents>;publishedApproxHz?:number};
type H02Diag={rawCrossings:number;speedQualifiedEvents:number;frequencyHz:number;meanFrontSpeedMs:number|null;meanTransitLengthProxyOverD:number|null;matchedEvents:unknown[]};
type ResultBase={status:string;numericalCompletion:boolean;model:Model;source:{doi:string;lengthM:number;diameterM:number;observations:{stationM:number;approxFrequencyHz:number;meanSlugLengthOverD?:number}[]}};
type CaseBase={tag:SlugTag;artifact:number;archiveSha256:string;deckArtifact:number;deckArchiveSha256:string;caseName:string;deck:Record<string,string>};
export type SlugCase=(CaseBase&{family:"wasp";result:ResultBase&{observationStartS:number;observationEndS:number;stationResults:WasStation[];totalVolumetricFluxResidualPct:number}})|(CaseBase&{family:"h02";result:ResultBase&{observationSeconds:number;rawSamples:number;resampled500HzCount:number;thresholdSensitivity:Record<string,H02Diag>;flux:{volumeFluxResidualPct:number}}});
export type SlugPacket={solverVersion:string;waspHead:string;waspRun:number;h02Head:string;h02Run:number;matrixArtifact:number;matrixArchiveSha256:string;cases:SlugCase[]};
export function validateSlugPacket(p:SlugPacket){
 if(p.solverVersion!=="v2512"||p.waspHead!=="9bc003646eca621d368ce36979b8e37205402706"||p.h02Head!=="7186ef355a1a184c44065afe21927788f6eb3d61"||p.waspRun!==53276549978||p.h02Run!==52734936949||p.matrixArtifact!==18460852943||
 JSON.stringify(p.cases.map(c=>c.tag))!==JSON.stringify([...WASP_TAGS,...H02_TAGS]))throw Error("Unexpected archived source identity.");
 const artifacts=[18457334913,18460534275,18460775357,18459488496,18235296575,18236643351];
 p.cases.forEach((c,i)=>{
  const g=c.result.model,wasp=i<4;
  if(c.artifact!==artifacts[i]||c.family!==(wasp?"wasp":"h02")||c.deckArtifact!==(wasp?18457561044:18235235122)||!c.result.numericalCompletion||!c.result.status.includes("PHYSICAL_HOLD")||Object.keys(c.deck).length!==17||g.lengthM!==8||g.diameterM!==(wasp?.078:.074)||g.durationS!==(wasp?8:40.1)||c.result.source.doi!==(wasp?"10.25560/25748":"10.1016/j.dib.2017.11.026"))throw Error("Invalid archived source scope.");
 });
 return p;
}
export async function loadSlugPacket(){
 const r=await fetch(new URL("benchmarks/slug/slug-replay.json",document.baseURI));if(!r.ok)throw Error("Archived slug receipt unavailable.");
 const raw=new Uint8Array(await r.arrayBuffer());if(await sha256(raw)!==SLUG_PACKET_SHA)throw Error("Archived slug packet SHA-256 mismatch.");
 return validateSlugPacket(JSON.parse(new TextDecoder().decode(raw)));
}
export function slugSpec(c:SlugCase):OpenFoamCaseSpec{
 const base=c.family==="wasp"?WASP_SLUG_SETTINGS:MOHMMED_SLUG_SETTINGS;
 return {...base,caseName:c.caseName,domainMode:"stratified_slug_control",stratifiedSlugControl:c.result.model} as OpenFoamCaseSpec;
}
export async function slugDeck(port:CfdExporterPort,c:SlugCase){
 const b=port.generateOpenFoamCase(slugSpec(c)),hashes=await Promise.all(b.files.map(async f=>({path:f.path,hash:await sha256(new TextEncoder().encode(f.content))})));
 if(hashes.length!==Object.keys(c.deck).length||hashes.some(f=>c.deck[f.path]!==f.hash))throw Error("Generated CFD deck differs from archived input.");
 return port.packOpenFoamTar(b);
}
export function waspRows(c:Extract<SlugCase,{family:"wasp"}>,threshold:string){
 if(!["0.7","0.8","0.9"].includes(threshold))throw Error("Unknown frozen threshold.");
 const r=c.result,g=r.model,t0=r.observationStartS,T=r.observationEndS,duration=T-t0,um=g.superficialGasMs+g.superficialLiquidMs;
 if(duration!==6||r.stationResults.map(s=>s.stationM).join(",")!=="0.76,1.46,2.86,3.56,5.01,5.695,6.995")throw Error("Unexpected station scope.");
 return r.stationResults.map((s,i)=>{
  const raw=s.thresholdCrossings[threshold],next=r.stationResults[i+1],window=next?duration-(next.stationM-s.stationM)/um:null;
  const data=s.velocityDiscrimination?.[threshold],count=data?data.events.length:null,rate=data?.frequencyHz??null;
  if(!Number.isSafeInteger(raw)||raw<0||(window===null?(count!==null||rate!==null||s.qualifiedFastFrontEvents!==null||s.fastFrontFrequencyHz!==null):count===null||rate===null||!Number.isFinite(rate)||Math.abs(rate-count/window)>1e-12))throw Error("Archived qualified count/denominator mismatch.");
  if(threshold==="0.7"&&(count!==s.qualifiedFastFrontEvents||rate!==s.fastFrontFrequencyHz||Math.abs(s.candidateFrequencyHz-raw/duration)>1e-12))throw Error("Primary threshold summary mismatch.");
  return {stationM:s.stationM,meanHoldup:s.weightedMeanHoldup,peakHoldup:s.peakHoldup,samples:s.samples,rawCount:raw,rawWindowS:duration,rawHz:raw/duration,qualifiedCount:count,qualifiedWindowS:window,qualifiedHz:rate,qualifiedOneEventHz:window===null?null:1/window,publishedApproxHz:s.publishedApproxHz??null,qualifiedState:window===null?"NOT_PAIRABLE_NO_DOWNSTREAM_STATION":count===0?"OBSERVED_ZERO":"OBSERVED_QUALIFIED_FRONTS"};
 });
}
export function h02Row(c:Extract<SlugCase,{family:"h02"}>,threshold:string){
 if(!["0.8","0.85","0.9"].includes(threshold))throw Error("Unknown frozen threshold.");
 const r=c.result,v=r.thresholdSensitivity[threshold];if(!v||r.observationSeconds<30||v.speedQualifiedEvents!==v.matchedEvents.length||Math.abs(v.frequencyHz-v.speedQualifiedEvents/r.observationSeconds)>1e-12||v.speedQualifiedEvents===0&&(v.meanFrontSpeedMs!==null||v.meanTransitLengthProxyOverD!==null))throw Error("Archived H02 event scope mismatch.");
 return {...v,observationSeconds:r.observationSeconds,rawSamples:r.rawSamples,resampled500HzCount:r.resampled500HzCount,publishedApproxHz:r.source.observations[0].approxFrequencyHz,publishedMeanLengthOverD:r.source.observations[0].meanSlugLengthOverD??null};
}
export function slugBore(id:string,source=false){
 const d=id===WASP_ID?.078:.074,L=id===WASP_ID&&source?37:8;
 return tubeOverlay({kind:"BORE_ONLY",lengthM:L,outerDiameterM:d,innerDiameterM:d,description:"Known fluid bore only; no structural wall/restraints."});
}
export function elbowSpec(length:number,rotate:boolean):ElbowPlugMomentumSpec{
 if(length!==.1&&length!==.4)throw Error("Frozen plug length not recognized.");
 return {sourceId:"CA-EI07 synthetic prescribed slug",innerDiameterMm:100,centerlineRadiusM:.2,liquidDensityKgM3:1000,gasDensityKgM3:10,plugVelocityMs:2,plugLengthM:length,inletTangent:rotate?"+Z":"+X",outletTangent:rotate?"-X":"+Z",sampleCount:80};
}
const turn=(v:Vec3,rotate:boolean):Vec3=>rotate?[-v[2],v[1],v[0]]:v;
export function elbowBore(rotate:boolean):ShellSubmodelRenderData{
 const n=32,m=32,coords:number[]=[],quads:number[]=[];
 for(let j=0;j<=m;j++)for(let i=0;i<n;i++){const t=Math.PI*j/(2*m),a=2*Math.PI*i/n,x=.2*Math.sin(t)-.05*Math.sin(t)*Math.cos(a),y=.05*Math.sin(a),z=.2*(1-Math.cos(t))+.05*Math.cos(t)*Math.cos(a);coords.push(...turn([x,y,z],rotate));}
 for(let j=0;j<m;j++)for(let i=0;i<n;i++){const a=j*n+i,b=j*n+(i+1)%n;quads.push(a,b,b+n,a+n);}
 return {nodeCoordsF32:Float32Array.from(coords),quadConnU32:Uint32Array.from(quads),elemRegion:new Uint8Array(quads.length/4),weldToeRing:new Uint32Array()};
}
export function compareElbow(spec:ElbowPlugMomentumSpec,result:ElbowPlugMomentumResult){
 if(JSON.stringify(spec)!==JSON.stringify(result.source)||result.method!=="PRESCRIBED_NO_SLIP_PLUG_MOMENTUM"||result.status!=="HOLD_TOTAL_FORCE_AND_STRUCTURAL_TRANSFER")throw Error("Elbow source mismatch.");
 const r=.2,A=Math.PI*.05**2,L=Math.PI*r/2,u=2,scale=A*u*u*990,gas=A*u*u*10,rot=spec.inletTangent==="+Z";
 if(Math.abs(result.bendLengthM-L)>1e-12||result.samples.length<81)throw Error("Elbow duration/mesh mismatch.");
 let maxForceErrorN=0,maxExcess=0,maxWet=0;const impulse:Vec3=[0,0,0],end=(L+spec.plugLengthM)/u;
 result.samples.forEach((s,i)=>{
  if(!Number.isFinite(s.timeS)||i>0&&s.timeS<=result.samples[i-1].timeS)throw Error("Incomplete unordered momentum history.");
  const a=Math.max(0,Math.min(L,u*s.timeS-spec.plugLengthM)),b=Math.min(L,u*s.timeS),ds=(b-a)/400;
  let x=0,z=0;for(let k=0;k<400;k++){const theta=(a+(k+.5)*ds)/r;x+=Math.sin(theta)*ds/r;z-=Math.cos(theta)*ds/r;}
  const ex=turn([scale*x,0,scale*z],rot),expected=turn([gas+scale*x,0,-gas+scale*z],rot);
  if(![...s.excessOverGasN,...s.momentumForceN,s.liquidArcLengthM].every(Number.isFinite)||Math.abs(s.liquidArcLengthM-(b-a))>1e-12)throw Error("Elbow history mismatch.");
  maxForceErrorN=Math.max(maxForceErrorN,...expected.map((v,k)=>Math.abs(v-s.momentumForceN[k])),...ex.map((v,k)=>Math.abs(v-s.excessOverGasN[k])));maxExcess=Math.max(maxExcess,Math.hypot(...s.excessOverGasN));maxWet=Math.max(maxWet,s.liquidArcLengthM);
  if(i){const prev=result.samples[i-1];for(let k=0;k<3;k++)impulse[k]+=.5*(s.excessOverGasN[k]+prev.excessOverGasN[k])*(s.timeS-prev.timeS);}
 });
 const exactImpulse=turn([scale*spec.plugLengthM/u,0,-scale*spec.plugLengthM/u],rot),peak=2*scale*Math.sin(Math.min(L,spec.plugLengthM)/(2*r)),impulseErrorPct=100*Math.hypot(...impulse.map((v,i)=>v-exactImpulse[i]))/Math.hypot(...exactImpulse);
 return {spec,result,maxForceErrorN,maxExcess,referencePeakExcessN:peak,maxWet,referenceMaxWetM:Math.min(L,spec.plugLengthM),impulse,referenceImpulse:exactImpulse,impulseErrorPct,passed:Math.abs(result.samples[0].timeS)<1e-12&&Math.abs(result.samples.at(-1)!.timeS-end)<1e-12&&maxForceErrorN<.0001&&Math.abs(maxExcess-peak)<.001&&Math.abs(maxWet-Math.min(L,spec.plugLengthM))<1e-12&&impulseErrorPct<.2};
}
export function runElbow(engine:FluidDynamicsPort,length:number,rotate:boolean){
 if(!engine.solveElbowPlugMomentum)throw Error("Prescribed momentum engine unavailable.");
 const spec=elbowSpec(length,rotate);return compareElbow(spec,engine.solveElbowPlugMomentum(spec));
}
