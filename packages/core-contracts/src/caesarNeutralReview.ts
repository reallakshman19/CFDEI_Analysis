/** Loss-aware raw neutral CII review. Never infer material, axes, supports, or solver readiness. */
export interface CaesarNeutralRow {line:number;raw:string;tokens:number[];}
export interface CaesarNeutralSection {name:string;headerLine:number;rows:CaesarNeutralRow[];}
export interface CaesarNeutralReview {
 schema:"caesar-neutral-review/1";name:string;sections:CaesarNeutralSection[];
 declaredElements:number|null;completeElementBlocks:number;restraintSlots:number;issues:string[];
 disposition:"HOLD_SOURCE_REVIEW";
}
export function parseCiiFloats(raw:string):number[]{
 const matches=raw.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?/g)??[];
 return matches.map(token=>Number(token.replace(/[dD]/,"e")));
}
export function inspectCaesarNeutralCii(text:string,name="Original CII"):CaesarNeutralReview|null{
 if(!/^\s*#\$\s*CONTROL\b/im.test(text))return null;
 if(text.length>32*1024*1024)throw Error("Neutral CII exceeds the bounded review size (32 MiB).");
 const sections:CaesarNeutralSection[]=[],issues:string[]=[];
 let cur:CaesarNeutralSection|undefined;
 text.split(/\r?\n/).forEach((raw,i)=>{
  const h=/^\s*#\$\s*(.*?)\s*$/.exec(raw);
  if(h){cur={name:h[1].toUpperCase(),headerLine:i+1,rows:[]};sections.push(cur);}
  else if(cur&&raw.trim())cur.rows.push({line:i+1,raw,tokens:parseCiiFloats(raw)});
 });
 const single=(section:string)=>{const found=sections.filter(x=>x.name===section);if(found.length>1)issues.push("Duplicate section "+section);return found[0]?.rows??[];};
 const control=single("CONTROL"),els=single("ELEMENTS"),rest=single("RESTRANT"),units=single("UNITS");
 const declared=control[0]?.tokens[0],declaredElements=Number.isSafeInteger(declared)&&declared>=0?declared:null;
 const completeElementBlocks=Math.floor(els.length/15),restraintSlots=Math.floor(rest.length/24)*6;
 if(declaredElements===null)issues.push("Missing/invalid CONTROL element count");
 if(els.length%15||declaredElements!==completeElementBlocks)issues.push("ELEMENTS 15-line framing differs from CONTROL; inspect original records.");
 if(rest.length%24)issues.push("RESTRANT 24-line framing incomplete; no restraints inferred.");
 if(units.length===0)issues.push("UNITS missing; no engineering conversion authorized.");
 for(let i=0;i<completeElementBlocks;i++){
  const row=els[i*15],v=row.tokens;
  if(v.length!==6||!v.every(Number.isFinite)||!Number.isSafeInteger(v[0])||!Number.isSafeInteger(v[1])||v[0]===v[1])issues.push("Unresolved element first row at source line "+row.line);
 }
 if(sections.some(s=>s.rows.some(r=>r.tokens.some(v=>!Number.isFinite(v)))))issues.push("Nonfinite numeric token exists in original source.");
 issues.push("Source units, material authority, CNode, restraints, bend/reducer geometry and load cases require explicit reviewed projection. No automatic anchors, node unions, or code results.");
 return {schema:"caesar-neutral-review/1",name,sections,declaredElements,completeElementBlocks,restraintSlots,issues,disposition:"HOLD_SOURCE_REVIEW"};
}
