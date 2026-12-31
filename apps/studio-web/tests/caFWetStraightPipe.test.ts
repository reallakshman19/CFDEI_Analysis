import {it,expect} from "vitest";
import {mkdirSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {prepareWetStraightPipe} from "../../../packages/solver-fea/src/wetStraightPipeModal";
import type {WetStraightPipeSettings} from "@g3d/core-contracts";
const s:WetStraightPipeSettings={lengthM:2,innerDiameterM:.04,thicknessM:.001,youngsModulusPa:200e9,poissonsRatio:.3,steelDensityKgM3:7850,fluidDensityKgM3:1000,axialElements:40,circumferentialElements:24,reviewConfirmed:true,massEvidenceRef:"Synthetic fully filled straight cantilever"};
it("conserves explicit annular and internal fluid mass, rejects unreviewed/non-slender geometry",()=>{
 const p=prepareWetStraightPipe(s);expect(p.steelMassKg).toBeCloseTo(Math.PI*(.042**2-.04**2)/4*7850*2,10);expect(p.fluidMassKg).toBeCloseTo(Math.PI*.04**2/4*1000*2,10);
 expect(p.handWetHz/p.handDryHz).toBeCloseTo(Math.sqrt(p.steelMassKg/(p.steelMassKg+p.fluidMassKg)),12);
 expect(p.dry.quad_conn.length).toBe(40*24*4);expect(p.dry.supports.length).toBe(24);
 expect(()=>prepareWetStraightPipe({...s,reviewConfirmed:false})).toThrow();expect(()=>prepareWetStraightPipe({...s,lengthM:.1})).toThrow();
 const out=process.env.CA_F_WET_OUTPUT;if(out){mkdirSync(out,{recursive:true});for(const n of [20,40,60,80]){const k={...s,axialElements:n},v=prepareWetStraightPipe(k);writeFileSync(resolve(out,"wet-"+n+".json"),JSON.stringify({settings:k,...v}));}}
});
