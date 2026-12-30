use crate::{solid_traction_transient::{solve,Config},types::MaterialProps};
use std::{path::Path,io::Write};
#[test]
#[ignore="Independent explicit solid fillet geometry and dynamic comparison"]
fn native_dynamic_fillet(){
 let root=std::env::var("CA_F_WELD_OUTPUT").unwrap();
 for tag in ["2","1","0p5"]{
  let dir=Path::new(&root).join(format!("fillet_h{tag}"));
  let read=|name:&str|std::fs::read_to_string(dir.join(name)).unwrap().lines().map(|l|l.split(',').map(str::to_string).collect::<Vec<_>>()).collect::<Vec<_>>();
  let flatten=|name:&str|read(name).into_iter().flatten().map(|x|x.parse::<u32>().unwrap()).collect::<Vec<_>>();
  let coords:Vec<f64>=read("coords.csv").into_iter().flatten().map(|x|x.parse::<f64>().unwrap()).collect();
  let fixed_nodes:Vec<usize>=flatten("fixed.csv").into_iter().map(|x|x as usize).collect();
  let gauge_nodes:Vec<usize>=read("gauges.csv").into_iter().map(|r|r[0].parse::<usize>().unwrap()).collect();
  let conn=flatten("conn.csv");let surf=flatten("top-tri6.csv");
  for sub in [1usize,2]{
   // Exact common physical signed 1 kHz, 2-cycle load, zero initial state.
   let dt=0.0000625/sub as f64;
   let force=(0..=32*sub).map(|i|[100.*(2.*std::f64::consts::PI*1000.*dt*i as f64).sin(),0.,0.]).collect();
   let c=Config{node_coords:coords.clone(),tet10_conn:conn.clone(),surface_tri6:surf.clone(),fixed_nodes:fixed_nodes.clone(),gauge_nodes:gauge_nodes.clone(),material:MaterialProps{youngs_modulus_pa:200e9,poissons_ratio:0.3,density_kg_m3:7850.,yield_strength_pa:250e6,strength_knockdown:None},dt_s:dt,total_force_history_n:force,rayleigh_alpha_per_s:20.,rayleigh_beta_s:1e-6};
   let r=solve(&c).unwrap();
   assert!(r.points.iter().all(|p|p.relative_residual<1e-6));
   let mut f=std::fs::File::create(dir.join(format!("dynamic-native-{sub}.json"))).unwrap();
   write!(f,"{{\"method\":\"{}\",\"status\":\"{}\",\"mass_kg\":{:?},\"dt_s\":{:?},\"loads\":{:?},\"points\":[",r.method,r.status,r.mass_kg,dt,c.total_force_history_n).unwrap();
   for (i,q) in r.points.iter().enumerate(){if i>0{write!(f,",").unwrap()}write!(f,"{{\"time_s\":{:?},\"signed_gauge_stress_pa\":{:?},\"gauge_displacement_m\":{:?},\"relative_residual\":{:?}}}",q.time_s,q.signed_gauge_stress_pa,q.gauge_displacement_m,q.relative_residual).unwrap();}
   write!(f,"]}}").unwrap();
   println!("Actual Tet10 dynamic fillet {tag}, subdivision {sub}, mass {}, {} steps",r.mass_kg,r.points.len());
  }
 }
}
