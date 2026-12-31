import {it,expect} from "vitest";
import {restraintLaw,combinations} from "../src/ui/piping/serviceCases";
import type {Vec3} from "@g3d/core-contracts";
const zero:Vec3=[0,0,0];
const guide={kind:"guide_gap" as const,nodeIndex:0,gapM:.003,direction:[0,0,1] as Vec3,stiffnessNm:200000};
const rest={kind:"rest_y" as const,nodeIndex:1,gapM:.002,stiffnessNm:1e8,frictionMu:0};
it("checks both signs of the guide beyond the free gap",()=>{
 for(const s of [-1,1]){
   expect(restraintLaw(guide,[0,0,s*.003],zero,zero).status).toBe("OPEN");
   expect(restraintLaw(guide,[0,0,s*.004],[0,0,-200*s],zero).errorN).toBeCloseTo(0);
   expect(()=>restraintLaw(guide,[0,0,s*.004],[0,0,200*s],zero)).toThrow(/changed/);
 }
});
it("rejects inconsistent contact, moments and friction",()=>{
 expect(restraintLaw(rest,[0,-.0021,0],[0,10000,0],zero).errorN).toBeCloseTo(0);
 expect(()=>restraintLaw(rest,[0,.001,0],[0,10000,0],zero)).toThrow(/changed/);
 expect(()=>restraintLaw(rest,zero,zero,[1,0,0])).toThrow(/changed/);
 expect(()=>restraintLaw({...rest,frictionMu:.1},zero,zero,zero)).toThrow(/Friction/);
 expect(()=>restraintLaw({kind:"anchor",nodeIndex:0},[0,0,0,0,.0001,0],zero,zero)).toThrow(/anchor/);
});
it("keeps cooling signed and refuses malformed pressure combinations",()=>{
 const basis={temperatures:"-110,0,110",pressures:"0,2",serviceEnds:"both"};
 const r=combinations(basis);
 expect(new Set(r.map(x=>JSON.stringify(x))).size).toEqual(12);
 expect(r[0].temperature).toBe(-110);
 for(const pressures of ["1,1","1,","-1","NaN","Infinity"])
   expect(()=>combinations({...basis,pressures})).toThrow();
});
