import type { PipingNetworkSpec, PipingNodeKind, PipingNodeSpec, PipingSegmentSpec, PipingComponentClass, UxmlDiagnostic, Vec3 } from "@g3d/core-contracts";
import { ASME_PIPE_SCHEDULES } from "./pipeSchedules";

const heads=new Set(["PIPE","ELBOW","BEND","TEE","TEE-SET-ON","CROSS","REDUCER-CONCENTRIC","REDUCER-ECCENTRIC","VALVE","FLANGE","SUPPORT","OLET","INSTRUMENT"]);
const dnToNps:Record<number,string>={20:"0.75",25:"1",40:"1.5",50:"2",80:"3",100:"4",150:"6",200:"8",250:"10",300:"12",350:"14",400:"16",450:"18",500:"20",600:"24",750:"30",900:"36",1050:"42",1200:"48"};
const tolM=0.002;
type Point={pos:Vec3,bore?:number};
type Card={type:string,line:string,index:number,attrs:Map<string,string>,ends:Point[],branches:Point[],centre?:Point};
const dist=(a:Vec3,b:Vec3)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const kind=(h:string):PipingNodeKind=>h==="ELBOW"||h==="BEND"?"elbow":h==="TEE"||h==="TEE-SET-ON"||h==="OLET"||h==="CROSS"?"tee":h.startsWith("REDUCER")?"reducer":h==="VALVE"||h==="INSTRUMENT"?"valve":h==="FLANGE"?"flange":h==="SUPPORT"?"guide":"free";

/** Source-derived screening graph; preserve declared unit systems, branch
 * incidence and line ownership. Assumed properties and geometry limitations
 * are reported rather than treated as source-qualified engineering data. */
export function parsePcfToPipingNetwork(pcfText:string,name="Imported PCF Isometric"):PipingNetworkSpec {
  const diagnostics:UxmlDiagnostic[]=[];
  const warn=(code:string,message:string,recordId?:string)=>diagnostics.push({severity:"warning",code,message,recordId});
  const lines=pcfText.split(/\r?\n/);const unit=(key:string)=>lines.map(l=>l.trim()).find(l=>l.toUpperCase().startsWith(key+" "))?.split(/\s+/)[1]?.toUpperCase();
  const coordUnit=unit("UNITS-CO-ORDS"),boreUnit=unit("UNITS-BORE");
  if(coordUnit&&!["MM","INCH","INCHES"].includes(coordUnit))throw new Error("Unsupported PCF coordinate units.");
  if(boreUnit&&!["MM","INCH","INCHES"].includes(boreUnit))throw new Error("Unsupported PCF nominal bore units.");
  if(!coordUnit)warn("ASSUMED_PCF_COORD_UNITS","Missing UNITS-CO-ORDS; provisional millimetres, source confirmation required.");
  if(!boreUnit)warn("ASSUMED_PCF_BORE_UNITS","Missing UNITS-BORE; provisional nominal inches, source confirmation required.");
  const scale=coordUnit?.startsWith("INCH")?0.0254:0.001;
  const point=(text:string):Point|null=>{
    const p=text.trim().split(/\s+/),xyz=p.slice(1,4).map(Number);
    if(xyz.length!==3||xyz.some(v=>!Number.isFinite(v)))return null;
    const m=/^([+-]?\d+(?:\.\d+)?)(?:[A-Za-z]+)?$/.exec(p[4]??"");
    const n=m?Number(m[1]):undefined;
    return {pos:[xyz[0]*scale,xyz[2]*scale,-xyz[1]*scale],bore:n&&n>0?n:undefined};
  };
  const cards:Card[]=[];let current:Card|undefined,lineId="Unspecified pipeline",materialSection=false;
  const flush=()=>{if(current)cards.push(current);current=undefined;};
  for(const raw of lines){
    const t=raw.trim(),chunks=t.split(/\s+/),key=chunks[0]?.toUpperCase(),value=t.slice((chunks[0]??"").length).trim();
    if(!key)continue;
    if(key==="PIPELINE-REFERENCE"){flush();lineId=value||"Unspecified pipeline";continue;}
    if(key==="MATERIALS"){flush();materialSection=true;continue;}
    if(!materialSection&&heads.has(key)&&!/^\s/.test(raw)){flush();current={type:key,line:lineId,index:cards.length+1,attrs:new Map(),ends:[],branches:[]};continue;}
    if(!current||materialSection)continue;
    if(["END-POINT","CO-ORDS","BRANCH1-POINT","BRANCH2-POINT","CENTRE-POINT"].includes(key)){
      const q=point(t);if(!q){warn("INVALID_PCF_POINT",`Component ${current.index} has invalid ${key}.`);continue;}
      if(key==="CENTRE-POINT")current.centre=q;
      else if(key.startsWith("BRANCH"))current.branches.push(q);
      else current.ends.push(q);
    } else current.attrs.set(key,value);
  }
  flush();
  const nodes:PipingNodeSpec[]=[],segments:PipingSegmentSpec[]=[];
  const nodeLine=new Map<string,string>(),spanLine=new Map<string,string>();
  const cardId=(c:Card)=>c.attrs.get("UNIQUE-COMPONENT-IDENTIFIER")||`${c.line}:${c.type}:${c.index}`;
  function node(pos:Vec3,k:PipingNodeKind,line:string,label?:string):PipingNodeSpec {
    const matches=nodes.filter(n=>nodeLine.get(n.id)===line&&dist(n.positionM,pos)<tolM);
    if(matches.length===1){const n=matches[0];if(n.kind==="free"&&k!=="free")n.kind=k;return n;}
    if(matches.length>1)warn("AMBIGUOUS_PCF_NODE","Multiple near existing nodes; no implicit connection.",label);
    const n:PipingNodeSpec={id:`n_${nodes.length+1}`,label:label||`${k.toUpperCase()}-${nodes.length+1}`,positionM:[...pos],kind:k};
    nodes.push(n);nodeLine.set(n.id,line);return n;
  }
  function section(bore:number|undefined,c:Card){
    const nps=bore===undefined?undefined:boreUnit==="MM"?dnToNps[bore]:String(bore);
    const row=ASME_PIPE_SCHEDULES.find(r=>r.nps===nps),requested=(c.attrs.get("SCHEDULE")||"40").replace(/^SCH\s*/i,"").trim().toUpperCase();
    if(!row)warn("UNKNOWN_PCF_NOMINAL_BORE",`Source nominal bore ${bore??"missing"} ${boreUnit??"assumed INCH"} is not in the local catalogue; provisional dimensions only.`,cardId(c));
    const wallText=c.attrs.get("WALL-THICKNESS"),wall=wallText===undefined?undefined:Number(wallText)*scale*1000;
    const wallMm=wall!==undefined&&Number.isFinite(wall)&&wall>0?wall:row?.wallsMm[requested]??row?.wallsMm["40"]??row?.wallsMm["STD"]??7.11;
    if(wall===undefined||!Number.isFinite(wall)||wall<=0)warn("ASSUMED_PCF_WALL",`Wall not explicitly mapped; provisional catalogue ${requested} or fallback; confirm material/spec mapping.`,cardId(c));
    return {npsLabel:`${nps??"UNKNOWN"}"`,schedule:requested,outerDiameterMm:row?.odMm??(boreUnit==="MM"?(bore??150):(bore??6)*25.4),wallThicknessMm:wallMm};
  }
  function add(c:Card,a:PipingNodeSpec,b:PipingNodeSpec,bore:number|undefined,suffix:string) {
    if(a.id===b.id||dist(a.positionM,b.positionM)<1e-8)return;
    const sect=section(bore,c);const id=`seg_${segments.length+1}`;
    const skey=(c.attrs.get("SKEY")??"").toUpperCase(),componentClass:PipingComponentClass|undefined=c.type==="VALVE"?"VALVE":c.type==="FLANGE"?"FLANGE":c.type.startsWith("REDUCER")?"REDUCER":c.type==="OLET"&&suffix.startsWith("branch")?"OLET":c.type==="INSTRUMENT"?"RIGID":undefined;
    const endSection=componentClass==="REDUCER"&&c.ends[1]?.bore!==undefined?section(c.ends[1].bore,c):undefined;
    const nominalMm=(v:number|undefined)=>v===undefined?undefined:v*(boreUnit==="MM"?1:25.4);
    const graphic=componentClass?{rawType:[c.type,skey].filter(Boolean).join(" "),subtype:skey||undefined,isEccentric:componentClass==="REDUCER"?c.type==="REDUCER-ECCENTRIC":undefined,smallOdMm:endSection?Math.min(sect.outerDiameterMm,endSection.outerDiameterMm):undefined,startBoreMm:nominalMm(c.ends[0]?.bore),endBoreMm:nominalMm(c.ends[1]?.bore)}:undefined;
    segments.push({id,label:`${c.type} ${c.index} ${suffix}`,startNodeId:a.id,endNodeId:b.id,...sect,fluidPhase:"gas",fluidDensityKgM3:25,fluidVelocityMs:22,speedOfSoundMs:420,operatingPressurePa:3e6,supportClass:"medium",fitInputBasis:"provisional",...(componentClass?{componentClass,componentGraphic:graphic}:{})});
    spanLine.set(id,c.line);
  }
  const attachments:{card:Card,point:Point,node?:PipingNodeSpec}[]=[];
  for(const c of cards) {
    const k=kind(c.type),id=cardId(c),a=c.ends[0],b=c.ends[1];
    if(c.type==="SUPPORT"){const pos=a??c.centre;if(pos)attachments.push({card:c,point:pos});else warn("PCF_SUPPORT_UNRESOLVED","Support lacks coordinates.",id);continue;}
    if(["TEE","CROSS","TEE-SET-ON","OLET"].includes(c.type)){
      let centre=c.centre;
      if(!centre&&a&&b){centre={pos:a.pos.map((v,i)=>(v+b.pos[i])/2) as Vec3,bore:a.bore};warn("INFERRED_PCF_CENTRE","Junction has no explicit centre; midpoint is a screening approximation.",id);}
      if(!centre){warn("PCF_JUNCTION_UNRESOLVED","Missing junction centre; no geometry fabricated.",id);continue;}
      const j=node(centre.pos,"tee",c.line,id);j.weldType=c.type==="OLET"?"weldolet":"unreinforced_stub";
      if(a)add(c,node(a.pos,"free",c.line),j,a.bore,"run leg A");
      if(b)add(c,j,node(b.pos,"free",c.line),b.bore,"run leg B");
      if(!a&&!b)attachments.push({card:c,point:centre,node:j});
      for(const [i,br] of c.branches.entries()){const end=node(br.pos,"free",c.line);add(c,j,end,br.bore,`branch ${i+1}`);if(i===0){const sec=section(br.bore,c);j.branchOdMm=sec.outerDiameterMm;}}
      if(!c.branches.length)warn("PCF_JUNCTION_BRANCH_MISSING","Junction has no source branch port.",id);
      continue;
    }
    if(!a||!b){warn("PCF_COMPONENT_ENDPOINT_MISSING","Component has fewer than two endpoints; no span fabricated.",id);continue;}
    const start=node(a.pos,k==="valve"||k==="flange"?k:"free",c.line),end=node(b.pos,k==="reducer"||k==="flange"?k:"free",c.line);
    if(k==="elbow"){
      warn("VISUAL_CORNER_ONLY","Source elbow represented as a screening corner; curved geometry not reconstructed.",id);
      if(c.centre){const j=node(c.centre.pos,"elbow",c.line,id);add(c,start,j,a.bore,"inlet");add(c,j,end,b.bore,"outlet");}
      else{end.kind="elbow";add(c,start,end,a.bore,"chord");}
    }else{if(k==="reducer"&&a.bore!==b.bore)warn("PCF_REDUCER_PROJECTION","Reducer represented by constant-section screening span, not tapered physical geometry.",id);add(c,start,end,a.bore,"");}
  }
  // Bind a support or outlet only to an identified same-line physical span,
  // splitting at its actual projected station. An ambiguous or absent host
  // is explicitly held; no invented anchor or disconnected support node.
  function supportGraphic(n:PipingNodeSpec,c:Card,hostSegmentId?:string){
    if(c.type!=="SUPPORT")return;
    const key=(c.attrs.get("SUPPORT-TYPE")??c.attrs.get("SKEY")??"").trim().toUpperCase();
    const family=/^(ANCHOR|ANC)$/.test(key)?"ANCHOR":/^(REST|SHOE)$/.test(key)?"REST":/^(GUIDE|GUID)$/.test(key)?"GUIDE":/^(LINE_STOP|LINE-STOP|LIM)$/.test(key)?"LINE_STOP":"SINGLE_AXIS_WARNING";
    if(family==="ANCHOR")n.kind="anchor";
    const record={id:cardId(c),family,hostSegmentId,sourceAttrs:Object.fromEntries(c.attrs)};
    n.supports=[...(n.supports??[]),record];
    if(family==="SINGLE_AXIS_WARNING")warn("PCF_UNQUALIFIED_RESTRAINT_GRAPHIC","Missing or unsupported PCF restraint type; warning glyph only.",cardId(c));
  }
  for(const a of attachments){
    const existing=nodes.filter(n=>nodeLine.get(n.id)===a.card.line&&dist(n.positionM,a.point.pos)<tolM&&segments.some(s=>s.startNodeId===n.id||s.endNodeId===n.id));
    if(existing.length===1&&!a.node){const n=existing[0],inc=segments.filter(s=>s.startNodeId===n.id||s.endNodeId===n.id);if(n.kind==="free")n.kind="guide";else warn("PCF_SUPPORT_ON_FITTING","Support shares a fitting node; restraint type needs review.",cardId(a.card));supportGraphic(n,a.card,inc.length===1?inc[0].id:undefined);continue;}
    const matches=segments.flatMap(s=>{
      if(spanLine.get(s.id)!==a.card.line||a.node&&(s.startNodeId===a.node.id||s.endNodeId===a.node.id))return [];
      const n0=nodes.find(n=>n.id===s.startNodeId)!,n1=nodes.find(n=>n.id===s.endNodeId)!;
      const v=n1.positionM.map((x,i)=>x-n0.positionM[i]),w=a.point.pos.map((x,i)=>x-n0.positionM[i]);const vv=v.reduce((m,x)=>m+x*x,0),t=vv?w.reduce((m,x,i)=>m+x*v[i],0)/vv:0;
      const q=n0.positionM.map((x,i)=>x+t*v[i]) as Vec3;
      return t>1e-6&&t<1-1e-6&&dist(q,a.point.pos)<tolM?[{s,q}]:[];
    });
    if(matches.length!==1){warn("PCF_HOST_UNRESOLVED","No unique same-line host span at source station; attachment remains unqualified.",cardId(a.card));continue;}
    const {s,q}=matches[0],n=a.node??node(q,"guide",a.card.line,cardId(a.card)),end=s.endNodeId;
    supportGraphic(n,a.card,s.id);s.endNodeId=n.id;const splitId=`${s.id}:split:${n.id}`;segments.push({...s,id:splitId,startNodeId:n.id,endNodeId:end,label:s.label+" (split)"});spanLine.set(splitId,a.card.line);
  }
  if(!nodes.length||!segments.length)throw new Error("PCF contains no source-supported screening spans.");
  warn("ASSUMED_PCF_OPERATING_FLUID","PCF does not establish process density, velocity, pressure or acoustic speed; editable provisional screening properties, not engineering authority.");
  if(!nodes.some(n=>n.kind==="anchor"))warn("NO_SOURCE_ANCHOR","No explicit source anchor; no restraint was invented.");
  return {id:`pcf_${Date.now().toString(36)}`,name,description:`PCF screening projection (${nodes.length} nodes, ${segments.length} spans)`,nodes,segments,uxmlMeta:{schemaVersion:"ISOGEN-PCF",profile:"SCREENING_PROJECTION",modelId:name,purpose:"PCF projected topology (not CAD reconstruction)",axes:{version:"pcf/1",storedUp:"+Z",storedUnit:coordUnit??"assumed MM"},exportLocks:[],diagnostics,componentCount:cards.length,anchorCount:nodes.length,portCount:0,segmentCount:segments.length,supportCount:cards.filter(c=>c.type==="SUPPORT").length,visualElbowCount:diagnostics.filter(d=>d.code==="VISUAL_CORNER_ONLY").length,unresolvedSupportCount:diagnostics.filter(d=>d.code==="PCF_HOST_UNRESOLVED"||d.code==="PCF_SUPPORT_UNRESOLVED").length}};
}
