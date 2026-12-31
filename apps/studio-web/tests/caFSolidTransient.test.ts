import {it,expect} from "vitest";
import type {SolidTransientInput} from "@g3d/core-contracts";
import {validateSolidTransient} from "../../../packages/solver-fea/src/solidTransient";
it("requires explicit source provenance/review and bounded input before worker admission",()=>{
 const input={sourceId:"synthetic",evidenceRef:"explicit control",reviewConfirmed:true,config:{node_coords:Array.from({length:30},(_,i)=>i*.001),tet10_conn:[0,1,2,3,4,5,6,7,8,9],surface_tri6:[0,1,2,4,5,6],fixed_nodes:[0,1,2],gauge_nodes:[3],dt_s:.001,total_force_history_n:[[0,0,0],[1,0,0]],material:{youngs_modulus_pa:2e11,poissons_ratio:.3,density_kg_m3:7850,yield_strength_pa:250e6},rayleigh_alpha_per_s:0,rayleigh_beta_s:0}} as unknown as SolidTransientInput;
 expect(validateSolidTransient(input)).toBe(input.config);
 expect(()=>validateSolidTransient({...input,reviewConfirmed:false})).toThrow();
 expect(()=>validateSolidTransient({...input,evidenceRef:""})).toThrow();
 expect(()=>validateSolidTransient({...input,config:{...input.config,dt_s:0}})).toThrow();
 expect(()=>validateSolidTransient({...input,config:{...input.config,tet10_conn:[10]}})).toThrow();
});
