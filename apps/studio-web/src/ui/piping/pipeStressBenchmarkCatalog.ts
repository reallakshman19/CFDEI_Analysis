import type {PipingNetworkSpec,PipeStressReviewInput} from "@g3d/core-contracts";
export type BeamBenchmarkId="CA-B03"|"CA-B04"|"CA-EI01-WET";
const L=8,od=219.1,wall=8.18,r=od/2000,ri=r-wall/1000,rho=7850,g=9.80665;
const weight=rho*Math.PI*(r*r-ri*ri)*g,sectionModulus=Math.PI/4*(r**4-ri**4)/r;
const wetWeight=weight+1000*Math.PI*ri**2*g,modalRef=(w:number)=>1.875104068711961**2/(2*Math.PI*L**2)*Math.sqrt(200e9*(sectionModulus*r)/(w/g));
const sharedMaterial={youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:rho,thermalAlphaPerK:12e-6,cyclicFactorF:1,useLiberalAllowable:false};
const zeroOperating={pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0,corrosionAllowanceMm:0};
export const BEAM_BENCHMARKS=[
 {id:"CA-B03" as const,title:"8 m cantilever · gravity",referenceMpa:weight*L**2/(2*sectionModulus)/1e6,allowablePa:138e6,formula:"w L² / (2 Z)",anchors:1,fluidDensity:0,referenceHz:modalRef(weight)},
 {id:"CA-B04" as const,title:"8 m fixed-fixed · gravity",referenceMpa:weight*L**2/(12*sectionModulus)/1e6,allowablePa:1e6,formula:"w L² / (12 Z)",anchors:2,fluidDensity:0,referenceHz:null},
 {id:"CA-EI01-WET" as const,title:"8 m water-filled cantilever · wet modes",referenceMpa:wetWeight*L**2/(2*sectionModulus)/1e6,allowablePa:138e6,formula:"w L² / (2 Z)",anchors:1,fluidDensity:1000,referenceHz:modalRef(wetWeight)}
] as const;
export function buildBeamBenchmarkNetwork(id:BeamBenchmarkId):PipingNetworkSpec{
 const b=BEAM_BENCHMARKS.find(x=>x.id===id)!;
 const anchor=(id:string)=>[{id:id+":anchor",family:"ANCHOR"}];
 return {id:"benchmark:"+id,name:b.title,description:`${id} · hand-calculation witness, explicit geometry and review inputs; not a general code verification.`,
 nodes:[{id:"A",label:"A · fixed",positionM:[0,0,0],kind:"anchor",supports:anchor("A")},
 {id:"B",label:b.anchors===2?"B · fixed":"B · free",positionM:[L,0,0],kind:b.anchors===2?"anchor":"free",...(b.anchors===2?{supports:anchor("B")}:{})}],
 segments:[{id:"beam-control",label:"8 m pipe",startNodeId:"A",endNodeId:"B",npsLabel:'8"',schedule:"40",outerDiameterMm:od,wallThicknessMm:wall,fluidPhase:b.fluidDensity?"liquid":"gas",fluidDensityKgM3:b.fluidDensity,fluidVelocityMs:0,speedOfSoundMs:b.fluidDensity?1400:420,operatingPressurePa:0,supportClass:"medium"}]};
}
/** Match only the exact synthetic model. Any physical edit invalidates the staged reference. */
export function matchBeamBenchmark(n:PipingNetworkSpec){
 const b=BEAM_BENCHMARKS.find(x=>n.id==="benchmark:"+x.id);if(!b||n.structuralSource||n.nodes.length!==2||n.segments.length!==1)return;
 const original=buildBeamBenchmarkNetwork(b.id);
 const nodes=(q:PipingNetworkSpec)=>q.nodes.map(x=>({id:x.id,kind:x.kind,p:x.positionM,supports:x.supports??[],acousticSource:x.acousticSource,deadLeg:x.deadLeg,sbc:x.sbc,thermowell:x.thermowell}));
 const seg=(q:PipingNetworkSpec)=>q.segments.map(x=>({id:x.id,start:x.startNodeId,end:x.endNodeId,od:x.outerDiameterMm,t:x.wallThicknessMm,component:x.componentClass,pressure:x.operatingPressurePa,density:x.fluidDensityKgM3,phase:x.fluidPhase,sound:x.speedOfSoundMs,source:x.sourceBinding}));
 if(JSON.stringify(nodes(n))!==JSON.stringify(nodes(original))||JSON.stringify(seg(n))!==JSON.stringify(seg(original)))return;
 return b;
}
export function beamBenchmarkReview(n:PipingNetworkSpec):PipeStressReviewInput|undefined{
 const b=matchBeamBenchmark(n);if(!b)return;
 return {material:{...sharedMaterial,allowableScPa:b.allowablePa,allowableShPa:b.allowablePa},operatingBySegment:{"beam-control":{...zeroOperating,fluidDensityKgM3:b.fluidDensity}},supportsByRecord:Object.fromEntries(n.nodes.flatMap((x,i)=>(x.supports??[]).map(s=>[s.id,{kind:"anchor",nodeIndex:i} as const])))};
}
