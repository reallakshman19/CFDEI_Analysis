import type {PipingNetworkSpec,PipingSupportRecordSpec} from "./pipingContracts";
import type {Vec3} from "./math3d";
export interface CiiSupportProposal {id:string;nodeId:string;kind:"anchor"|"rest_y"|"guide_gap"|"limit_stop"|"spring_hanger";sourceCode:number;direction?:Vec3;gapMm?:number;gapUnspecified:boolean;negGapMm?:number;bilateral:boolean;stiffnessNm?:number;frictionMu?:number;reason?:string;}
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const unit=(a:Vec3):Vec3|null=>{const n=Math.hypot(...a);return n>1e-12?a.map(x=>x/n) as Vec3:null;};
export function exactCiiStiffnessNm(raw:Record<string,unknown>):number|undefined {
  return finite(raw.ciiRestraintCode)&&raw.stiffness==null&&finite(raw.ciiRigidStiffnessNPerCm)&&raw.ciiRigidStiffnessNPerCm>0?raw.ciiRigidStiffnessNPerCm*100:undefined;
}
export function sourceSupportGlobalDirection(record:PipingSupportRecordSpec):Vec3|null{
 const ax=record.axis?.replace(/^[+-]/,"").toUpperCase(),i=["X","Y","Z"].indexOf(ax??"");if(i<0)return null;
 const sign=record.sign??record.axis?.match(/^[+-]/)?.[0];return [0,1,2].map(j=>i===j?(sign==="-"?-1:1):0) as Vec3;
}
export function sourceSupportPhysicalDirection(net:PipingNetworkSpec,nodeId:string,r:PipingSupportRecordSpec):Vec3|null{
 const raw=r.sourceAttrs??{},frame=String(raw.frame??"").toUpperCase(),direction=String(raw.direction??"").toUpperCase();
 if(frame==="GLOBAL")return sourceSupportGlobalDirection(r);
 if(frame!=="PIPE")return null;
 const hosts=net.segments.filter(s=>(s.sourceBinding?.segmentId===r.hostSegmentId||s.id===r.hostSegmentId)&&(s.startNodeId===nodeId||s.endNodeId===nodeId));
 if(!hosts.length)return null;const vectors=hosts.flatMap(s=>{const a=net.nodes.find(n=>n.id===s.startNodeId),b=net.nodes.find(n=>n.id===s.endNodeId);if(!a||!b)return [];const d=unit(b.positionM.map((x,i)=>x-a.positionM[i]) as Vec3);return d?[d]:[];});
 const axis=vectors[0];if(!axis||vectors.some(v=>Math.abs(Math.abs(v.reduce((s,x,i)=>s+x*axis[i],0))-1)>1e-8))return null;
 if(direction==="AXIAL")return axis;
 if(direction==="LATERAL")return unit([axis[2],0,-axis[0]]);
 return null;
}
/** Review staging only; does not assign unknown gaps or unsupported source laws. */
export function reviewCiiSupportProposals(net:PipingNetworkSpec):CiiSupportProposal[]{
 const proposals:CiiSupportProposal[]=[];
 for(const n of net.nodes)for(const r of n.supports??[]){
  const raw=r.sourceAttrs??{};if(!finite(raw.ciiRestraintCode))continue;
  const f=r.family.toUpperCase().replace(/[_ -]/g,""),bilateral=raw.unilateral===false,gapMm=r.gapMm,sourceCode=raw.ciiRestraintCode,stiffnessNm=exactCiiStiffnessNm(raw),frictionMu=raw.frictionCoefficient;
  let kind:CiiSupportProposal["kind"],dir:Vec3|undefined,reason:string|undefined;
  if(f==="ANCHOR")kind="anchor";
  else if(f==="REST"&&!bilateral&&r.axis?.replace(/^[+]/,"")==="Y")kind="rest_y";
  else if(f==="GUIDE"||f==="RESTRAINT"&&bilateral||f==="REST"&&bilateral){kind="guide_gap";dir=sourceSupportPhysicalDirection(net,n.id,r)??undefined;}
  else if(f==="LINESTOP"||f==="LIMITSTOP"||f==="RESTRAINT"&&!bilateral){kind="limit_stop";dir=sourceSupportPhysicalDirection(net,n.id,r)??undefined;}
  else{kind="guide_gap";reason="Unsupported original CII restraint family; review source manually.";}
  if(kind!=="anchor"){
   if(stiffnessNm===undefined)reason="No exact source rigid stiffness known in N/m.";
   if(kind!=="rest_y"&&!dir)reason="Source restraint direction or physical host is ambiguous.";
   if(kind!=="rest_y"&&finite(frictionMu)&&frictionMu>0)reason="Positive non-bearing friction not qualified.";
   if(kind==="rest_y"&&(!finite(frictionMu)||frictionMu<0))reason="Explicit source friction coefficient unavailable.";
   if(raw.unilateral!==true&&raw.unilateral!==false)reason="Source restraint directionality not explicit.";
   if(kind==="limit_stop"&&!bilateral&&(!r.sign&&String(raw.frame).toUpperCase()==="GLOBAL"))reason="Signed one-way source direction not explicit.";
  }
  proposals.push({id:r.id,nodeId:n.id,kind,sourceCode,direction:dir,gapMm,gapUnspecified:kind!=="anchor"&&gapMm===undefined,negGapMm:bilateral?gapMm:undefined,bilateral,stiffnessNm,frictionMu:finite(frictionMu)?frictionMu:undefined,reason});
 }
 return proposals;
}
