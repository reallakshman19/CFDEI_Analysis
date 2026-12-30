/** Translational two-node transfer, piecewise linear virtual displacement.
 * Each input row is a signed force on pipe, already integrated over its tributary patch.
 */
export function projectLoads(text:string,lengthM:number,ua:number,ub:number){
 if(![lengthM,ua,ub].every(Number.isFinite)||lengthM<=0)throw Error("Check loaded length and virtual translations.");
 let leftN=0,rightN=0,totalN=0,momentNm=0,workJ=0;
 for(const row of text.trim().split(/\r?\n/)){
   const pair=row.split(",");
   if(pair.length!==2||pair.some(a=>!a.trim()||!Number.isFinite(Number(a))))throw Error("Supply station m, force N on each line.");
   const [x,f]=pair.map(Number);
   if(x<0||x>lengthM)throw Error("Load station is outside the clear span.");
   const r=x/lengthM;
   leftN+=f*(1-r);rightN+=f*r;totalN+=f;momentNm+=f*x;
   workJ+=f*((1-r)*ua+r*ub);
 }
 return {leftN,rightN,totalN,momentNm,workJ,forceResidualN:totalN-leftN-rightN,
   momentResidualNm:momentNm-rightN*lengthM,workResidualJ:workJ-leftN*ua-rightN*ub};
}
