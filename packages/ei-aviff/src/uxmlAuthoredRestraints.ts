import type { PipingNodeSpec, PipingSupportRecordSpec } from "@g3d/core-contracts";

type Row = Record<string, unknown> & {kind:string;frame:"GLOBAL"|"PIPE";direction:string|null;unilateral:boolean};
const base=(kind:string,frame:Row["frame"],direction:string|null,unilateral:boolean,law?:PipingSupportRecordSpec):Row=>({
  kind,frame,direction,unilateral,gap:law?.gapMm??null,stiffness:null,
  ...(law ? {cfdeiLawId:law.id} : {}),
});
const review=(law:PipingSupportRecordSpec):Row=>({...base("REVIEW_REQUIRED","GLOBAL",null,false,law),cfdeiLaw:law});
/** Three.js is Y-up; canonical topology is Z-up with +Y = -scene Z. */
function axisDirection(law:PipingSupportRecordSpec):string|null {
  if(!law.axis||!["X","Y","Z"].includes(law.axis))return null;
  const axis=law.axis==="Y"?"Z":law.axis==="Z"?"Y":"X";
  const sign=law.sign==="+"||law.sign==="-"?law.sign:"";
  return axis+(law.axis==="Z"&&sign?(sign==="+"?"-":"+"):sign);
}
function row(law:PipingSupportRecordSpec):Row {
  if(law.family==="ANCHOR")return base("ANCHOR","GLOBAL",null,false,law);
  if(law.localGuide)return review(law); // local directional stiffness is not a generic guide
  const direction=axisDirection(law);
  if(law.family==="GUIDE"&&!law.axis&&!law.sign)return base("GUIDE","PIPE","LATERAL",false,law);
  if(law.family==="LINE_STOP"&&!law.axis&&!law.sign)return base("LINESTOP","PIPE","AXIAL",false,law);
  // A signed or bilateral global law is not a generic pipe-local guide or stop.
  if(direction&&law.family!=="SPRING_CAN"){
    if(["X","Y","X+","X-","Y+","Y-","Z-"].includes(direction))
      return {...base("RESTRAINT","GLOBAL",direction,direction.length===2,law),cfdeiFamily:law.family};
    return review(law);
  }
  return review(law);
}
export function authoredRestraint(node:PipingNodeSpec,hostId:string) {
  // All raw laws remain in SUPPORTS-JSON; a generic recipient must not apply a
  // partial set or attach pipe-local laws to a host other than the owner's.
  const laws=node.supports??[];
  if(!laws.length){
    const first=node.kind==="anchor"?base("ANCHOR","GLOBAL",null,false):
      node.kind==="guide"?base("GUIDE","PIPE","LATERAL",false):base("REVIEW_REQUIRED","GLOBAL",null,false);
    return {restraint:first,review: first.kind==="REVIEW_REQUIRED"};
  }
  const rows=laws.map(law=>law.hostSegmentId&&law.hostSegmentId!==hostId?review(law):row(law));
  const needsReview=rows.some(r=>r.kind==="REVIEW_REQUIRED");
  const first=needsReview ? base("REVIEW_REQUIRED","GLOBAL",null,false) : rows[0];
  return {restraint:{...first,...(needsReview?{cfdeiLaws:rows}:rows.length>1?{additionalRestraints:rows.slice(1)}:{})},review:needsReview};
}
