//! Native physical shell load controls from explicitly paired CFD wall traction receipts.
use crate::shell_mitc4::{solve_shell_static,ShellStaticConfig,ShellSupport,ShellNodalLoad,recover_shell_nodal_surface_tensors};
use std::{io::Write,fs::File,path::Path};
#[test]
#[ignore="actual CFD source and independent CalculiX needed"]
fn native_mapped_surface_traction_controls(){
 let root=std::env::var("CA_MAPPED_SHELL_OUTPUT").unwrap();
 for name in ["bodyfit_elbow_8_pressure","bodyfit_elbow_8_total","bodyfit_elbow_12_total","bodyfit_elbow_16_total","bodyfit_elbow_8_pressure_refined","bodyfit_elbow_8_total_refined","bodyfit_elbow_12_total_refined","bodyfit_elbow_16_total_refined"]{
  let dir=Path::new(&root).join(name);
  let lines=|name:&str|std::fs::read_to_string(dir.join(name)).unwrap().lines().map(|l|l.split(',').map(str::to_string).collect::<Vec<_>>()).collect::<Vec<_>>();
  let node_coords=lines("native-coords.csv").into_iter().flat_map(|v|{assert_eq!(v.len(),3);v.into_iter().map(|s|s.parse::<f64>().unwrap())}).collect();
  let quad_conn=lines("native-quads.csv").into_iter().flat_map(|v|{assert_eq!(v.len(),4);v.into_iter().map(|s|s.parse::<u32>().unwrap())}).collect();
  let supports=lines("native-supports.csv").iter().map(|v|{assert_eq!(v.len(),1);ShellSupport{node_index:v[0].parse().unwrap(),fixed_dofs:[true;6]}}).collect();
  let nodal_loads=lines("native-loads.csv").iter().map(|v|{assert_eq!(v.len(),7);let load_6dof=std::array::from_fn(|i|v[i+1].parse::<f64>().unwrap());ShellNodalLoad{node_index:v[0].parse().unwrap(),load_6dof}}).collect();
  let material=lines("native-material.csv");assert_eq!(material.len(),1);assert_eq!(material[0].len(),4);let m:Vec<f64>=material[0].iter().map(|v|v.parse().unwrap()).collect();
  let cfg=ShellStaticConfig{node_coords,quad_conn,thickness_m:m[0],elem_thickness_m:None,youngs_modulus_pa:m[1],poissons_ratio:m[2],density_kg_m3:m[3],supports,uniform_pressure_pa:0.,gravity_m_s2:None,nodal_loads};
  assert_eq!(cfg.uniform_pressure_pa,0.);
  let x=solve_shell_static(&cfg).unwrap();assert!(x.max_disp_m.is_finite()&&x.max_von_mises_pa.is_finite());
  let (top,bottom)=recover_shell_nodal_surface_tensors(&cfg.node_coords,&cfg.quad_conn,&vec![cfg.thickness_m;cfg.quad_conn.len()/4],cfg.youngs_modulus_pa,cfg.poissons_ratio,&x.full_disp_f64).unwrap();
  let mut f=File::create(dir.join("native.csv")).unwrap();writeln!(f,"id,ux,uy,uz,top_s11,top_s22,top_t12,bottom_s11,bottom_s22,bottom_t12,vm").unwrap();
  for i in 0..cfg.node_coords.len()/3{let u=&x.full_disp_f64[i*6..i*6+3];writeln!(f,"{},{:.17e},{:.17e},{:.17e},{:.17e},{:.17e},{:.17e},{:.17e},{:.17e},{:.17e},{:.17e}",i+1,u[0],u[1],u[2],top[i][0],top[i][1],top[i][2],bottom[i][0],bottom[i][1],bottom[i][2],x.nodal_von_mises_f32[i]).unwrap();}
  println!("CA-X actual mapped native {} nodes={} Umax={} VMmax={}",name,cfg.node_coords.len()/3,x.max_disp_m,x.max_von_mises_pa);
 }
}
