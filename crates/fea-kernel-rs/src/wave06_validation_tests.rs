use crate::modal_transient::{ModalTransientConfig,ModalTransientModeInput,solve_modal_transient_newmark};
use crate::psd::{ModalPsdFatigueConfig,PsdModeInput,PsdAnchorPoint,solve_modal_psd_fatigue};
use crate::fatigue::{Bs7608WeldClass,WeldFatigueConfig,evaluate_weld_fatigue};
use crate::shell_mitc4::{ShellModalConfig,ShellSupport,solve_shell_modal,HotspotExtrapConfig,extrapolate_weld_hotspot_stress};
#[test]fn strict_dynamic_inputs_and_signed_step(){
 let mode=ModalTransientModeInput{frequency_hz:5.,damping_ratio:0.05,modal_mass_kg:2.,force_participation:1.,disp_scale:1.,stress_scale_pa:1e6};
 let cfg=ModalTransientConfig{modes:vec![mode.clone()],dt_s:0.0025,force_history_n:vec![-10.;401]};
 let out=solve_modal_transient_newmark(&cfg).unwrap();assert!(out.history[200].displacement_m<0.);
 for i in 0..3{let mut c=cfg.clone();if i==0{c.modes[0].modal_mass_kg=0.;}else if i==1{c.modes[0].frequency_hz=0.;}else{c.modes[0].damping_ratio=-0.1;}assert!(solve_modal_transient_newmark(&c).is_err());}
}
#[test]fn strict_psd_and_zero_exposure_with_full_band(){
 let cfg=ModalPsdFatigueConfig{modes:vec![PsdModeInput{frequency_hz:5.,damping_ratio:0.05,modal_mass_kg:2.,modal_participation:1.,modal_stress_pa:1e8}],
 input_psd:vec![PsdAnchorPoint{frequency_hz:0.,psd_value:4.},PsdAnchorPoint{frequency_hz:7.1234,psd_value:4.},PsdAnchorPoint{frequency_hz:100.,psd_value:4.}],freq_min_hz:0.,freq_max_hz:100.,num_freq_steps:1000,weld_class:Bs7608WeldClass::D,scf:Some(1.),wall_thickness_mm:10.,exposure_hours:0.};
 let r=solve_modal_psd_fatigue(&cfg).unwrap();assert_eq!(r.dirlik_damage,0.);assert_eq!(r.rayleigh_damage,0.);assert!(r.spectrum.len()>1000);assert!(r.spectrum.iter().any(|p|(p.frequency_hz-7.1234).abs()<1e-9));
 for i in 0..4{let mut c=cfg.clone();match i{0=>c.input_psd[0].psd_value=-1.,1=>c.exposure_hours=-1.,2=>c.modes[0].modal_mass_kg=0.,_=>c.input_psd[1].frequency_hz=0.}assert!(solve_modal_psd_fatigue(&c).is_err());}
}
#[test]fn fatigue_domain_and_signed_hotspot(){
 let cfg=WeldFatigueConfig{weld_class:Bs7608WeldClass::D,cyclic_stress_amplitude_pa:50e6,scf:Some(1.),frequency_hz:5.,wall_thickness_mm:10.,design_life_years:Some(20.)};
 for i in 0..3{let mut c=cfg.clone();match i{0=>c.scf=Some(-1.),1=>c.wall_thickness_mm=-10.,_=>c.design_life_years=Some(-20.)}assert!(evaluate_weld_fatigue(&c).is_err());}
 let h=extrapolate_weld_hotspot_stress(&HotspotExtrapConfig{sigma_04t_pa:-104e6,sigma_10t_pa:-80e6,sigma_09t_pa:None,sigma_14t_pa:None});
 assert!((h.linear_hotspot_pa/1e6+120.08).abs()<1e-6);
}
#[test]fn shell_modal_full_mass_evidence_on_cantilever_strip(){
 let (nx,ny)=(16usize,2usize);let mut coords=vec![];let mut quads=vec![];let mut supports=vec![];
 let idx=|i:usize,j:usize|j*(nx+1)+i;
 for j in 0..=ny{for i in 0..=nx{coords.extend_from_slice(&[i as f64/nx as f64,0.1*j as f64/ny as f64,0.]);if i==0{supports.push(ShellSupport{node_index:idx(i,j),fixed_dofs:[true;6]});}}}
 for j in 0..ny{for i in 0..nx{quads.extend([idx(i,j),idx(i+1,j),idx(i+1,j+1),idx(i,j+1)].map(|v|v as u32));}}
 let cfg=ShellModalConfig{node_coords:coords,quad_conn:quads,thickness_m:0.01,elem_thickness_m:None,youngs_modulus_pa:200e9,poissons_ratio:0.,density_kg_m3:7850.,supports,num_modes:4,shift_freq_hz:None,max_iterations:Some(60),rel_tol:Some(1e-8)};
 let r=solve_shell_modal(&cfg).unwrap();assert_eq!(r.dof_count,6*(nx+1)*(ny+1));assert!((r.total_mass_kg-7.85).abs()<1e-8);assert!(r.iterations>0&&r.iterations<=60);
 let expected=1.875104068711961_f64.powi(2)/(2.*std::f64::consts::PI)*(200e9*0.01_f64.powi(2)/(12.*7850.)).sqrt();
 assert!((r.modes[0].frequency_hz/expected-1.).abs()<0.1,"actual {} expected {}",r.modes[0].frequency_hz,expected);
 for i in 0..3{let sum:f64=r.modes.iter().map(|m|m.effective_mass_ratio[i]).sum();assert!(sum>=0.&&sum<=1.00001,"direction {i} sum {sum}");}
 assert!(r.modes[0].effective_mass_ratio[2]>0.5);assert!(r.modes[0].residual_norm<1e-3);
}
