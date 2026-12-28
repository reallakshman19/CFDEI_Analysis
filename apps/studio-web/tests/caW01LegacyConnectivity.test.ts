import { describe, expect, it } from "vitest";
import { parseUxmlToPipingNetwork } from "@g3d/ei-aviff";
const data=(obj:unknown)=>JSON.stringify(obj).replaceAll("&","&amp;").replaceAll('"',"&quot;").replaceAll("<","&lt;");
const section=(tag:string,objects:unknown[])=>`<${tag}>${objects.map(o=>`<Item data="${data(o)}"/>`).join("")}</${tag}>`;
function model(link:"terminal"|"oneway"|"distant"|"reciprocal") {
  const gap=link==="distant"?10:0;
  const comp=["A","B"].map(id=>({id,type:"PIPE",lineKey:id,rawAttributes:{"FLUID-PHASE":"gas","FLUID-DENSITY-KG-M3":10,"FLUID-VELOCITY-M-S":5,"SPEED-OF-SOUND-M-S":400,"PRESSURE-1":500},derived:{engineeringGeometry:{odMm:60.3,wallThicknessMm:3.91}}}));
  const points=[["A",1,0],["A",2,1000],["B",1,1000+gap],["B",2,2000+gap]] as const;
  const anchors=points.map(([id,n,x])=>({id:id+n,componentId:id,role:"EP"+n,point:{x,y:0,z:0}}));
  const ports=points.map(([id,n])=>({id:id+"P"+n,componentId:id,anchorId:id+n,connectsTo:id==="A"&&n===2&&link!=="terminal"?"BP1":id==="B"&&n===1&&["distant","reciprocal"].includes(link)?"AP2":"ENDPOINT"}));
  const segments=["A","B"].map(id=>({id:id+"S",componentId:id,type:"PIPE_AXIS",startAnchorId:id+"1",endAnchorId:id+"2"}));
  return `<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL"><Header data="${data({modelId:"Legacy port control",axes:{stored:{up:"+Z",unit:"mm"}}})}"/><Units data="${data({pressure:"kPa"})}"/><Adapter data="{}"/>${section("Components",comp)}${section("Anchors",anchors)}${section("Ports",ports)}${section("Segments",segments)}</UXML>`;
}
describe("CA-W01B legacy source connectivity",()=>{
  for(const link of ["terminal","oneway","distant","reciprocal"] as const){
    it(`${link}: only reciprocal coincident links join independent components`,()=>{
      const {network,meta}=parseUxmlToPipingNetwork(model(link));
      expect(network.nodes.length).toBe(link==="reciprocal"?3:4);
      expect(network.segments.length).toBe(2);
      expect(network.nodes.some(n=>n.kind==="anchor")).toBe(false);
      expect(meta.diagnostics.some(d=>d.code==="NO_SOURCE_ANCHOR")).toBe(true);
      if(link==="oneway")expect(meta.diagnostics.some(d=>d.code==="NONRECIPROCAL_PORT")).toBe(true);
      if(link==="distant")expect(meta.diagnostics.some(d=>d.code==="PORT_POSITION_MISMATCH")).toBe(true);
    });
  }
});
