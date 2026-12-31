import {appliedActions} from "./portActions";import {addPoint} from "./thrust";
import {catalogState} from "./reviewCatalog";
import {applyThrust,pressureReceipt} from "./thrust";
import {sourceRecords} from "./assemblySources";
import {projectLoads} from "./lineLoads";
import {cross3,minus,pipeFrame,plus,times,type InstalledLayout,type NonlinearPipeStressSpec as Deck,
  type PipingNetworkSpec as Net,type Vec3 as V} from "@g3d/core-contracts";

export const properties={
 young:["E · GPa",192.4],nu:["Poisson ratio",.3],alpha:["Expansion · µm/m/K",12.8],
 metal:["Metal · kg/m³",7850],contents:["Contents · kg/m³",18],lagging:["Lagging · kg/m",4],
 temperature:["ΔT · K",110],allowable:["Sc = Sh · MPa",138],rest:["Rest · N/mm",100000],
 friction:["Rest friction μ",0],fx:["OCC Fx · N",0],fy:["OCC Fy · N",0],fz:["OCC Fz · N",0],
 flexIn:["Bend k in",1],flexOut:["Bend k out",1],torsion:["Bend k torsion",1],
 sifIn:["SIF in",1],sifOut:["SIF out",1]
} as const;
export const offsets=["Mass kg","CG X mm","CG Y mm","CG Z mm"];
export function initial(net:Net):Record<string,string>{
 const values:Record<string,string>=Object.fromEntries(Object.entries(properties).map(([k,v])=>[k,String(v[1])]));
 for(const n of net.nodes)if(n.installed&&n.kind!=="elbow")
   offsets.forEach((_,i)=>values[n.id+":"+i]=i?"0":"");
 return {...values,thrust:"off",gauge:"",grade:"",tempC:net.lineClass?.tempC?.toString()??"",load:"",basis:"",loaded:"",patches:"",ua:"0",ub:"0",...net.assemblyInputs};
}
export function section(e:Deck["elements"][number],rho:number){
 const D=e.outerDiameterMm/1000,d=D-2*e.wallThicknessMm/1000;
 const A=Math.PI*(D-d)*(D+d)/4,I=A*(D*D+d*d)/16;
 const mass=A*rho+Math.PI*d*d*e.fluidDensityKgM3/4+(e.insulationMassKgM??0);
 return {areaM2:A,inertiaM4:I,modulusM3:2*I/D,massKgM:mass,gravityNYperM:-mass*9.80665};
}
export function assembly(net:Net,l:InstalledLayout,v:Record<string,string>){
 if(l.issues.length)throw Error(l.issues[0].message);
 if(net.structuralSource||net.uxmlMeta)throw Error("Keep the original source review for imported structural records.");
 const number=(key:string)=>{
   if(!v[key]?.trim()||!Number.isFinite(Number(v[key])))throw Error("Supply "+key);
   return Number(v[key]);
 };
 const catalog=catalogState(net,l,v);
 if(catalog==="stale")throw Error("Catalog binding changed. Review as manual inputs or reload the matching revision.");
 const sources={...sourceRecords(net,l,v),catalog,revision:catalog==="linked"?v.reviewRevision:undefined};
 const mat="youngsModulusPa" in sources.material?sources.material:undefined;
 if(mat)v={...v,young:String(mat.youngsModulusPa/1e9),nu:String(mat.poissonsRatio),metal:String(mat.metalDensityKgM3),
    alpha:String(mat.thermalAlphaPerK*1e6),allowable:String(mat.allowableScPa/1e6)};
 const p=Object.fromEntries(Object.keys(properties).map(k=>[k,number(k)])) as Record<keyof typeof properties,number>;
 if([p.metal,p.young,p.allowable,p.rest,p.flexIn,p.flexOut,p.torsion,p.sifIn,p.sifOut].some(x=>x<=0)||
   Math.min(p.contents,p.lagging,p.friction)<0||p.nu<=-1||p.nu>=.5)throw Error("Check material, mass, bend and support properties.");
 if(!v.basis?.trim())throw Error("Identify the load and mass basis.");
 const nodeIds:string[]=[],supportRecordIds:string[]=[],index=new Map<string,number>();
 const deck:Deck={name:net.name,nodesM:[],elements:[],supports:[],rigidBodies:[],
   reviewedSource:{networkId:net.id,nodeIds,supportRecordIds},youngsModulusPa:p.young*1e9,poissonsRatio:p.nu,
   metalDensityKgM3:p.metal,thermalAlphaPerK:p.alpha*1e-6,allowableScPa:p.allowable*1e6,allowableShPa:mat?.allowableShPa??p.allowable*1e6};
 const add=(id:string,pos:V)=>{
   if(index.has(id))throw Error("Repeated port "+id);
   index.set(id,nodeIds.push(id)-1);return deck.nodesM.push(pos)-1;
 };
 const loads={pressurePa:0,deltaTempC:p.temperature,fluidDensityKgM3:p.contents,insulationMassKgM:p.lagging};
 const face=(id:string,s:string)=>l.bodies.has(id)?id+"::"+s:id;
 const bodies=[];
 for(const n of net.nodes){
   const b=l.bodies.get(n.id);
   if(n.sbc||n.thermowell||n.acousticSource||n.kind==="sbc"||n.kind==="psv")
     throw Error(n.label+" needs a separate attachment or load review.");
   if(!b){
     if(n.installed||!["free","anchor","guide","dead_leg"].includes(n.kind))throw Error("Dimension "+n.label+" first.");
     add(n.id,l.centers.get(n.id)!);continue;
   }
   if(n.supports?.length)throw Error("Locate "+n.label+" restraints on an explicit pipe port.");
   const ports=b.ports.map(f=>add(face(n.id,f.span),f.point));
   const ref=n.installed!.reference;
   if(b.kind==="elbow"){
     const a=b.ports[0];
     deck.elements.push({...loads,id:n.id,startNode:ports[0],endNode:ports[1],fittingKind:"welding_elbow",
       outerDiameterMm:a.odMm,wallThicknessMm:a.wallMm,bendRadiusM:b.radiusMm!/1000,
       physicalArc:{centerM:b.center,normal:b.normal!,sweepRad:b.sweep!,inPlaneFlexibility:p.flexIn,
         outOfPlaneFlexibility:p.flexOut,torsionFlexibility:p.torsion,sifInPlane:p.sifIn,sifOutOfPlane:p.sifOut}});
     bodies.push({...b,ref,links:[n.id]});continue;
   }
   const [mass,...cg]=offsets.map((_,i)=>number(n.id+":"+i));
   if(mass<0)throw Error(n.label+" mass must be nonnegative.");
   const cogM=plus(b.center,times(cg as V,.001));
   const hub=b.kind==="tee"?add(n.id,b.center):ports[0];
   const links=(b.kind==="tee"?ports:ports.slice(1)).map((endNode,i)=>{
     const id=n.id+"::link"+(i+1);
     deck.rigidBodies!.push({id,startNode:hub,endNode,massKg:i===0?mass:0,cogM,
       zeroThermalStrainReviewed:true,evidenceRef:ref+" / "+(v["source:"+n.id]?.trim()||v.basis)});
     return id;
   });
   bodies.push({...b,ref,links,massKg:mass,cogM});
 }
 for(const s of net.segments){
   deck.elements.push({...loads,id:s.id,fittingKind:"straight",startNode:index.get(face(s.startNodeId,s.id))!,
     endNode:index.get(face(s.endNodeId,s.id))!,outerDiameterMm:s.outerDiameterMm,wallThicknessMm:s.wallThicknessMm});
 }
 const seen=new Set<string>();
 for(const n of net.nodes){
   const records=n.supports??[],nodeIndex=index.get(n.id)!;
   if((n.kind==="anchor"&&!records.some(r=>r.family==="ANCHOR"))||(n.kind==="guide"&&!records.some(r=>r.localGuide)))
     throw Error("Resolve missing restraint at "+n.label);
   for(const s of records){
     if(!["REST","GUIDE","ANCHOR"].includes(s.family))throw Error("Review unsupported law "+s.id);
     if(s.family==="REST"&&(!Number.isFinite(s.gapMm??0)||(s.gapMm??0)<0))throw Error("Review rest clearance at "+s.id);
     if(!s.id||seen.has(s.id))throw Error("Duplicate or missing support ID");
     seen.add(s.id);supportRecordIds.push(s.id);
     if(s.family==="ANCHOR"){deck.supports.push({kind:"anchor",nodeIndex});continue;}
     const pair=records.filter(t=>t.family==="GUIDE"&&t.localGuide&&(s.family==="REST"?t.localGuide.restId===s.id:t.id===s.id));
     const g=pair[0],h=g?.localGuide,span=l.spans.get(s.hostSegmentId!);
     if(records.filter(r=>r.family==="REST"&&r.id===h?.restId).length!==1||pair.length!==1||!h||!span||g.hostSegmentId!==s.hostSegmentId||!l.edges.get(n.id)?.some(e=>e.id===s.hostSegmentId)||
        !records.some(r=>r.id===h.restId&&r.family==="REST")||!(h.stiffnessNmm>0)||!(g.gapMm!>=0))
       throw Error("Check host, gap and restraint pair at "+n.label);
     const {vertical,lateral}=pipeFrame(minus(span.b,span.a),h.up);
     if(s.family==="REST"&&Math.hypot(...minus(vertical,[0,1,0]))>1e-8){
       if(p.friction!==0&&v.servicePath!=="history")throw Error("Only global +Y rests support friction. Review μ at "+n.label);
       deck.supports.push({kind:"limit_stop",nodeIndex,direction:times(vertical,-1),posGapM:(s.gapMm??0)/1000,stiffnessNm:p.rest*1000});
       continue;
     }
     if(s.family==="REST")deck.supports.push({kind:"rest_y",nodeIndex,gapM:(s.gapMm??0)/1000,stiffnessNm:p.rest*1000,frictionMu:p.friction});
     else deck.supports.push({kind:"guide_gap",direction:lateral,nodeIndex,gapM:g.gapMm!/1000,stiffnessNm:h.stiffnessNmm*1000});
   }
 }
 if(!v.load||!index.has(v.load)||l.bodies.has(v.load))throw Error("Select the OCC load port.");
 deck.occasionalForces=[{nodeIndex:index.get(v.load)!,forceN:[p.fx,p.fy,p.fz]}];
 let transfer;
 if(v.patches?.trim()){
   const s=net.segments.find(a=>a.id===v.loaded);
   if(!s)throw Error("Select a span for the patch forces.");
   const e=deck.elements.find(a=>a.id===s.id)!;
   transfer=projectLoads(v.patches,l.spans.get(s.id)!.length,number("ua")*.001,number("ub")*.001);
   for(const [nodeIndex,y] of [[e.startNode,transfer.leftN],[e.endNode,transfer.rightN]]){
     const current=deck.occasionalForces.find(a=>a.nodeIndex===nodeIndex);
     if(current)current.forceN[1]+=y;
     else deck.occasionalForces.push({nodeIndex,forceN:[0,y,0]});
   }
 }
 const members=deck.elements.map(e=>{
   const a=deck.nodesM[e.startNode],b=deck.nodesM[e.endNode],arc=e.physicalArc;
   const lengthM=arc?arc.sweepRad*e.bendRadiusM!:Math.hypot(...minus(a,b));
   const r=arc&&minus(a,arc.centerM);
   const centroidM=arc&&r?plus(arc.centerM,times(plus(times(r,Math.sin(arc.sweepRad)),
     times(cross3(arc.normal,r),1-Math.cos(arc.sweepRad))),1/arc.sweepRad)):times(plus(a,b),.5);
   return {id:e.id,lengthM,centroidM,...section(e,p.metal)};
 });
 const baseline=deck.occasionalForces.map(f=>({...f}));
 const thrust=applyThrust(net,l,deck,v);
 const pressure=thrust&&pressureReceipt(deck,thrust.faces,baseline);
 const actions=appliedActions(l,v,deck,thrust?.pressurePa);
 for(const f of actions?.loads??[])addPoint(deck,f.nodeIndex,f.forceN);
 return {deck,bodies,members,transfer,sources,thrust,pressure,actions,inputs:v,
   scope:(thrust?"OCC axial thrust only":"Zero gauge pressure")+", no pressure stress or Poisson strain, rigid links with no thermal strain, bare terminal, no code qualification",
   processPa:net.segments.map(s=>({id:s.id,pressure:s.operatingPressurePa}))};
}
