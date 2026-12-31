import {
  dot3,installPiping,minus,plus,pipeFrame,times,unit3,updateInstalledHosts,
  type PipingNetworkSpec as Net,type PipingNodeSpec as Node,type Vec3
} from "@g3d/core-contracts";
import {route,splitSpan,type RouteSection} from "./modelCommands";
import {canvasSourceProtected} from "./pipingCanvasActions";

export type Recipe=NonNullable<Net["routeTemplates"]>[number];
const directions:Record<string,Vec3>={"+X":[1,0,0],"-X":[-1,0,0],"+Y":[0,1,0],"-Y":[0,-1,0],"+Z":[0,0,1],"-Z":[0,0,-1]};
function axis(s:string){
 if(Object.hasOwn(directions,s))return directions[s];
 if(!s.startsWith("="))throw Error("Use signed X, Y, Z or =x:y:z");
 const a=s.slice(1).split(":").map(value);
 if(a.length!==3)throw Error("Supply three direction components");
 return unit3(a as Vec3);
}
function value(s:string){
 if(!s?.trim()||!Number.isFinite(+s)||!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s))throw Error("Invalid number · "+s);
 return +s;
}
type Restraint={type:"anchor"}|{type:"guide";up:Vec3;rest:number;gap:number;k:number};
export function restraint(text:string):Restraint {
 if(text==="A")return {type:"anchor"};
 const [kind,up,r,g,k,...rest]=text.split(":");
 if(kind!=="G"||rest.length||value(r)<0||value(g)<0||value(k)<=0)throw Error("Use A or G:+Y:rest gap:guide gap:stiffness");
 return {type:"guide",up:axis(up),rest:+r,gap:+g,k:+k};
}
function near(a:Vec3,b:Vec3){return Math.hypot(...minus(a,b))<1e-7}
function shifted(point:Vec3,from:Vec3,to:Vec3){return plus(point,minus(to,from))}

/** Distances are from the installed start face, not the centreline intersection. */
export function placeSupport(net:Net,span:string,at:number,law:Restraint,source:string){
 const l=installPiping(net),s=net.segments.find(e=>e.id===span),line=l.spans.get(span);
 if(!s||!line||canvasSourceProtected(net)||!source.trim())throw Error("Choose an authored host and support reference");
 if(!(at>0&&at<line.length))throw Error("Use a station inside the clear pipe length · "+line.length+" m");
 const point=plus(line.a,times(unit3(minus(line.b,line.a)),at));
 if([...l.centers.values()].some(p=>near(p,point)))throw Error("Coincident station. Choose the existing port.");
 const a=net.nodes.find(n=>n.id===s.startNodeId)!;
 const distance=dot3(minus(point,l.centers.get(a.id)!),unit3(minus(line.b,line.a)));
 const {net:cut,id}=splitSpan(net,span,distance);
 const node:Node=cut.nodes.at(-1)!;
 const attrs={stationM:at,installedPointM:point,reference:source};
 const restId=id+"_rest";
 if(law.type==="guide")pipeFrame(minus(line.b,line.a),law.up);
 node.kind=law.type;
 node.supports=law.type==="anchor"?[{id:id+"_anchor",family:"ANCHOR",tag:node.label,sourceAttrs:attrs}]:[
  {id:restId,hostSegmentId:span,family:"REST",gapMm:law.rest,sourceAttrs:attrs},
  {id:id+"_guide",hostSegmentId:span,family:"GUIDE",gapMm:law.gap,sourceAttrs:attrs,
   localGuide:{up:law.up,stiffnessNmm:law.k,restId}}
 ];
 const result=updateInstalledHosts(cut),actual=installPiping(result).centers.get(id);
 if(!actual||!near(point,actual))throw Error("Check the support location after fitting offsets");
 return {net:result,id,point};
}

export function supportRun(net:Net,id:string,l=installPiping(net)){
 const n=net.nodes.find(q=>q.id===id),ends=l.edges.get(id)??[];
 if(!n?.supports?.length||n.installed||ends.length!==2||n.sbc||n.thermowell||n.deadLeg||n.acousticSource||
    canvasSourceProtected(net))throw Error("Choose a supported intermediate port");
 const left=ends.find(s=>s.endNodeId===id),right=ends.find(s=>s.startNodeId===id);
 if(!left||!right||left.outerDiameterMm!==right.outerDiameterMm||left.wallThicknessMm!==right.wallThicknessMm)
   throw Error("Use two consecutive spans of the same section");
 const before=l.spans.get(left.id)!,after=l.spans.get(right.id)!;
 const along=unit3(minus(before.b,before.a));
 if(!near(along,unit3(minus(after.b,after.a))))throw Error("Support must lie on a straight run");
 return {n,along,origin:before.a,station:before.length,length:before.length+after.length};
}
export function moveSupport(net:Net,id:string,station:number){
 const {n,origin,along,length,station:old}=supportRun(net,id);
 if(!(station>0&&station<length))throw Error("Station outside clear run");
 const previous=plus(origin,times(along,old)),point=plus(origin,times(along,station));
 for(const [k,p] of installPiping(net).centers)if(k!==id&&near(point,p))throw Error("Coincident station");
 const next={...n,positionM:shifted(n.positionM,previous,point),supports:n.supports!.map(r=>{
   const history=r.sourceAttrs?.stationHistory;
   return {...r,sourceAttrs:{...r.sourceAttrs,stationM:station,installedPointM:point,
     stationHistory:[...(Array.isArray(history)?history:[]),{fromM:old,toM:station,previous,point}]}};
 })};
 return updateInstalledHosts({...net,nodes:net.nodes.map(q=>q.id===id?next:q)});
}

export function makeRecipe(name:string,reference:string,command:string,section?:RouteSection):Recipe{
 if(!name.trim()||!reference.trim()||!command.trim()||!section)throw Error("Enter a name, reference, route and pipe section");
 return {name:name.trim(),reference:reference.trim(),command:command.trim(),section:{...section}};
}
export function routeAssembly(net:Net,start:string,r:Recipe){
 let next=net,end=start,d:Vec3|undefined,last:Vec3|undefined,span="",count=0;
 const stations:{span:string;station:number;law:Restraint}[]=[];
 let section=r.section;
 const branches:{parent:string;delta:Vec3;section:RouteSection}[]=[];
 if(!section?.npsLabel?.trim()||!section.schedule?.trim()||
    !["gas","liquid","two_phase"].includes(section.fluidPhase)||
    !["stiff","medium_stiff","medium","flexible"].includes(section.supportClass)||
    section.fluidDensityKgM3<=0||section.speedOfSoundMs<=0||
    (section.fluidViscosityPaS!==undefined&&(!Number.isFinite(section.fluidViscosityPaS)||section.fluidViscosityPaS<=0))||
    !(section.outerDiameterMm>2*section.wallThicknessMm&&section.wallThicknessMm>0)||
    ![section.outerDiameterMm,section.wallThicknessMm,section.operatingPressurePa,section.fluidDensityKgM3,
      section.fluidVelocityMs,section.speedOfSoundMs].every(Number.isFinite)||!r.reference?.trim())throw Error("Review template section and source");
 const replace=(node:Node)=>{next={...next,nodes:next.nodes.map(n=>n.id===node.id?node:n)};};
 const tokens=r.command.trim().split(/\s+/);
 for(const t of tokens){
   if(t.startsWith("!")){
     const [type,at,...args]=t.slice(1).split(":");
     if(!span||stations.some(s=>s.span===span))throw Error("Use one station after each pipe length. Split long runs with additional lengths.");
     stations.push({span,station:value(at),law:restraint([type,...args].join(":"))});continue;
   }
   if(t.startsWith("B:")||t.startsWith("D:")){
     const tee=t.startsWith("B:"),args=t.slice(2).split(":");
     const node=next.nodes.at(-1)!;
     if(!span||!d||node.installed||args.length!==(tee?10:7))throw Error("Check branch or reducer fields and preceding length");
     const sizeMm=value(args.shift()!);
     const branchMm=tee?value(args.shift()!):undefined;
     const along=tee?axis(args.shift()!):undefined;
     const length=tee?value(args.shift()!):0;
     const [od,wall,kg,x,y,z]=args.map(value);
     if(sizeMm<=0||od<=2*wall||wall<=0||kg<0||od>section.outerDiameterMm||
       (!tee&&od===section.outerDiameterMm))throw Error("Review fitting length, outlet section and inclusive mass");
     const part={...section,npsLabel:"OD "+od+" mm",schedule:"Manual",sectionSource:r.reference,
       outerDiameterMm:od,wallThicknessMm:wall};
     if(along){
       if(!(branchMm!>0&&length>branchMm!/1000)||Math.abs(dot3(along,d))>1e-8)
         throw Error("Use a perpendicular branch longer than its positive takeout");
       branches.push({parent:end,delta:times(along,length),section:part});
     }else section=part;
     const kind=tee?"tee":"reducer";
     replace({...node,kind,installed:{kind,sizeMm,branchMm,reference:r.reference}});
     const fields={...next.assemblyInputs,["source:"+end]:r.reference};
     [kg,x,y,z].forEach((v,i)=>fields[end+":"+i]=String(v));
     next={...next,assemblyInputs:fields};continue;
   }
   if(t.startsWith("V:")||t.startsWith("F:")){
     const [sizeMm,bodyOdMm,kg,x,y,z,...extra]=t.slice(2).split(":").map(value);
     const node=next.nodes.at(-1)!;
     if(!span||node.installed||!d||extra.length||z===undefined||kg<0||sizeMm<=0||bodyOdMm<section.outerDiameterMm)
       throw Error("Supply an inline fitting after a length, with length, OD, inclusive kg and three CG offsets");
     const kind=t[0]==="V"?"valve":"flange";
     replace({...node,kind,installed:{kind,sizeMm,bodyOdMm,reference:r.reference}});
     const fields={...next.assemblyInputs,["source:"+end]:r.reference};
     [kg,x,y,z].forEach((v,i)=>fields[end+":"+i]=String(v));
     next={...next,assemblyInputs:fields};continue;
   }
   if(t.startsWith("R:")){
     const sizeMm=value(t.slice(2)),node=next.nodes.at(-1)!;
     if(!span||node.installed||sizeMm<=section.outerDiameterMm/2)throw Error("Choose an elbow radius larger than the pipe radius at a turn");
     replace({...node,kind:"elbow",installed:{kind:"elbow",sizeMm,reference:r.reference}});continue;
   }
   if(/^[+=-]/.test(t)){
     if(d&&!span)throw Error("Missing length");
     d=axis(t);span="";continue;
   }
   if(!d||value(t)<=0)throw Error("Enter a direction and positive lengths in metres");
   const prev=next.nodes.at(-1);
   if(last&&prev&&(!near(last,d)!==(prev.kind==="elbow")))throw Error("Add R:mm only at each change of direction");
   const added=route(next,end,times(d,+t),section);
   next=added.net;end=added.id;span=next.segments.at(-1)!.id;last=d;count++;
 }
 if(!span||next.nodes.at(-1)?.installed)throw Error("Finish the assembly with a straight pipe");
 for(const b of branches)next=route(next,b.parent,b.delta,b.section).net;
 const positions:Vec3[]=[];
 for(const s of stations){
   const placed=placeSupport(next,s.span,s.station,s.law,r.reference);
   next=placed.net;positions.push(placed.point);
 }
 const layout=installPiping(next);
 return {net:next,id:end,positions,count,issues:layout.issues,point:layout.centers.get(end)!};
}
