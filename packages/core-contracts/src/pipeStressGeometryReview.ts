import type { Vec3 } from "./math3d";
import type { PipingStructuralSource, RawPipeSourceRecord } from "./pipeStressSourceEvidence";
export interface SourceArcGeometry {
  componentId:string; sourceAnchorIds:[string,string,string];
  startM:Vec3; cornerM:Vec3; endM:Vec3; centerM:Vec3;
  radiusM:number; angleRad:number; arcLengthM:number;
  previousComponentId:string; nextComponentId:string; previousTrimM:number; nextTrimM:number;
}
export interface SourceGeometryIssue { componentId:string; reason:string }
const rec=(x:unknown):RawPipeSourceRecord=>x&&typeof x==="object"&&!Array.isArray(x)?x as RawPipeSourceRecord:{};
const str=(x:unknown)=>typeof x==="string"?x:"";
const num=(x:unknown)=>typeof x==="number"&&Number.isFinite(x)?x:typeof x==="string"&&x.trim()&&Number.isFinite(Number(x))?Number(x):undefined;
const sub=(a:Vec3,b:Vec3):Vec3=>a.map((v,i)=>v-b[i]) as Vec3;
const add=(a:Vec3,b:Vec3):Vec3=>a.map((v,i)=>v+b[i]) as Vec3;
const scale=(a:Vec3,k:number):Vec3=>a.map(v=>v*k) as Vec3;
const norm=(x:Vec3)=>Math.hypot(...x);
const unit=(v:Vec3)=>scale(v,1/norm(v));
const dot=(a:Vec3,b:Vec3)=>a.reduce((x,v,i)=>x+v*b[i],0);
const near=(a:Vec3,b:Vec3)=>norm(sub(a,b))<1e-8;

/** Geometry-only reconciliation of explicit tangent/corner anchors to named route pipes.
 * No structural stiffness or code qualification is inferred from a graphic elbow.
 */
export function reviewSourceArcs(source:PipingStructuralSource):{arcs:SourceArcGeometry[];issues:SourceGeometryIssue[]} {
  const arcs:SourceArcGeometry[]=[],issues:SourceGeometryIssue[]=[];
  const coordinateUnit=String(source.units.coordinates??"").toUpperCase();
  const scaleM:Record<string,number>={MM:.001,CM:.01,M:1,IN:.0254};
  const k=scaleM[coordinateUnit],anchors=new Map(source.anchors.map(a=>[str(a.id),a]));
  const point=(id:string):Vec3|null=>{
    const p=rec(anchors.get(id)?.point),xyz=[num(p.x),num(p.y),num(p.z)];
    if(k===undefined||xyz.some(v=>v===undefined))return null;
    const [x,y,z]=(xyz as Vec3).map(v=>v*k);
    return source.axes.storedUp==="+Z"?[x,z,-y]:source.axes.storedUp==="+Y"?[x,y,z]:null;
  };
  const roles=(c:RawPipeSourceRecord,name:string)=>(Array.isArray(c.anchorIds)?c.anchorIds:[]).map(str).filter(id=>anchors.get(id)?.role===name);
  const role=(c:RawPipeSourceRecord,name:string)=>{const ids=roles(c,name);return ids.length===1?ids[0]:null;};
  const type=(c:RawPipeSourceRecord)=>str(c.normalizedType||c.type).toUpperCase();
  const trimByPipe=new Map<string,{length:number;trim:number;arcs:Set<string>}>();
  const sourcePipes=new Map<string,RawPipeSourceRecord[]>(),ciiAtStart=new Map<string,RawPipeSourceRecord[]>(),ciiAtEnd=new Map<string,RawPipeSourceRecord[]>();
  const station=(a:string|null)=>a?str(rec(anchors.get(a)?.meta).ciiStationId):"";
  const append=(m:Map<string,RawPipeSourceRecord[]>,key:string,c:RawPipeSourceRecord)=>{if(key){const v=m.get(key)??[];v.push(c);m.set(key,v);}};
  for(const c of source.components.filter(c=>type(c)==="PIPE")){const a=rec(c.rawAttributes),key=JSON.stringify([a.ROUTE_ID,a.SEGMENT_ID]);const q=sourcePipes.get(key)??[];q.push(c);sourcePipes.set(key,q);if(a.SOURCE==="cii-to-uxml"){append(ciiAtStart,station(role(c,"EP1")),c);append(ciiAtEnd,station(role(c,"EP2")),c);}}
  for(const c of source.components.filter(c=>type(c)==="ELBOW"||type(c)==="BEND")){
    const id=str(c.id),a=rec(c.rawAttributes),fail=(reason:string)=>issues.push({componentId:id,reason});
    const p1=role(c,"EP1"),pc=role(c,"CP"),p2=role(c,"EP2"),r=num(a["BEND-RADIUS-MM"]),deg=num(a.ANGLE);
    if(!p1||!pc||!p2||r===undefined||r<=0||deg===undefined||deg<=0||deg>=180){fail("Explicit EP1/CP/EP2, positive radius and bend angle required.");continue;}
    const start=point(p1),corner=point(pc),end=point(p2);
    if(!start||!corner||!end){fail("Source coordinate unit or axis not supported.");continue;}
    const route=str(a.ROUTE_ID),prevId=str(a.PREV_SEGMENT_ID),nextId=str(a.NEXT_SEGMENT_ID);
    const findPipe=(sid:string)=>route&&sid?sourcePipes.get(JSON.stringify([route,sid]))??[]:[];
    const cii=a.SOURCE==="cii-to-uxml"&&a["CII-ELEMENT-TYPE"]==="BEND",ciiStation=station(pc);
    const previous=cii&&ciiStation&&String(a["CII-TO-NODE"])===ciiStation?(ciiAtEnd.get(ciiStation)??[]).filter(p=>near(point(role(p,"EP2")??"")??[Infinity,0,0],corner)&&String(rec(p.rawAttributes)["CII-FROM-NODE"])===String(a["CII-FROM-NODE"])):findPipe(prevId);
    const next=cii&&ciiStation&&String(a["CII-TO-NODE"])===ciiStation?(ciiAtStart.get(ciiStation)??[]).filter(p=>near(point(role(p,"EP1")??"")??[Infinity,0,0],corner)):findPipe(nextId);
    if(previous.length!==1||next.length!==1||previous[0]===next[0]){fail(cii?"Original CII bend station has missing or ambiguous adjacent source pipe IDs.":"Named previous/next route pipes are missing or ambiguous.");continue;}
    const prevStart=role(previous[0],"EP1"),prevEnd=role(previous[0],"EP2"),nextStart=role(next[0],"EP1"),nextEnd=role(next[0],"EP2");
    const a0=prevStart&&point(prevStart),a1=prevEnd&&point(prevEnd),b0=nextStart&&point(nextStart),b1=nextEnd&&point(nextEnd);
    if(!a0||!a1||!b0||!b1||!near(a1,corner)||!near(b0,corner)){fail("Named route endpoints do not meet the source corner.");continue;}
    const u=sub(a0,corner),v=sub(b1,corner),lu=norm(u),lv=norm(v);
    if(lu<1e-8||lv<1e-8){fail("Zero-length adjacent pipe.");continue;}
    const du=unit(u),dv=unit(v),phi=Math.acos(Math.max(-1,Math.min(1,dot(du,dv)))),theta=Math.PI-phi,radiusM=r/1000;
    const trim=radiusM*Math.tan(theta/2);
    if(!Number.isFinite(trim)||theta<=1e-8||Math.abs(theta*180/Math.PI-deg)>1e-6||trim>=lu||trim>=lv||
      !near(add(corner,scale(du,trim)),start)||!near(add(corner,scale(dv,trim)),end)){fail("Explicit tangent anchors disagree with source angle/radius or adjacent physical pipe.");continue;}
    const center=add(corner,scale(unit(add(du,dv)),radiusM/Math.sin(phi/2)));
    if(Math.abs(norm(sub(start,center))-radiusM)>1e-8||Math.abs(norm(sub(end,center))-radiusM)>1e-8){fail("Source arc center/radius mismatch.");continue;}
    const prevComp=str(previous[0].id),nextComp=str(next[0].id);
    for(const [pid,length] of [[prevComp,lu],[nextComp,lv]] as const){const t=trimByPipe.get(pid)??{length,trim:0,arcs:new Set<string>()};t.trim+=trim;t.arcs.add(id);trimByPipe.set(pid,t);}
    arcs.push({componentId:id,sourceAnchorIds:[p1,pc,p2],startM:start,cornerM:corner,endM:end,centerM:center,radiusM,angleRad:theta,arcLengthM:radiusM*theta,previousComponentId:prevComp,nextComponentId:nextComp,previousTrimM:trim,nextTrimM:trim});
  }
  const blocked=new Set<string>();
  for(const p of trimByPipe.values())if(p.trim>=p.length-1e-8)for(const id of p.arcs){blocked.add(id);issues.push({componentId:id,reason:"Adjacent elbow trims consume or overlap the same straight pipe."});}
  // Reject any support station located inside a proposed trimmed interval, rather than shifting it.
  const segById=new Map(source.segments.map(s=>[str(s.id),s]));
  for(const arc of arcs)for(const s of source.supports)for(const h of Array.isArray(s.hostCandidates)?s.hostCandidates:[]){
    const host=rec(h),seg=segById.get(str(host.segmentId)),stationMm=num(host.stationMm);
    if(!seg||stationMm===undefined)continue;
    const cid=str(seg.componentId);if(cid!==arc.previousComponentId&&cid!==arc.nextComponentId)continue;
    const p0=point(str(seg.startAnchorId)),p1=point(str(seg.endAnchorId));if(!p0||!p1)continue;
    const L=norm(sub(p1,p0)),st=stationMm/1000;
    if((cid===arc.previousComponentId&&st>L-arc.previousTrimM+1e-8)||(cid===arc.nextComponentId&&st<arc.nextTrimM-1e-8)){
      blocked.add(arc.componentId);issues.push({componentId:arc.componentId,reason:`Support ${str(s.componentId||s.id)} is within trimmed tangent interval; explicit bend station required.`});
    }
  }
  return {arcs:arcs.filter(a=>!blocked.has(a.componentId)),issues};
}

export interface SourceFittingGeometry {
  componentId:string; componentKind:string; geometryEvidence:string[];
  lengthsMm?:number[]; dryMassKg?:number;
  startOdMm?:number; startWallMm?:number; endOdMm?:number; endWallMm?:number;
  branchOdMm?:number; branchWallMm?:number;
  geometryIssues:string[]; mechanicsStatus:"HOLD";
}
/** Inventory physical fitting dimensions only; missing mass/COG or pressure/section law cannot become a rigid beam by inference. */
export function reviewSourceFittings(source:PipingStructuralSource):SourceFittingGeometry[]{
  const k:Record<string,number>={MM:1,CM:10,M:1000,IN:25.4},u=k[String(source.units.coordinates??"").toUpperCase()];
  const anchors=new Map(source.anchors.map(a=>[str(a.id),a])),ports=new Map(source.ports.map(p=>[str(p.id),p])),components=new Map(source.components.map(c=>[str(c.id),c]));
  const point=(id:string):Vec3|null=>{const a=rec(anchors.get(id)?.point),v=[num(a.x),num(a.y),num(a.z)];return u!==undefined&&v.every(x=>x!==undefined)?scale(v as Vec3,u):null;};
  const role=(c:RawPipeSourceRecord,name:string)=>{const ids=(Array.isArray(c.anchorIds)?c.anchorIds:[]).map(str).filter(id=>anchors.get(id)?.role===name);return ids.length===1?ids[0]:undefined;};
  const portsByAnchor=new Map<string,RawPipeSourceRecord[]>();
  for(const p of source.ports){const key=JSON.stringify([p.componentId,p.anchorId]);const a=portsByAnchor.get(key)??[];a.push(p);portsByAnchor.set(key,a);}
  const counterpart=(componentId:string,anchorId:string|undefined)=>{
    const candidates=portsByAnchor.get(JSON.stringify([componentId,anchorId]))??[];
    if(candidates.length!==1)return null;
    const p=candidates[0],q=ports.get(str(p.connectsTo));if(!q||q.connectsTo!==p.id)return null;
    const a=point(str(p.anchorId)),b=point(str(q.anchorId));if(!a||!b||!near(a,b))return null;
    return {p,q,component:components.get(str(q.componentId))};
  };
  const section=(c:RawPipeSourceRecord|undefined)=>{const d=rec(c?.derived),g=rec(d.engineeringGeometry),m=rec(d.dimensions);return {od:num(g.odMm??m.odMm),wall:num(g.wallThicknessMm??m.wallThicknessMm??m.wallMm)};};
  return source.components.filter(c=>["TEE","CROSS","REDUCER","FLANGE","GASKET","VALVE","OLET","RIGID"].includes(str(c.normalizedType||c.type).toUpperCase())).map(c=>{
    const id=str(c.id),kind=str(c.normalizedType||c.type).toUpperCase(),d=rec(c.derived),g=rec(d.engineeringGeometry),a=rec(c.rawAttributes),m=rec(d.dimensions);
    const out:SourceFittingGeometry={componentId:id,componentKind:kind,geometryEvidence:[],geometryIssues:[],mechanicsStatus:"HOLD"};
    const p1=role(c,"EP1"),p2=role(c,"EP2"),pc=role(c,"CP"),bp=role(c,"BP");
    const x=p1&&point(p1),y=p2&&point(p2),z=pc&&point(pc),b=bp&&point(bp);
    if(x&&y)out.lengthsMm=[norm(sub(y,x))];else out.geometryIssues.push("Exact physical EP1/EP2 missing.");
    if(kind==="TEE"||kind==="CROSS"){
      if(x&&y&&z&&b){out.lengthsMm=[norm(sub(x,z)),norm(sub(y,z)),norm(sub(b,z))];out.geometryEvidence.push("Source EP1/CP/EP2/BP legs.");}else out.geometryIssues.push("Complete branch ports/center missing.");
      const s=section(c);out.startOdMm=s.od;out.startWallMm=s.wall;out.branchOdMm=num(g.branchOdMm);out.branchWallMm=num(g.branchWallThicknessMm);
      if(!out.startOdMm||!out.startWallMm||!out.branchOdMm||!out.branchWallMm)out.geometryIssues.push("Run or branch annulus missing.");
    }else if(kind==="REDUCER"){
      const prev=counterpart(id,p1),next=counterpart(id,p2),q=section(prev?.component),w=section(next?.component);
      out.startOdMm=q.od;out.startWallMm=q.wall;out.endOdMm=num(g.reducerSmallOdMm);out.endWallMm=num(g.reducerSmallWallThicknessMm);
      if(!prev||!next||!q.od||!q.wall||!out.endOdMm||!out.endWallMm)out.geometryIssues.push("Missing reciprocal source port or complete annulus.");
      else{out.geometryEvidence.push("Large annulus from explicit reciprocal source pipe; small annulus from reducer source.");if(w.od!==out.endOdMm||w.wall!==out.endWallMm)out.geometryIssues.push("Reducer small annulus differs from reciprocal adjacent pipe.");}
      if(next&&next.p.bore!==next.q.bore)out.geometryIssues.push("Reducer downstream port nominal bore differs from reciprocal source port; review explicitly.");
    }else if(kind==="OLET"){
      const host=rec(d.engineeringOutletHost),hs=point(str(host.hostStartAnchorId)),he=point(str(host.hostEndAnchorId)),root=point(str(host.rootAnchorId));
      const station=num(host.stationMm),frac=num(host.fraction),center=rec(host.centerlinePointMm),cp=[num(center.x),num(center.y),num(center.z)];
      if(hs&&he&&root&&station!==undefined&&frac!==undefined&&cp.every(n=>n!==undefined)&&host.confidence==="EXPLICIT_ENGINEERING"){
        const calc=add(hs,scale(sub(he,hs),frac));const cpt=cp as Vec3;
        if(near(calc,cpt)&&Math.abs(norm(sub(calc,hs))-station)<1e-6){out.geometryEvidence.push("Exact explicit midspan host station/centerline and radial root.");out.lengthsMm=[norm(sub(root,cpt)),...(out.lengthsMm??[])];}else out.geometryIssues.push("Host station/centerline evidence inconsistent.");
      }else out.geometryIssues.push("Missing explicit host station and radial root.");
      out.branchOdMm=num(g.odMm);out.branchWallMm=num(g.wallThicknessMm);
    }else{
      out.dryMassKg=num(a["DRY-MASS-KG"]??a.dryMassKg??m.weightKg);
      if(out.dryMassKg===undefined||out.dryMassKg<0)out.geometryIssues.push("Explicit dry body mass missing.");else out.geometryEvidence.push("Source dry mass, not a uniform thick-wall pipe surrogate.");
      if(a["COG-X-MM"]==null||a["COG-Y-MM"]==null||a["COG-Z-MM"]==null)out.geometryIssues.push("Explicit COG/inertia and rigid/flexible physical law not available.");
    }
    return out;
  });
}
