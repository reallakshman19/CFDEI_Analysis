import type {ReviewableFatigueSpec,ReviewableFatigueResult} from "@g3d/core-contracts";

/** Three-point rainflow on open records with residual half cycles. No invented closure
 * or assumption that separately counted, simultaneous loads are independent. */
export function evaluateReviewableFatigue(spec:ReviewableFatigueSpec):ReviewableFatigueResult {
  const {referenceRangeMpa:sref,referenceCycles:nref,slope,blocks}=spec;
  if(!spec.hotspotId.trim()||!spec.signedStressDefinition.trim()||!spec.curveSourceId.trim()||
    ![sref,nref,slope].every(Number.isFinite)||sref<=0||nref<=0||slope<=0||slope>20||
    !spec.nonOverlappingEventsConfirmed||blocks.length<1||blocks.length>100||
    new Set(blocks.map(b=>b.sourceId.trim())).size!==blocks.length)throw Error("Reviewed hotspot, signed stress component, explicit curve, and distinct non-overlapping event sources required.");
  const blockResults=blocks.map(b=>{
    if(!b.sourceId.trim()||!Number.isSafeInteger(b.repetitions)||b.repetitions<=0||
      b.samples.length<2||b.samples.length>100000||b.samples.some((p,i)=>!Number.isFinite(p.timeS)||!Number.isFinite(p.stressMpa)||(i>0&&p.timeS<=b.samples[i-1].timeS)))throw Error("Full ordered finite signed stress history and positive integer event repetitions required.");
    if(b.repetitions>1){
      const first=b.samples[0].stressMpa,last=b.samples[b.samples.length-1].stressMpa;
      if(first!==last||!(b.samples.every(p=>p.stressMpa>=first)||b.samples.every(p=>p.stressMpa<=first)))
        throw Error("Repeated records must be closed at a global extremum; provide the full continuous combined history otherwise.");
    }
    const v=b.samples.map(p=>p.stressMpa).filter((x,i,a)=>i===0||x!==a[i-1]);
    const reversals=v.filter((x,i,a)=>i===0||i===a.length-1||(x-a[i-1])*(a[i+1]-x)<0);
    const stack:number[]=[],counted:{rangeMpa:number;meanMpa:number;cycles:number;damage:number}[]=[];
    const count=(a:number,c:number,fraction:number)=>{
      const range=Math.abs(c-a);if(range===0)return;
      const cycles=fraction*b.repetitions,damage=cycles/nref*(range/sref)**slope;
      if(!Number.isFinite(damage))throw Error("Stress range / S-N damage outside finite domain.");
      counted.push({rangeMpa:range,meanMpa:(a+c)/2,cycles,damage});
    };
    for(const x of reversals){
      stack.push(x);
      while(stack.length>=3){
        const l=stack.length,a=stack[l-3],c=stack[l-2],d=stack[l-1];
        if(Math.abs(d-c)<Math.abs(c-a))break;
        if(l===3){count(a,c,.5);stack.shift();}
        else {count(a,c,1);stack.splice(l-3,2);}
      }
    }
    for(let j=1;j<stack.length;j++)count(stack[j-1],stack[j],.5);
    return {sourceId:b.sourceId,cycles:counted.reduce((sum,c)=>sum+c.cycles,0),damage:counted.reduce((sum,c)=>sum+c.damage,0),counted};
  });
  const totalDamage=blockResults.reduce((sum,b)=>sum+b.damage,0);
  if(!Number.isFinite(totalDamage))throw Error("Non-finite cumulative damage.");
  return {method:"SIGNED_HISTORY_OPEN_RECORD_RAINFLOW_MINER",status:"COMPUTED_NOT_QUALIFIED",source:JSON.parse(JSON.stringify(spec)),totalDamage,blockResults};
}
