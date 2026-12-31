import type {Vec3} from "./math3d";
export interface SolidTransientInput {
 sourceId:string;evidenceRef:string;reviewConfirmed:boolean;
 config:{node_coords:number[];tet10_conn:number[];surface_tri6:number[];fixed_nodes:number[];gauge_nodes:number[];
 material:{youngs_modulus_pa:number;poissons_ratio:number;density_kg_m3:number;yield_strength_pa:number};
 dt_s:number;total_force_history_n:Vec3[];rayleigh_alpha_per_s:number;rayleigh_beta_s:number};
}
export interface SolidTransientReceipt {
 method:"DIRECT_TET10_NEWMARK_RAYLEIGH";status:"HOLD_DYNAMIC_WELD_DESIGN_QUALIFICATION";mass_kg:number;
 points:{time_s:number;signed_gauge_stress_pa:[number,number,number,number,number,number][];gauge_displacement_m:Vec3[];relative_residual:number}[];
 input:SolidTransientInput;
}
