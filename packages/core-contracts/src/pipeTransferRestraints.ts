import type {PipingNetworkSpec,PipingNodeSpec} from "./pipingContracts";
import type {NonlinearPipeStressSpec,NonlinearPipeSupportSpec} from "./pipeStressContracts";
import type {Vec3} from "./math3d";
type Audit=NonNullable<NonNullable<NonlinearPipeStressSpec["sourceBasis"]>["restraints"]>[number];
const rec=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const num=(v:unknown):number|undefined=>typeof v==="number"&&Number.isFinite(v)?v:undefined;
function unit(v:Vec3):Vec3|undefined{const l=Math.hypot(...v);return l>1e-8?v.map(x=>x/l) as Vec3:undefined;}
function axis(raw:string,zUp:boolean):Vec3|undefined{
 const m=/^([+-]?)([XYZ])$/i.exec(raw);if(!m)return;
 const s=m[1]==="-"?-1:1;return m[2].toUpperCase()==="X"?[s,0,0]:m[2].toUpperCase()==="Y"?(zUp?[0,0,-s]:[0,s,0]):zUp?[0,s,0]:[0,0,s];
}
export function mapPipeSourceRestraints(network:PipingNetworkSpec,indices:Map<string,number>){
 const supports:NonlinearPipeSupportSpec[]=[],audit:Audit[]=[],warn:string[]=[];
 const nodes=new Map(network.nodes.map(n=>[n.id,n])),zUp=network.uxmlMeta?.axes.storedUp.toUpperCase()==="+Z";
 function tangent(n:PipingNodeSpec,hostId?:string):Vec3|undefined{
  const inc=network.segments.filter(s=>s.startNodeId===n.id||s.endNodeId===n.id);
  const chosen=inc.find(s=>s.id===hostId);const derive=(s:typeof inc[number])=>{const a=nodes.get(s.startNodeId),b=nodes.get(s.endNodeId);return a&&b?unit(b.positionM.map((x,i)=>x-a.positionM[i]) as Vec3):undefined;};
  if(chosen)return derive(chosen);
  const dirs=inc.map(derive).filter((v):v is Vec3=>Boolean(v));
  if(!dirs.length||dirs.some(v=>Math.abs(v.reduce((sum,x,i)=>sum+x*dirs[0][i],0))<.9999))return;
  return dirs[0];
 }
 function map(n:PipingNodeSpec,id:string,kind:string,data:Record<string,unknown>,host?:string,sourceUp?:string){
  const nodeIndex=indices.get(n.id);if(nodeIndex===undefined){audit.push({sourceId:id,nodeId:n.id,kind,status:"held",reason:"Source attachment has no connected analysis node."});return;}
  kind=kind.toUpperCase().replace(/[-_ ]/g,"");const rawGap=num(data.gap),gapM=Math.max(0,rawGap??0)/1000,stiff=num(data.stiffness),stiffnessNm=stiff!==undefined&&stiff>0?stiff*1000:undefined;
  const dirToken=String(data.direction??"").toUpperCase(),friction=num(data.frictionCoefficient),dir0=axis(dirToken,sourceUp?sourceUp.toUpperCase()==="+Z":zUp);
  const t=tangent(n,host);let output:NonlinearPipeSupportSpec|undefined,reason="",provisional=false;
  if(kind==="ANCHOR")output={kind:"anchor",nodeIndex};
  else if(kind==="REST"&&dir0&&dir0[1]>0){output={kind:"rest_y",nodeIndex,gapM,frictionMu:Math.max(0,friction??0),stiffnessNm};provisional=rawGap===undefined||friction===undefined||stiffnessNm===undefined;reason="Contact gap/friction/stiffness require review when absent; no friction invented.";}
  else if(kind==="GUIDE"){
   const d=dir0??(t&&unit([t[2],0,-t[0]]));if(d){output={kind:"guide_gap",nodeIndex,direction:d,gapM,stiffnessNm};provisional=rawGap===undefined||stiffnessNm===undefined;reason="Source lateral axis preserved; missing gap/stiffness are review values.";}
  }else if(kind==="LINESTOP"||kind==="LIMITSTOP"){
   const d=dir0??t;if(d){output={kind:"limit_stop",nodeIndex,direction:d,posGapM:gapM,negGapM:data.unilateral===true?undefined:gapM,stiffnessNm};provisional=rawGap===undefined||stiffnessNm===undefined;reason="Axial stop; missing clearance/stiffness require review.";}
  }else if(kind==="SPRING"||kind==="SPRINGHANGER"||kind==="SPRINGCAN"){
   const rate=num(data.springRateNPerMm),load=num(data.coldLoadN);if(rate!==undefined&&rate>0&&load!==undefined&&load>=0&&dir0?.[1])output={kind:"spring_hanger",nodeIndex,coldLoadN:load,springRateNm:rate*1000};
   else reason="Source spring retained, but exact rate/cold load or vertical direction is absent; no spring credited.";
  }
  if(output)supports.push(output);
  audit.push({sourceId:id,nodeId:n.id,kind,status:output?provisional?"provisional":"mapped":"held",reason:reason|| (output?"Explicit source restraint.":"No physically equivalent qualified restraint mapping.")});
 }
 for(const n of network.nodes){
  if(n.sourceSupports?.length){
   for(const row of n.sourceSupports){
    const host=n.supports?.find(v=>v.id===row.sourceId)?.hostSegmentId;
    map(n,row.sourceId,row.sourceKind,row.sourceRestraint,host,row.sourceStoredUp);
    const extras=row.sourceRestraint.additionalRestraints;
    if(Array.isArray(extras))extras.forEach((item,i)=>{const q=rec(item),id=row.sourceId+"#"+(i+2);map(n,id,String(q.kind??"UNKNOWN"),q,n.supports?.find(v=>v.id===id)?.hostSegmentId??host,row.sourceStoredUp);});
   }
  }else if(n.kind==="anchor"&&!n.supports?.length)map(n,n.id+":manual-anchor","ANCHOR",{});
  else if(n.supports?.length){for(const q of n.supports)audit.push({sourceId:q.id,nodeId:n.id,kind:q.family,status:"held",reason:"Graphic restraint record only; confirm physical engineering input."});}
 }
 warn.push(...audit.filter(x=>x.status!=="mapped").map(x=>x.sourceId+": "+x.reason));
 return {supports,audit,warnings:warn};
}
