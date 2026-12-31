import {it,expect} from "vitest";
import {tangentOffsets} from "../src/ui/piping/thermalTangent";
import type {NonlinearPipeStressSpec as Deck,PipeStressElementSpec} from "@g3d/core-contracts";
const tube=(startNode:number,endNode:number):PipeStressElementSpec=>({id:String(startNode),startNode,endNode,
 fittingKind:"straight",outerDiameterMm:114.3,wallThicknessMm:6.02,pressurePa:0,deltaTempC:110,fluidDensityKgM3:18});
const sample=():Deck=>({
 nodesM:[[0,-1,0],[0,0,0],[0,.15,.15],[0,.15,1]],
 elements:[tube(0,1),{...tube(1,2),fittingKind:"welding_elbow",bendRadiusM:.15,physicalArc:{
  normal:[1,0,0],centerM:[0,0,.15],sweepRad:Math.PI/2,inPlaneFlexibility:1,outOfPlaneFlexibility:1,torsionFlexibility:1,sifInPlane:1,sifOutOfPlane:1}},tube(2,3)],
 supports:[{kind:"anchor",nodeIndex:0},{kind:"anchor",nodeIndex:3}],
 youngsModulusPa:192.4e9,poissonsRatio:.3,metalDensityKgM3:7850
});
it("transfers signed thermal chord motion to the two straight tangents",()=>{
 for(const change of [-110,110]){
   const t=tangentOffsets(sample(),1,change*12.8e-6);
   expect(t.residual).toBeLessThan(1e-15);
   expect(t.start[1]).toBeCloseTo(-change*.15*12.8e-6,12);
   expect(t.end[2]).toBeCloseTo(change*.15*12.8e-6,12);
 }
});
it("does not shift a restrained, shared, absent or non-tangent port",()=>{
 for(const edit of [(s:Deck)=>s.nodesM[3][0]=.1,(s:Deck)=>s.supports.push({kind:"anchor",nodeIndex:1}),
   (s:Deck)=>s.elements.pop(),(s:Deck)=>s.elements.push(tube(1,3))]){
   const s=sample();edit(s);expect(()=>tangentOffsets(s,1,.001)).toThrow(/thermal moment/);
 }
});

it("slides under perpendicular frictionless restraints only",()=>{
 const s=sample();
 s.supports.push({kind:"guide_gap",nodeIndex:1,direction:[0,0,1],gapM:.002,stiffnessNm:2e5});
 s.supports.push({kind:"rest_y",nodeIndex:2,frictionMu:0,gapM:0,stiffnessNm:1e8});
 expect(tangentOffsets(s,1,.001).residual).toBeLessThan(1e-12);
 s.supports.push({kind:"rest_y",nodeIndex:2,frictionMu:.3,gapM:0,stiffnessNm:1e8});
 expect(()=>tangentOffsets(s,1,.001)).toThrow(/thermal moment/);
 s.supports.pop();
 s.supports.push({kind:"guide_gap",nodeIndex:2,direction:[0,0,1],gapM:.002,stiffnessNm:2e5});
 expect(()=>tangentOffsets(s,1,.001)).toThrow(/thermal moment/);
});
