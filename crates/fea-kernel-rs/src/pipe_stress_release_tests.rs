use crate::pipe_stress_nl::*;
fn beam(fixed:bool,tee:bool)->NonlinearPipeStressConfig{
 let mut supports=vec![NonlinearPipeSupport::Anchor{node_index:0}];if fixed{supports.push(NonlinearPipeSupport::Anchor{node_index:1});}
 NonlinearPipeStressConfig{rigid_links:vec![],nodes_m:vec![[0.,0.,0.],[8.,0.,0.]],elements:vec![PipeStressElementSpec{id:"beam".into(),start_node:0,end_node:1,outer_diameter_mm:219.1,wall_thickness_mm:8.18,corrosion_allowance_mm:None,fitting_kind:if tee{PipeFittingKind::UnreinforcedTee}else{PipeFittingKind::Straight},bend_radius_m:None,pad_thickness_mm:None,branch_od_mm:if tee{Some(88.9)}else{None},branch_wall_mm:if tee{Some(5.49)}else{None}, fitting_header_od_mm:None,fitting_header_wall_mm:None,pressure_pa:0.,delta_temp_c:0.,fluid_density_kg_m3:0.,component_dry_mass_kg:None,metal_density_kg_m3:None,insulation_mass_kg_m:Some(0.)}],supports,occasional_forces:vec![],youngs_modulus_pa:200e9,poissons_ratio:0.3,metal_density_kg_m3:7850.,thermal_alpha_per_k:12e-6,allowable_sc_pa:1e6,allowable_sh_pa:1e6,cyclic_factor_f:Some(1.),use_liberal_allowable:true,num_modes:Some(2),seismic_accel_g:None,extra_thermal_scale_cases:None}
}
#[test]fn user_uniform_beam_stress_falsifiers(){
 let r=0.2191_f64/2.;let ri=r-0.00818;let a=std::f64::consts::PI*(r*r-ri*ri);let z=std::f64::consts::PI/4.*(r.powi(4)-ri.powi(4))/r;let w=7850.*9.80665*a;
 for fixed in [false,true]{let q=solve_nonlinear_pipe_stress(&beam(fixed,false)).unwrap();let exp=w*64./(if fixed{12.}else{2.})/z/1e6;assert!((q.element_stresses[0].sus_stress_mpa-exp).abs()<1e-5);assert!(!q.passes_b313);}
}
#[test]fn explicit_branch_and_offset(){
 let q=solve_nonlinear_pipe_stress(&beam(false,true)).unwrap();assert!((q.element_stresses[0].flexibility_k-4.888159162711177).abs()<1e-9);assert!((q.max_ope_disp_mm-173.03).abs()<0.06);
 let mut b=beam(false,false);b.nodes_m=vec![[0.,0.,0.],[1.,0.,0.],[8.,0.,0.]];b.rigid_links=vec![PipeRigidLink{id:"offset".into(),master_node:0,slave_node:1}];b.elements[0].start_node=1;b.elements[0].end_node=2;let q=solve_nonlinear_pipe_stress(&b).unwrap();assert!(q.sus_converged&&q.ope_converged&&q.occ_converged);assert_eq!(q.ope_disp_m[1],[0.,0.,0.]);
}
#[test]
fn explicit_dry_mass_replaces_nominal_weight(){
 let mut s=beam(false,false);s.elements[0].component_dry_mass_kg=Some(100.0);
 let r=solve_nonlinear_pipe_stress(&s).unwrap();
 let ro=0.2191_f64/2.;let ri=ro-0.00818;let z=std::f64::consts::PI*(ro.powi(4)-ri.powi(4))/(4.*ro);
 let expected=100.*9.80665/8.*64./(2.*z)/1e6;
 assert!((r.mass_summary.dry_mass_kg-100.).abs()<1e-12);
 assert!((r.mass_summary.weight_n-980.665).abs()<1e-9);
 assert!((r.element_stresses[0].sus_stress_mpa-expected).abs()<1e-6);
}
