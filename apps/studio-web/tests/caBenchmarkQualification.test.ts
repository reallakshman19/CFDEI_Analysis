import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseUxmlToPipingNetwork } from "@g3d/ei-aviff";
import { reviewNetworkForPipeStress } from "@g3d/core-contracts";

const source = readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml", import.meta.url), "utf8");
const sha = (s:string) => createHash("sha256").update(s).digest("hex");
type Law = { kind: string; frame: string; direction: string|null; unilateral:boolean; gap:number|null; stiffness:number|null; additionalRestraints?: Law[] };
type Raw = { id:string; componentId?:string; restraint?:Law; rawAttributes?:Record<string,unknown>; hostCandidates?:{stationMm:number}[] };
const decode = (s:string) => s.replaceAll("&quot;",'"').replaceAll("&lt;","<").replaceAll("&gt;",">").replaceAll("&apos;","'").replaceAll("&amp;","&");
const encode = (s:string) => s.replaceAll("&","&amp;").replaceAll('"',"&quot;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const rows = (xml:string, tag:string):Raw[] => {
  const section=xml.match(new RegExp("<"+tag+">([\\s\\S]*?)</"+tag+">"))?.[1];
  if(!section) throw Error("Missing raw source section "+tag);
  return Array.from(section.matchAll(/<Item data="([^"]*)"\/>/g),m=>JSON.parse(decode(m[1])) as Raw);
};
const rawLaws=(xml:string)=>rows(xml,"Supports").flatMap(r=>{
  if(!r.restraint) throw Error("Missing authored restraint");
  return [r.restraint,...(r.restraint.additionalRestraints??[])];
});
function removeGuide(xml:string):string {
  let changes=0;
  const changed=xml.replace(/<Item data="([^"]*)"\/>/g,(row:string,encoded:string)=>{
    const r=JSON.parse(decode(encoded)) as Raw;
    if(r.id==="S-05:SUPPORT"&&r.restraint){
      expect(r.restraint.additionalRestraints?.map(x=>x.kind)).toEqual(["GUIDE"]);
      delete r.restraint.additionalRestraints;changes++;
    } else if(r.id==="S-05"&&r.rawAttributes){
      const laws=JSON.parse(String(r.rawAttributes["ENGINEERING-RESTRAINTS"])) as Law[];
      expect(laws.map(x=>x.kind)).toEqual(["REST","GUIDE"]);
      r.rawAttributes["ENGINEERING-RESTRAINTS"]=JSON.stringify(laws.filter(x=>x.kind!=="GUIDE"));changes++;
    } else return row;
    return '<Item data="'+encode(JSON.stringify(r))+'"/>';
  });
  expect(changes).toBe(2);
  return changed;
}

it("CA-B01 WT01 independent source inventory, exact authored laws and explicit mechanical hold",()=>{
  expect(sha(source)).toBe("1c0e054500db018a9daae0ae6b2bd31bb837131d436994ed80e4b70b1088d95c");
  const counts=Object.fromEntries(["Components","Anchors","Ports","Segments","Supports"].map(t=>[t,rows(source,t).length]));
  expect(counts).toEqual({Components:36,Anchors:69,Ports:55,Segments:32,Supports:11});
  const laws=rawLaws(source);
  const kinds=Object.fromEntries([...new Set(laws.map(x=>x.kind))].map(k=>[k,laws.filter(x=>x.kind===k).length]));
  expect(kinds).toEqual({ANCHOR:3,REST:4,GUIDE:3,LINESTOP:1,SPRING:1});
  const input=parseUxmlToPipingNetwork(source).network;
  const parsed=input.nodes.flatMap(n=>n.supports??[]);
  expect(parsed).toHaveLength(12);
  expect(new Set(parsed.map(r=>r.id)).size).toBe(12);
  expect(Object.fromEntries(Object.keys(kinds).map(k=>[k,parsed.filter(r=>r.family===k).length]))).toEqual(kinds);
  const guide=parsed.find(r=>r.id.includes("S-05")&&r.family==="GUIDE")!;
  expect(guide.gapMm).toBe(3);expect(guide.sourceAttrs?.stationMm).toBe(1832);
  const spring=parsed.find(r=>r.family==="SPRING")!;
  expect(spring.sourceAttrs?.stiffness).toBeNull();
  expect(spring.springResolved).not.toBe(true);
  const review=reviewNetworkForPipeStress(input);
  expect(review.supportRecordIds).toHaveLength(12);
  expect(review.issues.filter(x=>x.code==="ISOLATED_NODE")).toHaveLength(8);
  expect(review.spec).toBeNull();
  console.info("CA-B01",JSON.stringify({sourceSha256:sha(source),counts,authoredLaws:laws.length,parsedLaws:parsed.length,kinds,isolatedVisualNodes:8,mechanicalStatus:"HOLD"}));
});

it("CA-B02 one-law falsifier removes only S-05 GUIDE, not the REST or host topology",()=>{
  const changed=removeGuide(source);
  const a=parseUxmlToPipingNetwork(source).network,b=parseUxmlToPipingNetwork(changed).network;
  expect(sha(changed)).not.toBe(sha(source));
  expect(rows(changed,"Segments")).toEqual(rows(source,"Segments"));
  expect(rows(changed,"Supports")).toHaveLength(11);
  expect(rawLaws(changed)).toHaveLength(11);
  expect(b.nodes.map(n=>[n.id,n.positionM])).toEqual(a.nodes.map(n=>[n.id,n.positionM]));
  expect(b.segments.map(s=>[s.id,s.startNodeId,s.endNodeId])).toEqual(a.segments.map(s=>[s.id,s.startNodeId,s.endNodeId]));
  const old=a.nodes.flatMap(n=>n.supports??[]),next=b.nodes.flatMap(n=>n.supports??[]);
  const removed=old.filter(r=>!next.some(n=>n.id===r.id));
  expect(removed).toHaveLength(1);
  expect(removed[0].family).toBe("GUIDE");
  expect(removed[0].id).toContain("S-05");
  expect(removed[0].gapMm).toBe(3);
  const physical=(r:typeof old[number])=>({id:r.id,family:r.family,axis:r.axis,sign:r.sign,gapMm:r.gapMm,hostSegmentId:r.hostSegmentId,stationMm:r.sourceAttrs?.stationMm,unilateral:r.sourceAttrs?.unilateral});
  expect(next.map(physical)).toEqual(old.filter(r=>r.id!==removed[0].id).map(physical));
  const review=reviewNetworkForPipeStress(b);
  expect(review.supportRecordIds).toHaveLength(11);expect(review.spec).toBeNull();
  console.info("CA-B02",JSON.stringify({sourceSha256:sha(changed),removedId:removed[0].id,removedGapMm:3,authoredLaws:11,parsedLaws:next.length,mechanicalStatus:"HOLD"}));
});
