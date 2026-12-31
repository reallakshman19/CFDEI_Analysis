import {
  type EmpiricalCalculatorPort,type AcousticNetworkPort,type AcousticNetworkResult,type AcousticNetworkSpec,
  type EngineeringWorkspaceState,type InstalledLayout,type LbmPreviewSpec,type LbmSliceFrame,
  type NonlinearPipeStressSpec,type NonlinearPipeStressResult,type PipeStressPort,
  type TeeSubmodelPort,type TeeSubmodelStaticRequest,type TeeSubmodelStaticResult,
} from "@g3d/core-contracts";
import {beamDeck,branchAcoustic,branchBeam,cantileverMode,localTee} from "./studyProjection";

export type Engines={empirical?:EmpiricalCalculatorPort;beam?:PipeStressPort;tee?:TeeSubmodelPort;acoustic?:AcousticNetworkPort};
export type Method="beam"|"branch"|"tee"|"acoustic"|"channel";
export type Level=(
  {kind:"beam"|"branch"|"assembly";deck:NonlinearPipeStressSpec;result:NonlinearPipeStressResult;refHz?:number}|
  {kind:"tee";deck:TeeSubmodelStaticRequest;result:TeeSubmodelStaticResult;source?:{network:string;revision:number;tee:string}}|
  {kind:"acoustic";deck:AcousticNetworkSpec;result:AcousticNetworkResult}|
  {kind:"channel";deck:LbmPreviewSpec;result:LbmSliceFrame[]}
)&{n:number;elapsedMs:number};
export const methods:Record<Method,{title:string;scope:string;levels:string}>={
  beam:{title:"Beam refinement",levels:"1,2,4",scope:"Uniform subdivisions per member, reviewed loads with the uniform contents and lagging below replacing member masses. The modal comparison is available for a single cantilever."},
  branch:{title:"Elbow & blind end",levels:"1,2,4",scope:"Local gravity comparison. Fixed upstream cut, bare tube, straight chords through the bend. No flexibility correction, attachments or code check."},
  tee:{title:"Local tee shell",levels:"16,24,32",scope:"Circumferential divisions. Unpadded local shell in its own axes, with header ends restrained by the tee solver. Excludes remote fittings."},
  acoustic:{title:"Blind branch acoustics",levels:"1,2,4",scope:"Open upstream cut, closed terminal with harmonic injection. Uniform fluid, acoustic arc length. Excludes the main run and structural feedback."},
  channel:{title:"CFD · plane channel",levels:"12,16,20",scope:"Periodic plane Poiseuille validation in a separate domain. Rows include walls. No plant geometry, turbulence, temperature or second phase."}
};
export const settings={
  added:["Lagging · kg/m",4],allowable:["Sc = Sh · MPa",138],alpha:["Expansion · µm/m/K",12.8],modes:["Modes",4],
  young:["E · GPa",192.4],nu:["Poisson ratio",.3],rho:["Metal · kg/m³",7850],contents:["Contents · kg/m³",18],
  header:["Header cut · m",1],branch:["Branch cut · m",.5],pressure:["Internal · MPa",1],moment:["Local Mx · N m",0],my:["Local My · N m",0],mz:["Local Mz · N m",0],
  lo:["Start · Hz",5],hi:["Stop · Hz",150],samples:["Frequencies",291],source:["Flow · m³/s",.001],
  damping:["Damping factor",.012],viscosity:["Viscosity · m²/s",.000012],
  gap:["Channel gap · m",.1],speed:["Mean · m/s",.1],kinematic:["Viscosity · m²/s",.001],
  columns:["Columns",16],depth:["Depth cells",3],steps:["Steps",500],stride:["Frame stride",100],temp:["Isothermal · °C",25]
} as const;
export type Param=keyof typeof settings;
export const params:Record<Method,Param[]>={
  beam:["contents","added"],branch:["young","nu","rho","contents","allowable","alpha","modes"],tee:["header","branch","pressure","moment","my","mz","young","nu","rho"],
  acoustic:["lo","hi","samples","source","damping","viscosity"],channel:["gap","speed","kinematic","columns","depth","steps","stride","temp"]
};

async function channel(deck:LbmPreviewSpec,steps:number,stride:number,signal:AbortSignal){
  if(![steps,stride].every(x=>Number.isInteger(x)&&x>0)||stride>200||Math.ceil(steps/stride)>120)
    throw Error("Use whole steps, stride 1–200, up to 120 recorded frames.");
  const worker=new Worker(new URL("../../app/channelWorker.ts",import.meta.url),{type:"module"});
  try{
    return await new Promise<LbmSliceFrame[]>((resolve,reject)=>{
      signal.addEventListener("abort",()=>reject(Error("Cancelled")),{once:true});
      worker.onmessage=e=>resolve(e.data);
      worker.onerror=e=>{e.preventDefault();reject(Error(e.message));};
      worker.postMessage({deck,steps,stride});
    });
  }finally{worker.terminate();}
}
export function cancelStudy(engines:Engines,method:Method){
  if(method==="beam"||method==="branch")engines.beam?.cancelPipeStressWasm?.();
  if(method==="acoustic")engines.acoustic?.cancelAdvancedWasm?.();
  if(method==="tee")engines.tee?.cancelAdvancedWasm?.();
}
export async function runLevel(method:Method,state:EngineeringWorkspaceState,layout:InstalledLayout,
  engines:Engines,id:string,n:number,p:Record<Param,number>,signal:AbortSignal,stationLayout?:TeeSubmodelStaticRequest["stationLayout"],rightHand=false,branchAspectLimit?:number,weldSubdivisions?:TeeSubmodelStaticRequest["weldSubdivisions"],borePressure?:boolean,relativeRotation?:boolean):Promise<Level>{
  const start=performance.now(),stamp=()=>({n,elapsedMs:performance.now()-start});
  if(signal.aborted)throw Error("Cancelled");
  const net=state.pipingNetwork;
  if(params[method].some(k=>!Number.isFinite(p[k])))throw Error("Fill in all study inputs.");
  if(method==="channel"){
    if(![p.columns,p.depth].every(Number.isSafeInteger)||p.columns<4||p.depth<3||n<5||p.columns*n*p.depth>250000||
       !(p.gap>0&&p.speed>0&&p.kinematic>0))throw Error("Check channel dimensions and transport inputs.");
    const deck:LbmPreviewSpec={nx:p.columns,ny:n,nz:p.depth,inletVelocityMs:p.speed,kinematicViscosityM2s:p.kinematic,
      characteristicLengthM:p.gap,obstaclePreset:"periodic_channel",smagorinskyCs:0,thermalEnabled:false,ambientTempC:p.temp,obstacleTempC:p.temp};
    const result=await channel(deck,p.steps,p.stride,signal);
    return {kind:method,deck,result,...stamp()};
  }
  if(!net)throw Error("Create a piping model first.");
  if(layout.issues.length)throw Error("Geometry needs review · "+layout.issues[0].message);
  const material={youngsModulusPa:p.young*1e9,poissonsRatio:p.nu,densityKgM3:p.rho};
  if(method==="acoustic"){
    if(!engines.acoustic)throw Error("Acoustic WASM unavailable");
    const deck=branchAcoustic(net,layout,id,n,p.source,p.lo,p.hi,p.samples,p.damping,p.viscosity);
    const result=await engines.acoustic.solveNetworkWasm(deck);
    return {kind:method,deck,result,...stamp()};
  }
  if(method!=="beam"&&(!(p.young>0&&p.rho>0&&p.nu> -1&&p.nu<.5)||p.contents<0||p.pressure<0))throw Error("Check material, pressure and mass.");
  if(method==="tee"){
    if(!engines.tee)throw Error("Shell WASM unavailable");
    const deck=localTee(layout,id,n,material,p.header,p.branch,p.pressure*1e6,p.moment);
    deck.branchMomentNm=[p.moment,p.my,p.mz];
    if(stationLayout)deck.stationLayout=stationLayout;
    if(weldSubdivisions)deck.weldSubdivisions=weldSubdivisions;
    if(borePressure)deck.borePressure=true;
    if(relativeRotation)deck.relativeRotation=true;
    if(rightHand)deck.rightHand=true;
    if(branchAspectLimit!==undefined)deck.branchAspectLimit=branchAspectLimit;
    const result=await engines.tee.solveStaticSubmodel(deck);
    return {kind:method,deck,result,source:{network:net!.id,revision:state.pipingRevision??0,tee:id},...stamp()};
  }
  if(!engines.beam)throw Error("Stress WASM unavailable");
  const deck=method==="beam"?beamDeck(state,n):branchBeam(net,layout,id,n,material,p.contents,p.allowable,p.alpha,p.modes);
  let refHz:number|undefined;
  if(method==="beam"){
    if(Math.min(p.contents,p.added)<0)throw Error("Use nonnegative masses.");
    deck.elements=deck.elements.map(e=>({...e,fluidDensityKgM3:p.contents,insulationMassKgM:p.added}));
    refHz=cantileverMode({...state.pipeStressSpec!,elements:state.pipeStressSpec!.elements.map(e=>({...e,fluidDensityKgM3:p.contents,insulationMassKgM:p.added}))});
  }
  const result=await engines.beam.solvePipeStressWasm(deck);
  return {kind:method,deck,result,...stamp(),refHz};
}
