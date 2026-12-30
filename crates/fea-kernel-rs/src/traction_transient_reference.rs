use crate::{shell_traction_transient::{Config,solve},shell_mitc4::ShellSupport};
use std::io::Write;
#[test]
#[ignore="actual bounded native history replay"]
fn native_coherent_surface_traction_history(){
 let root=std::path::PathBuf::from(std::env::var("CA_TRANSIENT_OUTPUT").unwrap());
 for name in ["coupon","coupon_fine","coupon_extra","actual","actual_fine"]{
  let p=root.join(name);
  let rows=|file:&str|std::fs::read_to_string(p.join(file)).unwrap().lines().map(|l|l.split(',').map(|x|x.parse::<f64>().unwrap()).collect::<Vec<_>>()).collect::<Vec<_>>();
  let z=rows("settings.csv").remove(0);
  let c=Config{node_coords:rows("coords.csv").remove(0),quad_conn:rows("quads.csv").remove(0).iter().map(|x|*x as u32).collect(),
  thickness_m:z[0],youngs_modulus_pa:z[1],poissons_ratio:z[2],density_kg_m3:z[3],dt_s:z[4],substeps:z[5] as usize,rayleigh_alpha_per_s:z[6],rayleigh_beta_s:z[7],
  supports:rows("supports.csv").remove(0).iter().map(|x|ShellSupport{node_index:*x as usize,fixed_dofs:[true;6]}).collect(),
  loads_6dof:rows("loads.csv"),gauge_nodes:rows("gauges.csv").remove(0).iter().map(|x|*x as usize).collect()};
  let r=solve(&c).unwrap();
  println!("{name}: {} samples, worst residual {}",r.points.len(),r.points.iter().map(|x|x.relative_equation_residual).fold(0.,f64::max));
  // Finite verified f64 arrays formatted as JSON without bringing runtime dependencies into the locked kernel.
  let mut f=std::fs::File::create(p.join("native.json")).unwrap();
  write!(f,"{{\"method\":\"{}\",\"status\":\"{}\",\"points\":[",r.method,r.status).unwrap();
  for (i,q) in r.points.iter().enumerate(){if i>0{write!(f,",").unwrap();}
   write!(f,"{{\"time_from_first_s\":{:?},\"max_displacement_m\":{:?},\"gauge_u_m\":{:?},\"gauge_top_pa\":{:?},\"gauge_bottom_pa\":{:?},\"relative_equation_residual\":{:?}}}",q.time_from_first_s,q.max_displacement_m,q.gauge_u_m,q.gauge_top_pa,q.gauge_bottom_pa,q.relative_equation_residual).unwrap();}
  write!(f,"]}}").unwrap();
 }
}
