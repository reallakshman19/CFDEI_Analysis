import type {bindFlow} from "./installedDomain";
import type {Record3D} from "./phaseBalance";
import {compareSteps} from "./pressurePair";

type Binding=ReturnType<typeof bindFlow>;
type Run={source:Record3D;fine:Record3D};
const config=(r:Record3D)=>(r.spec.cavitationVenturi??r.spec.stratifiedSlugControl)!;

/** Re-audit inputs rather than trusting summaries in a previous export. Change
 * exactly one factor, compare equal fractions of each run and retain both drifts. */
export function controlStudy(bound:Binding,a:Run,b:Run,start:number,relative:boolean){
 const base=compareSteps(bound,a.source,a.fine,start,relative);
 const first=config(a.source),other=config(b.source);
 const timeChanged=first.durationS!==other.durationS;
 const rampChanged=a.source.spec.inletRampS!==b.source.spec.inletRampS;
 if(timeChanged===rampChanged)throw Error("Change either ramp or duration alone.");
 if(config(a.fine).maxDtS!==config(b.fine).maxDtS||first.maxDtS!==other.maxDtS||
   a.source.meshDigest!==b.source.meshDigest||new Set([a.source.digest,a.fine.digest,b.source.digest,b.fine.digest]).size!==4)
   throw Error("Match grid and time steps with distinct run records.");
 const next=structuredClone(bound);
 (next.spec.cavitationVenturi??next.spec.stratifiedSlugControl)!.durationS=other.durationS;
 if(b.source.spec.inletRampS===undefined)delete next.spec.inletRampS;
 else next.spec.inletRampS=b.source.spec.inletRampS;
 const alternate=compareSteps(next,b.source,b.fine,start*other.durationS/first.durationS,relative);
 const rows=base.rows.map((r,i)=>{
   const q=alternate.rows[i];
   const changePa=q.secondPa-r.secondPa;
   return {fromInletM:r.fromInletM,basePa:r.secondPa,alternatePa:q.secondPa,changePa,
     changePct:r.secondPa?changePa/Math.abs(r.secondPa)*100:null,baseStable:!r.review,alternateStable:!q.review};
 });
 return {factor:timeChanged?"duration":"inlet ramp",base,alternate,rows,
   sourceDigests:[a.source.digest,a.fine.digest,b.source.digest,b.fine.digest],
   review:base.review||alternate.review};
}
