import {it,expect} from "vitest";
import {mkdirSync,writeFileSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createPulseTransferControl} from "../../../packages/solver-fea/src/pulseTransferControl";
import {auditTractionImpulse} from "../../../packages/solver-fea/src/tractionImpulse";
import {solvePulseBeamControl} from "../../../packages/solver-fea/src/pulseBeamControl";
import {prepareSurfaceTractionDynamic} from "../../../packages/solver-fea/src/surfaceTractionDynamic";
import {validateSolidTransient} from "../../../packages/solver-fea/src/solidTransient";
import type {Vec3} from "@g3d/core-contracts";
const close=(a:Vec3,b:Vec3)=>a.forEach((x,i)=>expect(x).toBeCloseTo(b[i],12));
it("matches independent signed force, moment and impulse and falsifies origin, orientation and missing sample errors",()=>{
 for(const sign of [1,-1] as const)for(const origin of [0,.1])for(const n of [16,32,64,128]){
  const c=createPulseTransferControl(sign,origin,n),r=auditTractionImpulse(c.history),mid=r.samples[n/2];
  close(mid.targetForceN,[0,10*sign,0]);close(mid.targetMomentNm,[0,0,10*(.25-origin)*sign]);
  close(r.targetImpulseNs,[0,.02*sign,0]);close(r.targetMomentImpulseNms,[0,0,.02*(.25-origin)*sign]);
  expect(r.maxForceResidualRelative).toBeLessThan(1e-10);expect(r.maxMomentResidualRelative).toBeLessThan(1e-10);
  expect(r.maxVirtualWorkResidualRelative).toBeLessThan(1e-10);
 }
 const h=createPulseTransferControl(1,0).history;
 const wrong=structuredClone(h);wrong.base.momentOriginM[0]=.1;expect(()=>auditTractionImpulse(wrong)).toThrow(/reference/);
 const reversed=structuredClone(h);reversed.frames[16].faceForcesN=reversed.frames[16].faceForcesN.map(f=>f.map(v=>-v) as Vec3);expect(()=>auditTractionImpulse(reversed)).toThrow(/reference/);
 const gapped=structuredClone(h);gapped.frames[2].faceForcesN.pop();expect(()=>auditTractionImpulse(gapped)).toThrow(/Missing/);
 const dup=structuredClone(h);dup.frames[1].timeS=dup.frames[0].timeS;expect(()=>auditTractionImpulse(dup)).toThrow(/time/);
});
it("uses actual beam FE, collectively mapped shell loads and exterior-solid mesh with independently checked loaded area and centroid",()=>{
 const c=createPulseTransferControl(1,0),shell=prepareSurfaceTractionDynamic(c.history,c.shellSettings),solid=validateSolidTransient(c.solidInput);
 const b=solvePulseBeamControl(1,32),br=solvePulseBeamControl(-1,32);
 const L=.25,I=.1*.01**3/12,a=.15;
 const expected=100/(6*200e9*I)*(L*L**3-L**4/4-(L*a**3-a**4/4));
 expect(b.staticTipAtPeakM).toBeCloseTo(expected,12);
 expect(b.points.some(p=>p.tipYDisplacementM>0)).toBe(true);expect(Math.max(...b.points.map(p=>p.relativeResidual))).toBeLessThan(1e-6);
 b.points.forEach((p,i)=>expect(p.tipYDisplacementM).toBeCloseTo(-br.points[i].tipYDisplacementM,12));
 expect(shell.config.loads_6dof[16].filter((_,i)=>i%6===1).reduce((s,v)=>s+v,0)).toBeCloseTo(10,12);
 close(solid.total_force_history_n[16],[0,10,0]);
 let area=0,mx=0;const p=(i:number)=>solid.node_coords.slice(3*i,3*i+3);
 for(let i=0;i<solid.surface_tri6.length;i+=6){
  const [a,b,c]=solid.surface_tri6.slice(i,i+3).map(p);const ar=Math.abs((a[0]-c[0])*(b[2]-c[2])-(b[0]-c[0])*(a[2]-c[2]))/2;
  area+=ar;mx+=ar*(a[0]+b[0]+c[0])/3;expect(a[1]+b[1]+c[1]).toBeCloseTo(0,12);
 }
 expect(area).toBeCloseTo(.01,12);expect(mx/area).toBeCloseTo(.25,12);
 const output=process.env.CA_G_PULSE_OUTPUT;if(output){
  mkdirSync(output,{recursive:true});
  for(const n of [32,64,128,256,512,1024])writeFileSync(resolve(output,"beam-"+n+".json"),JSON.stringify(solvePulseBeamControl(1,n)));
  for(const sign of [1,-1] as const)for(const n of [32,64,128]){
   const f=createPulseTransferControl(sign,sign>0?0:.1,n);
   writeFileSync(resolve(output,`pulse-${sign}-${n}.json`),JSON.stringify({control:f,audit:auditTractionImpulse(f.history),shell:prepareSurfaceTractionDynamic(f.history,f.shellSettings).config}));
  }
 }
});

it.skipIf(!process.env.CA_G_ACTUAL_SOURCE)("can audit a supplied actual earlier FVM history without relabeling its source or assuming structural transfer",()=>{
 const input=process.env.CA_G_ACTUAL_SOURCE;if(!input)return;
 const history=JSON.parse(readFileSync(input,"utf8"));
 const r=auditTractionImpulse(history);
 expect(r.samples.length).toBe(history.frames.length);expect(r.maxForceResidualRelative).toBeLessThan(1e-10);
 expect(r.maxMomentResidualRelative).toBeLessThan(1e-10);expect(r.status).toBe("HOLD_MULTIPHASE_SOURCE_AND_FATIGUE");
 if(process.env.CA_G_PULSE_OUTPUT)writeFileSync(resolve(process.env.CA_G_PULSE_OUTPUT,"actual-prior-fvm-impulse.json"),JSON.stringify(r));
});
