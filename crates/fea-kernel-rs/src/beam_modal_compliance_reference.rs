use crate::beam_pipe::{solve_pipe_beam_modal_stable,PipeBeamModalConfig,PipeBeamSegment,PipeBeamSupport};
#[test]
fn supported_wet_beam_compliance_low_modes(){
 let (length,di,t,rho,e)=(2.0_f64,0.04_f64,0.001_f64,7850.0_f64,200e9_f64);
 let d=di+2.*t;let a=std::f64::consts::PI*(d*d-di*di)/4.;let af=std::f64::consts::PI*di*di/4.;let i=std::f64::consts::PI*(d.powi(4)-di.powi(4))/64.;
 for n in [20,40,60,80]{
  for rf in [0.,1000.]{
   let cfg=PipeBeamModalConfig{nodes_m:(0..=n).map(|j|[length*j as f64/n as f64,0.,0.]).collect(),segments:(0..n).map(|j|PipeBeamSegment{start_node:j,end_node:j+1,outer_diameter_mm:d*1000.,wall_thickness_mm:t*1000.,bend_radius_m:None}).collect(),supports:vec![PipeBeamSupport{node_index:0,fixed_dofs:[true;6]}],youngs_modulus_pa:e,poissons_ratio:0.3,metal_density_kg_m3:rho,fluid_density_kg_m3:rf,insulation_mass_kg_m:None,num_modes:2};
   let out=solve_pipe_beam_modal_stable(&cfg).unwrap();
   let expected=1.875104068711961_f64.powi(2)/(2.*std::f64::consts::PI*length*length)*(e*i/(rho*a+rf*af)).sqrt();
   assert!((out.total_mass_kg-(rho*a+rf*af)*length).abs()<1e-10);
   for m in &out.modes{assert!((m.frequency_hz/expected-1.).abs()<0.01,"n={n} rf={rf} f={} expected={expected}",m.frequency_hz);}
   assert!((out.modes[0].frequency_hz/out.modes[1].frequency_hz-1.).abs()<1e-6);
   println!("Stable supported beam n={n} rho={rf} modes={:?} expected={expected}",out.modes.iter().map(|m|m.frequency_hz).collect::<Vec<_>>());
  }
 }
}
