//! Native physical shell load controls from explicitly paired CFD wall traction receipts.
use crate::shell_mitc4::{solve_shell_static,ShellStaticConfig,recover_shell_nodal_surface_tensors};
use std::{io::Write,fs::File,path::Path};
#[test]
#[ignore="actual CFD source and independent CalculiX needed"]
fn native_mapped_surface_traction_controls(){
 let root=std::env::var("CA_MAPPED_SHELL_OUTPUT").unwrap();
 for name in ["bodyfit_elbow_8_pressure","bodyfit_elbow_8_total","bodyfit_elbow_12_total","bodyfit_elbow_16_total"]{
  let dir=Path::new(&root).join(name);
  let cfg:ShellStaticConfig=serde_json::from_str(&std::fs::read_to_string(dir.join("shell-config.json")).unwrap()).unwrap();
  assert_eq!(cfg.uniform_pressure_pa,0.);
  let x=solve_shell_static(&cfg).unwrap();assert!(x.max_disp_m.is_finite()&&x.max_von_mises_pa.is_finite());
  let (top,bottom)=recover_shell_nodal_surface_tensors(&cfg.node_coords,&cfg.quad_conn,&vec![cfg.thickness_m;cfg.quad_conn.len()/4],cfg.youngs_modulus_pa,cfg.poissons_ratio,&x.full_disp_f64).unwrap();
  let mut f=File::create(dir.join("native.csv")).unwrap();writeln!(f,"id,ux,uy,uz,top_s11,top_s22,top_t12,bottom_s11,bottom_s22,bottom_t12,vm").unwrap();
  for i in 0..cfg.node_coords.len()/3{let u=&x.full_disp_f64[i*6..i*6+3];writeln!(f,"{},{:.17e},{:.17e},{:.17e},{:.17e},{:.17e},{:.17e},{:.17e},{:.17e},{:.17e},{:.17e}",i+1,u[0],u[1],u[2],top[i][0],top[i][1],top[i][2],bottom[i][0],bottom[i][1],bottom[i][2],x.nodal_von_mises_f32[i]).unwrap();}
  println!("CA-X actual mapped native {} nodes={} Umax={} VMmax={}",name,cfg.node_coords.len()/3,x.max_disp_m,x.max_von_mises_pa);
 }
}
