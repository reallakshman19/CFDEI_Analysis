import type {FluidDynamicsPort,SurfaceTractionHistory,SurfaceTractionDynamicSettings,SurfaceTractionDynamicResult,OpenFoamCaseSpec,CfdExporterPort} from "@g3d/core-contracts";
import type {ShellSubmodelRenderData} from "@g3d/viewport-gpu";

export const CA_G05_ID="CA-G05-VENTURI-PRESSURE-TRANSFER";
export const CA_G05_SOURCE=Object.freeze({
 head:"73a38af1bdf18d7915f419c2d30fb6d3f317211f",run:53176439382,pressureArtifact:18416371984,structuralArtifact:18416652964,
 solver:"interPhaseChangeFoam",version:"OpenFOAM v2512",
 sourceMeshId:"d57cffac44c15846861bb2713de575e71aa48331fe93c5bf6e369a6b98116027",
 history:"803cc3a093d242d9f42715f144b3763f1d248cc0490c6b9c9b62a98828a8e1bd",
 settings:"cbae1987fd441472707132ece0b78a226879791d2c3ad91c4cfb850253b959ed",
 reference:"2dcc2ca30d09bfe1ecac255c541785f30019806523e04ed94936241d7f8d0bdd",
 toleranceScaled:1e-8,
});
type Point=SurfaceTractionDynamicResult["points"][number];
export type CaG05Reference=Pick<SurfaceTractionDynamicResult,"method"|"status"|"points">;
export type CaG05Packet={history:SurfaceTractionHistory;settings:SurfaceTractionDynamicSettings;reference:CaG05Reference};
export const sha256=async(bytes:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",Uint8Array.from(bytes))),v=>v.toString(16).padStart(2,"0")).join("");
export async function decodeFrozen<T>(input:Uint8Array,expected:string):Promise<T>{
 const raw=new Uint8Array(await new Response(new Blob([Uint8Array.from(input)]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
 if(await sha256(raw)!==expected)throw Error("Frozen CA-G05 source digest mismatch; no replay or solve.");
 return JSON.parse(new TextDecoder().decode(raw)) as T;
}
export async function loadCaG05():Promise<CaG05Packet>{
 const read=async<T>(name:string,hash:string)=>{const r=await fetch(new URL("benchmarks/ca-g05/"+name+".bin",document.baseURI));if(!r.ok)throw Error("Frozen benchmark asset unavailable: "+name);return decodeFrozen<T>(new Uint8Array(await r.arrayBuffer()),hash);};
 const [history,settings,reference]=await Promise.all([read<SurfaceTractionHistory>("history",CA_G05_SOURCE.history),read<SurfaceTractionDynamicSettings>("settings",CA_G05_SOURCE.settings),read<CaG05Reference>("reference",CA_G05_SOURCE.reference)]);
 if(history.base.sourceMeshId!==CA_G05_SOURCE.sourceMeshId||history.base.loadBasis!=="PRESSURE_ONLY"||history.frames.length!==33||history.base.sourceFaces.length!==1536||history.base.targetNodes.length!==1552||!history.base.fullPatchReviewed||settings.substeps!==8||reference.points.length!==257)throw Error("Unexpected frozen packet scope.");
 return {history,settings,reference};
}
export function caG05Preview(history:SurfaceTractionHistory,fluidWall=false):ShellSubmodelRenderData{
 const nodes=fluidWall?history.base.sourceVertices:history.base.targetNodes;
 const index=new Map(nodes.map((n,i)=>[n.id,i]));
 const quads=fluidWall?history.base.sourceFaces.map(f=>f.vertices):history.base.targetFaces.map(f=>f.nodes);
 const conn=quads.flatMap(q=>q.map(id=>{const n=index.get(id);if(n===undefined)throw Error("Unmapped frozen geometry");return n;}));
 return {nodeCoordsF32:Float32Array.from(nodes.flatMap(n=>n.positionM)),quadConnU32:Uint32Array.from(conn),elemRegion:new Uint8Array(quads.length),weldToeRing:new Uint32Array()};
}
const fields=["gauge_u_m","gauge_top_pa","gauge_bottom_pa","max_displacement_m"] as const;
function flat(p:Point,field:typeof fields[number]):number[]{const v=p[field];return typeof v==="number"?[v]:v.flat();}
export function compareCaG05(packet:CaG05Packet,result:SurfaceTractionDynamicResult){
 const ref=packet.reference;
 if(result.method!==ref.method||result.status!==ref.status||JSON.stringify(result.history)!==JSON.stringify(packet.history)||JSON.stringify(result.settings)!==JSON.stringify(packet.settings)||result.points.length!==ref.points.length||result.sourceConservation.length!==33)throw Error("Source, solver method, or response identity changed.");
 const metrics=fields.map(field=>{
  const scale=Math.max(1e-12,...ref.points.flatMap(p=>flat(p,field).map(Math.abs)));
  let max=0,count=0;
  for(let i=0;i<ref.points.length;i++){
   const actual=flat(result.points[i],field),expected=flat(ref.points[i],field);
   if(actual.length!==expected.length||!Number.isFinite(result.points[i].time_from_first_s)||Math.abs(result.points[i].time_from_first_s-ref.points[i].time_from_first_s)>1e-12||!actual.every(Number.isFinite))throw Error("Invalid signed response samples.");
   actual.forEach((v,j)=>{max=Math.max(max,Math.abs(v-expected[j])/scale);count++;});
  }
  return {field,scale,peakScaledError:max,samples:count,passed:max<=CA_G05_SOURCE.toleranceScaled};
 });
 const balance=Math.max(...result.sourceConservation.flatMap((p,i)=>{
  if(!Number.isFinite(p.timeS)||Math.abs(p.timeS-packet.history.frames[i].timeS)>1e-12)throw Error("Source frame times differ.");
  const values=[p.forceResidualRelative,p.momentResidualRelative,p.virtualWorkResidualRelative];if(values.some(v=>!Number.isFinite(v)||v<0))throw Error("Invalid conservation residual.");return values;
 }));
 const residual=Math.max(...result.points.map(p=>{if(!Number.isFinite(p.relative_equation_residual)||p.relative_equation_residual<0)throw Error("Invalid equation residual.");return p.relative_equation_residual;}));
 if(!Number.isFinite(balance)||!Number.isFinite(residual)||balance<0||residual<0)throw Error("Invalid conservation receipt.");
 return {caseId:CA_G05_ID,source:CA_G05_SOURCE,cfd:"REPLAYED_VERIFIED_ARCHIVE",fea:"FRESH_EXECUTION",metrics,sourceFrames:33,responseSamples:257,balance,residual,
 status:metrics.every(m=>m.passed)&&balance<=1e-10&&residual<=1e-6?"PASS":"FAIL",engineeringStatus:result.status,limitations:result.limitations};
}
export async function runCaG05(engine:FluidDynamicsPort,packet:CaG05Packet){
 if(!engine.solveSurfaceTractionDynamic)throw Error("Coherent structural runtime unavailable.");
 const result=await engine.solveSurfaceTractionDynamic(packet.history,packet.settings);
 return {result,comparison:compareCaG05(packet,result)};
}
export function caG05DeckSpec():OpenFoamCaseSpec{
 return {caseName:"bubbly_pressure_history",domainMode:"cavitation_venturi",solver:"interPhaseChangeFoam",turbulence:"kOmegaSST",fluidDensityKgM3:997,kinematicViscosityM2s:1.004e-6,inletVelocityMs:[13.7*(.01667/.05)**2,0,0],cavitationVenturi:{regime:"bubbly",sectionCells:4,radialCells:2,axialCells:96,durationS:.04,maxDtS:.000025,vapourPressurePa:2339,pressureHistoryIntervalS:.001}};
}
export async function caG05Deck(exporter:CfdExporterPort){
 const bundle=exporter.generateOpenFoamCase(caG05DeckSpec());
 const digest=await Promise.all(bundle.files.map(async f=>[f.path,await sha256(new TextEncoder().encode(f.content))]));
 if(digest.length!==Object.keys(deckManifest).length||digest.some(([path,hash])=>deckManifest[path as keyof typeof deckManifest]!==hash))throw Error("Generated deck differs from original generator output.");
 return exporter.packOpenFoamTar(bundle);
}
const deckManifest=
{
  "0/U": "61014146a46245720f42f16c381257589f984a6565fdcf23527d5598590837fe",
  "0/alpha.water": "357fb9e8e9f8c201517a457b71b177a3b32cce825d9b0adbccbc43573ddcf8ac",
  "0/k": "23176e934a16a956b72880acabc78b3b294853a93484a685bfa25b920ca7df9e",
  "0/nut": "813535656b0460a4dcb116987f2247db5e75aaef077caa74c42fe9b5033081b6",
  "0/omega": "4ddd02d2f3e0e09f228be47ac7efa4af3e33beb5075fd76cf44d65eb52ab3834",
  "0/p_rgh": "cf7a936fdb88b540899db423ffbe30eeb186da5695b3c0a10a9edf373a06eb37",
  "Allrun": "c7b1a5eb3711cf08b452f9084918a56aa97e524c8519543711e73498c61b0e05",
  "constant/g": "0bde7d761aac8f484a99c10f55f83060a5850d87584e55e2079cc123893adcdd",
  "constant/momentumTransport": "aca7bbc5987582e7be13660be800426d0121b8ccf2d795af34bff69f148e0748",
  "constant/transportProperties": "f38fb9abc6fb7185d6b0141f6b294e9b4acb1990db27a3696a1c3ec8b02fd1d5",
  "constant/turbulenceProperties": "9124724db5d26c10718221e0c9ad36def74f505baedb4efd2943a522e95f543a",
  "system/blockMeshDict": "6b586ce81dd9f20e72f4141719582afc99eb687c4d5ef818e2e1e526a123a746",
  "system/controlDict": "ef0a64b1a0a4b5eb60f00b88d7d0f891dc286de3737a832de5b6b390d220564f",
  "system/fvSchemes": "0a6ed318f9e58dc4213c0b8165abe3814f29180eca10709134dab5c53a771f9a",
  "system/fvSolution": "386e9077fdb2b30f0dc07aae5d3de5236cf40a26143022bff2701e0750fea3a2",
  "venturiBenchmark.json": "cbed724d540a681f4499141b31d4877eb1430b6a5f43a3363d0fa5f0ad7fe9e5"
};
