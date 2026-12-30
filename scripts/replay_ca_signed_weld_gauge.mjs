import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {extrapolateSignedWeldGauge} from "../packages/solver-fea/src/signedWeldGauge.ts";
const root=resolve(process.argv[2]),rows=JSON.parse(readFileSync(resolve(root,"signed-weld-gauge-comparison.json"),"utf8")),results=[];
assert.equal(rows.length,24);
for(const nx of [50,100,200])for(const sign of [1,-1])for(const side of ["TOP","BOTTOM"])for(const kind of ["shell","solid"]){
 const x=rows.filter(r=>r.nx===nx&&r.sign===sign&&r.side===side).sort((a,b)=>a.distance_m-b.distance_m),z=side==="TOP"?.002:-.002;
 assert.equal(x.length,2);
 const spec={sourceId:"Actual "+kind+" ideal restraint coupon",meshId:kind+"-"+nx,loadCaseId:"signed load "+sign,frameId:"global XYZ SI",weldLineId:"ideal clamp at x=0",evidenceRef:"Independent signed stress coupon, no bead/notch",methodBasis:"Two-point signed 0.4t and 1.0t control, not code approval",reviewConfirmed:true,wallThicknessM:.004,toePositionM:[0,0,z],onSurfacePathDirection:[1,0,0],surfaceNormal:[0,0,1],surface:side,gauges:x.map(r=>({positionM:[r.distance_m,0,z],stressPa:r[kind+"_tensor_pa"]}))};
 if(kind==="shell")spec.methodBasis+="; planar shell plane stress (out-of-plane components zero by constitutive model)";
 const r=extrapolateSignedWeldGauge(spec),expected=x[0].reference_pa,error=100*Math.abs(r.signedToePa-expected)/Math.abs(expected);
 results.push({nx,sign,side,kind,expected,toePa:r.signedToePa,errorPct:error,status:error<=5?"WITHIN_SIGNED_COUPON":"HOLD_DIFFERENCE"});
 if(nx===200&&sign===-1&&side==="TOP"&&kind==="solid"){writeFileSync(resolve(root,"actual-signed-weld-gauge-source.json"),JSON.stringify({...spec,reviewConfirmed:false}));writeFileSync(resolve(root,"actual-signed-weld-gauge-reference.json"),JSON.stringify(r));}
}
writeFileSync(resolve(root,"signed-weld-toe-replay.json"),JSON.stringify(results,null,2));console.log(results);
