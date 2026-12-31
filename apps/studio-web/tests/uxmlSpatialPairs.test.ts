import {describe,it,expect} from "vitest";
import {forEachCoincidentPair} from "../../../packages/ei-aviff/src/uxmlSpatialPairs";
describe("source spatial pairing",()=>{
 it("exact ordered equality with quadratic oracle incl boundary and negative coordinates",()=>{
  const pts=Array.from({length:180},(_,i)=>({x:Math.sin(i*982.1)*2,y:Math.cos(i*135.3)*2,z:(i%9)*.23}));
  pts.push({x:0,y:0,z:0},{x:-.5,y:0,z:0},{x:-.50001,y:0,z:0},{x:.5,y:0,z:0});
  for(const tolerance of [.5,.001,1.5]){
    const want:string[]=[];for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++)if(Math.hypot(pts[i].x-pts[j].x,pts[i].y-pts[j].y,pts[i].z-pts[j].z)<=tolerance)want.push(i+":"+j);
    const got:string[]=[];forEachCoincidentPair(pts,tolerance,(i,j)=>got.push(i+":"+j));expect(got).toEqual(want);
  }
 });
 it("handles 10k sparse anchors with exact source pairs",()=>{
  const p=Array.from({length:10000},(_,i)=>({x:Math.floor(i/2)*100+(i%2)*.4,y:0,z:0}));
  let pairs=0;forEachCoincidentPair(p,.5,(i,j)=>{expect(j).toBe(i+1);expect(i%2).toBe(0);pairs++});expect(pairs).toBe(5000);
 });
});
