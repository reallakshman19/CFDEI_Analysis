import type { Vec3 } from "./math3d";
/** Candidate physical static two-port element, SI. Explicit factors, no implied code compliance. */
export type PhysicalPipePath =
  | { kind:"straight"; start_m:Vec3; end_m:Vec3 }
  | { kind:"arc"; start_m:Vec3; end_m:Vec3; center_m:Vec3; normal:Vec3; sweep_rad:number };
export interface PhysicalPipeMemberSpec {
  path:PhysicalPipePath; od_m:number; wall_m:number; end_od_m?:number; end_wall_m?:number;
  youngs_modulus_pa:number; shear_modulus_pa:number;
  in_plane_flexibility:number; out_of_plane_flexibility:number; torsion_flexibility:number;
  uniform_load_n_per_m:Vec3; load_linear_n_per_m?:Vec3; load_quadratic_n_per_m?:Vec3; uniform_axial_strain:number;
}
export interface PhysicalPipeMemberResult {
  physical_length_m:number; flexibility:number[][]; global_stiffness:number[][];
  equivalent_load:number[]; free_tip_motion:number[]; uniform_load_resultant:number[];
}
