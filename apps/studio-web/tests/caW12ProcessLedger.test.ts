import {readFileSync} from "node:fs";
import {expect,it} from "vitest";
import {parseUxmlToPipingNetwork} from "@g3d/ei-aviff";
const src=readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml",import.meta.url),"utf8");
it("W12 source inventory retains original mass once by component, not automatic beam mass",()=>{
 const n=parseUxmlToPipingNetwork(src).network,rows=Object.values(n.structuralSource!.operatingEvidence),m=rows.filter(r=>r.componentDryMassKg!==undefined);
 expect(m).toHaveLength(6);expect(m.reduce((a,r)=>a+r.componentDryMassKg!,0)).toBeCloseTo(181.058,8);
 expect(m.find(r=>r.componentKind==="OLET")?.componentDryMassKg).toBe(.79);
 expect(m.every(r=>r.dryMassBasis==="EXPLICIT_KG")).toBe(true);
 expect(rows.filter(r=>r.componentKind==="PIPE").every(r=>r.componentDryMassKg===undefined)).toBe(true);
 const temps=new Set(rows.filter(r=>r.componentKind==="PIPE").map(r=>r.temperature1C!-r.installationTempC!));
 expect(temps).toEqual(new Set([229,159,99]));
});
it("declared process units must be respected; unknown length holds derived corrosion/insulation",()=>{
 const substitute=(str:string)=>src.replace('&quot;length&quot;:&quot;MM&quot;', '&quot;length&quot;:&quot;'+str+'&quot;');
 const get=(s:string)=>Object.values(parseUxmlToPipingNetwork(s).network.structuralSource!.operatingEvidence).find(r=>r.componentKind==="PIPE")!;
 const a=get(src);expect(a.corrosionAllowanceMm).toBe(1.5);expect(a.insulationThicknessMm).toBe(50);
 const b=get(substitute("IN"));expect(b.corrosionAllowanceMm).toBeCloseTo(38.1,8);expect(b.insulationThicknessMm).toBe(1270);
 const c=get(substitute("UNKNOWN"));expect(c.corrosionAllowanceMm).toBeUndefined();expect(c.insulationMassKgM).toBeUndefined();
 const p=get(src.replace('&quot;pressure&quot;:&quot;kPa&quot;','&quot;pressure&quot;:&quot;BARA&quot;'));
 expect(p.pressureBasis).toBe("ABSOLUTE_DECLARED");expect(p.pressure1Pa).toBe(1500*1e5);
});
