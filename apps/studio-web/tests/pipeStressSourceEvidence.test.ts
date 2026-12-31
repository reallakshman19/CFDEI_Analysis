import {readFileSync} from "node:fs";import {describe,it,expect} from "vitest";
import {reviewSourceArcs,reviewSourceFittings} from "@g3d/core-contracts";
import {parseUxmlToPipingNetwork} from "@g3d/ei-aviff";
describe("WT01 source engineering evidence",()=>{
 it("retains all original records, exact explicit sections and case values instead of screening defaults",()=>{
  const n=parseUxmlToPipingNetwork(readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml",import.meta.url),"utf8")).network,s=n.structuralSource!;
  expect(s.version).toBe("uxml-structural-source/1");
  expect(s.components.filter(c=>c.normalizedType==="ELBOW")).toHaveLength(4);
  expect(s.supports).toHaveLength(11);
  const values=Object.values(s.operatingEvidence),pipe=values.find(c=>c.componentKind==="PIPE")!;
  expect(pipe.outerDiameterMm).toBe(219.1);expect(pipe.wallThicknessMm).toBe(8.18);expect(pipe.pressure1Pa).toBe(1500000);
  expect(pipe.installationTempC).toBe(21);expect(pipe.temperature1C).toBe(250);expect(pipe.materialId).toBe("A106-B");
  expect(pipe.fluidDensityKgM3).toBe(1000);expect(pipe.corrosionAllowanceMm).toBe(1.5);
  expect(pipe.insulationMassKgM).toBeCloseTo(Math.PI*((.2191/2+.05)**2-(.2191/2)**2)*130,10);
  const elbows=values.filter(c=>c.componentKind==="ELBOW");expect(elbows.every(e=>e.bendRadiusMm===250&&e.geometryStatus==="VISUAL_CORNER_ONLY")).toBe(true);
  expect(elbows.every(e=>e.outerDiameterMm===undefined&&e.wallThicknessMm===undefined)).toBe(true);
 });
 it("reconciles four exact WT01 tangent arcs and refuses modified radius",()=>{
   const n=parseUxmlToPipingNetwork(readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml",import.meta.url),"utf8")).network,s=n.structuralSource!;
   const review=reviewSourceArcs(s);expect(review.issues).toEqual([]);expect(review.arcs).toHaveLength(4);
   for(const a of review.arcs){expect(a.radiusM).toBe(.25);expect(a.arcLengthM).toBeCloseTo(Math.PI*.25/2,10);expect(a.previousTrimM).toBeCloseTo(.25,10);expect(a.nextTrimM).toBeCloseTo(.25,10);}
   const altered=structuredClone(s);const el=altered.components.find(x=>x.normalizedType==="ELBOW")!;(el.rawAttributes as Record<string,unknown>)["BEND-RADIUS-MM"]=300;
   expect(reviewSourceArcs(altered).arcs).toHaveLength(3);expect(reviewSourceArcs(altered).issues).toHaveLength(1);
 });
 it("reconciles source tee legs, reducer annuli, OLET offset and body mass without claiming mechanics",()=>{
   const s=parseUxmlToPipingNetwork(readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml",import.meta.url),"utf8")).network.structuralSource!;
   const f=reviewSourceFittings(s),t=f.find(q=>q.componentId==="T1")!,r=f.find(q=>q.componentId==="RED1")!,o=f.find(q=>q.componentKind==="OLET")!;
   expect(t.lengthsMm).toEqual([178,178,168]);expect(t.branchOdMm).toBe(168.3);expect(t.branchWallMm).toBe(7.11);
   expect(r.lengthsMm).toEqual([152]);expect(r.startOdMm).toBe(219.1);expect(r.startWallMm).toBe(8.18);expect(r.endOdMm).toBe(168.3);expect(r.endWallMm).toBe(7.11);
   expect(r.geometryIssues.some(x=>x.includes("nominal bore"))).toBe(true);
   expect(o.lengthsMm?.[0]).toBeCloseTo(84.15,8);expect(o.lengthsMm?.[1]).toBeCloseTo(38.1,8);
   expect(f.filter(q=>["FLANGE","GASKET","VALVE"].includes(q.componentKind)).reduce((sum,q)=>sum+(q.dryMassKg??0),0)).toBeCloseTo(180.268,8);
   expect(f.every(q=>q.mechanicsStatus==="HOLD")).toBe(true);
 });
});
