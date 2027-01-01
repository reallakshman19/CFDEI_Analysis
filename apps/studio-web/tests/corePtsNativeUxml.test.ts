import {describe,it,expect} from "vitest";
import {parseUxmlToPipingNetwork,exportPipingNetworkToUxml,evaluatePipingNetwork} from "@g3d/ei-aviff";
import {compileSupportGraphicIR} from "@g3d/viewport-gpu";
import {hasUnresolvedPtsScreening} from "@g3d/core-contracts";
type Row = Record<string,unknown>;
type Graph = {Header:Row;Units:Row;Adapter:Row;Components:Row[];Anchors:Row[];Ports:Row[];Segments:Row[];Supports:Row[]};
const attribute=(x:unknown)=>JSON.stringify(x).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;");
function xml(g:Graph):string {
 return '<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL">\n'+Object.entries(g).map(([k,v])=>
  Array.isArray(v)?`<${k}>${v.map(row=>`<Item data="${attribute(row)}" />`).join("")}</${k}>`:`<${k} data="${attribute(v)}" />`).join("\n")+"\n</UXML>";
}
function fixture():Graph{
 const meta={od_mm:114.3,wall_mm:6,pipe:{od_mm:114.3,wall_mm:6},schedule:"",tOperate:70,tInstall:70,internalMPa:0,fluidDensityKgM3:0,insulationMm:0,insulationDensityKgM3:0,opaqueWitness:"preserve exactly"};
 const anchor={id:"N1",componentId:"ISO3D_NODE:N1",role:"SUPPORT_POINT",point:[0,250,750],restraint:"ANCHOR"};
 const sign={id:"native-contact",nodeId:"N2",axis:"z",sign:-1,gapMm:0,frictionCoefficient:.2,normalStiffnessNPerMm:1000,tangentialStiffnessNPerMm:2500};
 const tip={id:"N2",componentId:"ISO3D_NODE:N2",role:"SUPPORT_POINT",point:[2000,250,750],restraint:"FREE",contacts:[sign]};
 return {Header:{source:"pipetools-iso3d-sketch/v1",unit:"mm"},Units:{coordinates:"MM",pressure:"kPa",temperature:"C"},
  Adapter:{kind:"ISO3D_ROUNDTRIP_ADAPTER",isoDocState:{schema:"pipetools-iso3d-sketch/v1",opaque:"keep"}},
  Components:[{id:"S1",type:"PIPE",normalizedType:"PIPE",diameter:114.3,thickness:6,material:"Carbon Steel",derived:{dimensions:{odMm:114.3,wallMm:6}},meta}],
  Anchors:[anchor,tip],Ports:[{id:"S1:EP1",componentId:"S1",anchorId:"N1",role:"EP1",connectsTo:"N1"},{id:"S1:EP2",componentId:"S1",anchorId:"N2",role:"EP2",connectsTo:"N2"}],
  Segments:[{id:"S1",componentId:"S1",type:"PIPE",startAnchorId:"N1",endAnchorId:"N2",diameter:114.3,thickness:6,material:"Carbon Steel",meta}],
  Supports:[{id:"SUP:N1",componentId:"ISO3D_SUP:N1",supportAnchorId:"N1",supportKind:"ANCHOR",restraint:"ANCHOR"},{id:"SUP:N2",componentId:"ISO3D_SUP:N2",supportAnchorId:"N2",supportKind:"FRICTION_SHOE",restraint:"FREE",contacts:[sign]}]};
}
describe("CORE06 native PipingTools source mapping",()=>{
 it("C1 preserves exact direct node/member IDs, basis transform, length and section",()=>{
  const n=parseUxmlToPipingNetwork(xml(fixture())).network;
  expect(n.nodes.map(a=>[a.id,a.positionM])).toEqual([["N1",[0,.75,-.25]],["N2",[2,.75,-.25]]]);
  expect(n.segments[0]).toMatchObject({id:"S1",startNodeId:"N1",endNodeId:"N2",outerDiameterMm:114.3,wallThicknessMm:6,schedule:"Custom"});
  expect(n.structuralSource?.operatingEvidence.S1.materialId).toBe("Carbon Steel");
 });
 it("C2 preserves coincident distinct logical node rather than merging, never invents anchor",()=>{
  const g=fixture();g.Anchors.push({id:"N3",point:[2000,250,750],role:"CP"});
  g.Supports=[];g.Anchors.forEach(a=>{delete a.restraint;delete a.contacts;});
  const n=parseUxmlToPipingNetwork(xml(g)).network;
  expect(n.nodes.map(a=>a.id)).toEqual(["N1","N2","N3"]);
  expect(n.nodes.filter(a=>a.kind==="anchor")).toHaveLength(0);
 });
 it("C3 retains explicit zero fluid, pressure, insulation; native editor Fahrenheit; absent quantities remain unknown",()=>{
  const n=parseUxmlToPipingNetwork(xml(fixture())).network,s=n.segments[0],e=n.structuralSource?.operatingEvidence.S1;
  expect(s.fluidDensityKgM3).toBe(0);expect(s.operatingPressurePa).toBe(0);
  expect(e?.temperature1C).toBeCloseTo(21.11111111111111,13);
  expect(e?.insulationMassKgM).toBe(0);expect(e?.metalDensityKgM3).toBeUndefined();
  expect(s.fluidPhase).toBe("unknown");expect(Number.isNaN(s.fluidVelocityMs)).toBe(true);
  expect(hasUnresolvedPtsScreening(n)).toBe(true);expect(()=>evaluatePipingNetwork(n)).toThrow(/not evaluated/);
 });
 it("C4 preserves signed shoe law, gap, friction and both stiffnesses, across axis rotations",()=>{
  for(const [raw,sign,wantAxis,wantSign] of [["z",-1,"Y","-"],["y",1,"Z","-"],["x",1,"X","+"]] as const){
   const g=fixture(),contact=(g.Supports[1].contacts as Row[])[0];contact.axis=raw;contact.sign=sign;
   const n=parseUxmlToPipingNetwork(xml(g)).network,law=n.nodes[1].supports?.[0];
   expect(law).toMatchObject({id:"SUP:N2",family:"FRICTION_SHOE",axis:wantAxis,sign:wantSign,gapMm:0,sourceAttrs:{id:"native-contact",normalStiffnessNPerMm:1000,tangentialStiffnessNPerMm:2500,frictionCoefficient:.2}});
  }
 });
 it("C5 rejects duplicate identity, contradictory section, port and support data",()=>{
  for(const change of [
    (g:Graph)=>g.Anchors.push({...g.Anchors[0]}),
    (g:Graph)=>g.Segments[0].diameter=88.9,
    (g:Graph)=>g.Ports[0].connectsTo="N2",
    (g:Graph)=>g.Supports[0].restraint="FREE",
    (g:Graph)=>g.Segments[0].endAnchorId="missing",
    (g:Graph)=>g.Anchors[0].point=[0,1],
  ]){const g=fixture();change(g);expect(()=>parseUxmlToPipingNetwork(xml(g))).toThrow(/PipingTools native UXML/);}
 });
 it("C6 distinguishes absent density/pressure from prescribed zero, does not use active defaults",()=>{
  const g=fixture(),m=g.Segments[0].meta as Row;delete m.fluidDensityKgM3;delete m.internalMPa;
  const n=parseUxmlToPipingNetwork(xml(g)).network;
  expect(Number.isNaN(n.segments[0].fluidDensityKgM3)).toBe(true);
  expect(Number.isNaN(n.segments[0].operatingPressurePa)).toBe(true);
  expect(n.structuralSource?.operatingEvidence.S1.fluidDensityKgM3).toBeUndefined();
 });
 it("C7 preserves explicitly authored WN mating endpoint and reducer outlet from native component metadata",()=>{
  for(const [mate,face] of [["N1","EP1"],["N2","EP2"]] as const){
   const g=fixture();g.Components[0].normalizedType=g.Components[0].type=g.Segments[0].type="FLANGE";
   Object.assign(g.Segments[0].meta as Row,{subtype:"WN",facing:"RF",flangeMatingNodeId:mate,flangeMatingBasis:"valveFace",flangeOdMm:230});
   const n=parseUxmlToPipingNetwork(xml(g)).network;
   expect(n.segments[0].componentGraphic).toMatchObject({subtype:"WN",flangeMatingFace:face,flangeOdMm:230});
  }
  const g=fixture();g.Components[0].normalizedType=g.Components[0].type=g.Segments[0].type="REDUCER";
  Object.assign(g.Segments[0].meta as Row,{subtype:"CONCENTRIC",outletOdMm:88.9,outletWallMm:5.49,endType:"BUTTWELD"});
  expect(parseUxmlToPipingNetwork(xml(g)).network.segments[0].componentGraphic).toMatchObject({smallOdMm:88.9,smallWallMm:5.49,subtype:"CONCENTRIC",endPrep:"BUTTWELD"});
  (g.Segments[0].meta as Row).outletWallMm=45;expect(()=>parseUxmlToPipingNetwork(xml(g))).toThrow(/invalid explicit reducer outlet/);
  const bad=fixture();bad.Components[0].normalizedType=bad.Components[0].type=bad.Segments[0].type="FLANGE";(bad.Segments[0].meta as Row).flangeMatingNodeId="missing";
  expect(()=>parseUxmlToPipingNetwork(xml(bad))).toThrow(/mating node is not an endpoint/);
 });
 it("G1 exact original byte round trip and all source records unaffected",()=>{
  const g=fixture(),input=xml(g),n=parseUxmlToPipingNetwork(input).network;
  expect(n.structuralSource?.components).toEqual(g.Components);expect(n.structuralSource?.anchors).toEqual(g.Anchors);
  expect(n.structuralSource?.ports).toEqual(g.Ports);expect(n.structuralSource?.segments).toEqual(g.Segments);expect(n.structuralSource?.supports).toEqual(g.Supports);
  expect(exportPipingNetworkToUxml(n)).toBe(input);
 });
 it("G2 positive explicit gas screening inputs remain usable rather than globally blocking source",()=>{
  const g=fixture(),m=g.Segments[0].meta as Row;
  Object.assign(m,{fluidPhase:"gas",fluidDensityKgM3:25,fluidVelocityMs:2,speedOfSoundMs:420,internalMPa:.1});
  const n=parseUxmlToPipingNetwork(xml(g)).network;
  expect(hasUnresolvedPtsScreening(n)).toBe(false);expect(Number.isFinite(evaluatePipingNetwork(n).maxLof)).toBe(true);
 });
});

describe("CORE06 PipingTools adapter source identity",()=>{
 const adapter=():Graph=>{
   const c=(id:string,od:number,wall:number,type="PIPE",small?:number,smallWall?:number):Row=>({id,normalizedType:type,type,rawAttributes:{SOURCE:"pipetools-iso3d",MATERIAL:"Explicit grade"},normalized:{schedule:""},derived:{engineeringGeometry:{odMm:od,wallThicknessMm:wall,reducerSmallOdMm:small,reducerSmallWallThicknessMm:smallWall}}});
   const a=(id:string,comp:string,node:string,x:number):Row=>({id,componentId:comp,role:"EP1",point:{x,y:0,z:0},meta:{isoEditorNodeId:node}});
   const seg=(id:string,type:string,first:string,last:string):Row=>({id:id+":SEG",componentId:id,type,startAnchorId:first,endAnchorId:last});
   return {Header:{axes:{stored:{up:"+Z",unit:"mm"},source:{format:"PipeTools 3D Iso Draw"}}},Units:{coordinates:"MM",pressure:"kPa",temperature:"C"},Adapter:{schema:"piping-adapter/v1"},
    Components:[c("P1",219.1,8.18),c("RED",219,8.18,"REDUCER",168,7.11),c("P2",168,7.11)],
    Anchors:[a("a1","P1","N1",0),a("a2","P1","N2",1800),a("a3","RED","N2",1800),a("a4","RED","N3",1952),a("a5","P2","N3",1952),a("a6","P2","N4",2800)],Ports:[],
    Segments:[seg("P1","PIPE_AXIS","a1","a2"),seg("RED","REDUCER_AXIS","a3","a4"),seg("P2","PIPE_AXIS","a5","a6")],Supports:[]};
 };
 it("preserves reducer direction, outlet wall and source IDs without invented pipe data or anchor",()=>{
  const g=adapter(),q=xml(g),n=parseUxmlToPipingNetwork(q).network;
  expect(n.nodes.map(x=>x.id)).toEqual(["N1","N2","N3","N4"]);
  expect(n.nodes.some(x=>x.kind==="anchor")).toBe(false);
  expect(n.segments[1]).toMatchObject({startNodeId:"N2",endNodeId:"N3",outerDiameterMm:219,wallThicknessMm:8.18,componentGraphic:{smallOdMm:168,smallWallMm:7.11}});
  expect(n.segments[2]).toMatchObject({outerDiameterMm:168,wallThicknessMm:7.11});
  expect(n.segments.every(x=>Number.isNaN(x.operatingPressurePa))).toBe(true);
  expect(exportPipingNetworkToUxml(n)).toBe(q);
 });
 it("keeps contradictory reciprocal coordinates apart even for a shared logical source ID",()=>{
  const g=adapter();(g.Anchors[2].point as Row).x=1801;
  g.Ports=[{id:"PA",anchorId:"a2",componentId:"P1",connectsTo:"PB"},{id:"PB",anchorId:"a3",componentId:"RED",connectsTo:"PA"}];
  const n=parseUxmlToPipingNetwork(xml(g)).network;
  expect(n.nodes.some(x=>x.positionM[0]===1.8)).toBe(true);expect(n.nodes.some(x=>x.positionM[0]===1.801)).toBe(true);
  expect(n.uxmlMeta?.diagnostics.some(d=>d.code==="PIPETOOLS_LOGICAL_PORT_CONFLICT")).toBe(true);
 });
 it("does not merge coincident distinct editor nodes or fill unknown adapter section",()=>{
  const g=adapter();(g.Anchors[2].meta as Row).isoEditorNodeId="DIFFERENT";
  const n=parseUxmlToPipingNetwork(xml(g)).network;
  expect(n.nodes.filter(x=>x.positionM[0]===1.8).map(x=>x.id)).toEqual(["N2","DIFFERENT"]);
  const a=adapter();a.Components[0].derived={};expect(()=>parseUxmlToPipingNetwork(xml(a))).toThrow(/explicit section/);
 });
});

describe("CORE14 explicit native support witnesses",()=>{
 const contact=(g:Graph)=>((g.Supports[1].contacts as Row[])[0]);
 const law=(g:Graph)=>parseUxmlToPipingNetwork(xml(g)).network.nodes[1].supports![0];
 const spring=(g:Graph,rates:Row)=>{delete g.Anchors[1].contacts;delete g.Supports[1].contacts;g.Supports[1].supportKind="SPRING";g.Supports[1].springs=rates;g.Anchors[1].meta={springs:rates};};
 it("C1 bilateral finite guide remains two-sided under right-handed Y to -Z mapping",()=>{
  const g=fixture();g.Supports[1].supportKind="GUIDE";Object.assign(contact(g),{axis:"y",sign:1,bilateral:true,normalStiffnessNPerMm:2345});
  expect(law(g)).toMatchObject({axis:"Z",sign:"±",gapMm:0,sourceAttrs:{bilateral:true,normalStiffnessNPerMm:2345}});
 });
 it("C2 signed unilateral native face depicts exactly one reaction arrow, not a bilateral guess",()=>{
  const g=fixture();g.Supports[1].supportKind="GUIDE";Object.assign(contact(g),{axis:"y",sign:1,gapMm:7});
  const s=law(g),ir=compileSupportGraphicIR({...s,attrs:s.sourceAttrs},{point:[0,0,0],tangent:[1,0,0],odMm:100});
  expect(ir.primitives).toHaveLength(1);expect(ir.primitives[0]).toMatchObject({kind:"arrow",dir:[0,0,-1],tipMm:[0,0,57]});
 });
 it("C3 bilateral stop depicts both and only the exact X reactions",()=>{
  const g=fixture();g.Supports[1].supportKind="STOP";Object.assign(contact(g),{axis:"x",sign:1,bilateral:true});
  const s=law(g),ir=compileSupportGraphicIR({...s,attrs:s.sourceAttrs},{point:[0,0,0],tangent:[1,0,0],odMm:100});
  expect(ir.primitives).toHaveLength(2);expect(ir.primitives.map(x=>x.kind==="arrow"?x.dir[0]:null).sort()).toEqual([-1,1]);
 });
 it("C4 exact spring direction and rate, including transverse native axes",()=>{
  for(const [axis,mapped] of [["z","Y"],["y","Z"],["x","X"]]){const g=fixture();spring(g,{[axis]:1234});const s=law(g);expect(s).toMatchObject({axis:mapped,sign:"±",springResolved:true,sourceAttrs:{nativeSpringRateNPerMm:1234}});const ir=compileSupportGraphicIR({...s,attrs:s.sourceAttrs});expect(ir.primitives[0]).toMatchObject({kind:"coil",axisDir:mapped==="Y"?[0,1,0]:mapped==="Z"?[0,0,1]:[1,0,0]});}
 });
 it("C5 conflicts or invalid spring rates stay unresolved with a visible diagnostic, never a fabricated direction",()=>{
  for(const change of [(g:Graph)=>{g.Anchors[1].meta={contacts:[{...contact(g),sign:1}]};},(g:Graph)=>spring(g,{z:-12}),(g:Graph)=>{Object.assign(contact(g),{bilateral:true,gapMm:2});}]){
   const g=fixture();change(g);const n=parseUxmlToPipingNetwork(xml(g)).network;const sup=n.nodes[1].supports![0];expect(sup.axis).toBeUndefined();expect(sup.sourceAttrs).toMatchObject({nativeLawUnresolved:true,nativeLawReviewMessage:expect.any(String)});const ir=compileSupportGraphicIR({...sup,attrs:sup.sourceAttrs});expect(ir.primitives.map(x=>x.kind)).toEqual(["warning_badge"]);expect(ir.popupRequired).toBe(true);expect(n.uxmlMeta?.diagnostics.some(d=>d.code==="PIPETOOLS_SUPPORT_REVIEW")).toBe(true);expect(exportPipingNetworkToUxml(n)).toBe(xml(g));
  }
 });
 it("C19-6 native guide, stop and spring with no explicit law render only warning badge, never guessed axes or coils",()=>{
  for(const family of ["GUIDE","STOP","SPRING"]){const g=fixture();delete g.Anchors[1].contacts;delete g.Supports[1].contacts;g.Supports[1].supportKind=family;g.Anchors[1].meta={};const s=law(g);expect(s.sourceAttrs).toMatchObject({nativeLawUnresolved:true});expect(s.axis).toBeUndefined();const ir=compileSupportGraphicIR({...s,attrs:s.sourceAttrs});expect(ir.family).toBe("UNKNOWN_RESTRAINT");expect(ir.primitives.map(x=>x.kind)).toEqual(["warning_badge"]);}
 });
 it("G1 exact raw support and native snapshot across original-source export",()=>{const g=fixture();spring(g,{z:1234});const input=xml(g),n=parseUxmlToPipingNetwork(input).network;expect(n.structuralSource?.supports).toEqual(g.Supports);expect(exportPipingNetworkToUxml(n)).toBe(input);});
 it("G2 preexisting generic guide and screening remain unchanged",()=>{expect(compileSupportGraphicIR({family:"GUIDE"},{tangent:[1,0,0]}).primitives).toHaveLength(2);expect(hasUnresolvedPtsScreening(parseUxmlToPipingNetwork(xml(fixture())).network)).toBe(true);});
});
