// Exact mesh and signed load receipt for independent CalculiX S4 comparison.
// An ignored native integration control is executed by a dedicated CI job.
use crate::tee_shell_mesh::{generate_extended_pipe_tee_mesh,TeeShellMeshConfig};
use crate::shell_mitc4::{solve_shell_static,ShellStaticConfig,ShellNodalLoad};
use std::fs::{create_dir_all,File};use std::io::Write;
#[test]
#[ignore="requires separate external CalculiX replay"]
fn export_tee_flexibility_same_mesh_reference(){
 let root=std::env::var("CA_TEE_CCX_OUTPUT").expect("CA_TEE_CCX_OUTPUT");
 for ratio in [0.5,1.0] {for nc in [24,48,64,96,128]{
  if ratio<1.0 && nc>64 {continue;}
  let name=format!("tee_{}_{}",if ratio<1.0{"reduced"}else{"equal"},nc);
  let dir=std::path::Path::new(&root).join(&name);create_dir_all(&dir).unwrap();
  let c=TeeShellMeshConfig{header_od_mm:508.,header_wall_mm:9.53,header_length_m:1.8,branch_od_mm:(508.-9.53)*ratio+9.53,branch_wall_mm:9.53,branch_length_m:0.9,pad_thickness_mm:None,pad_outer_radius_mm:None,n_circ:Some(nc),n_rings:Some(if nc>64{16}else{8}),n_back:Some(nc/4),n_end:Some(if nc>64{16}else{8}),n_branch:Some(if nc>64{16}else{8})};
  let m=generate_extended_pipe_tee_mesh(&c).unwrap();
  let loads:Vec<_>=m.branch_top_ring.iter().map(|&node_index|ShellNodalLoad{node_index,load_6dof:[0.,1000./nc as f64,0.,0.,0.,0.]}).collect();
  let x=solve_shell_static(&ShellStaticConfig{node_coords:m.node_coords.clone(),quad_conn:m.quad_conn.clone(),thickness_m:0.00953,elem_thickness_m:Some(m.elem_thickness_m.clone()),youngs_modulus_pa:200e9,poissons_ratio:0.3,density_kg_m3:7850.,supports:m.supports.clone(),uniform_pressure_pa:0.,gravity_m_s2:None,nodal_loads:loads.clone()}).unwrap();
  let mut nodes=File::create(dir.join("nodes.csv")).unwrap();writeln!(nodes,"id,x,y,z").unwrap();
  let mut res=File::create(dir.join("native_displacements.csv")).unwrap();writeln!(res,"id,ux,uy,uz").unwrap();
  for (i,p) in m.node_coords.chunks_exact(3).enumerate(){writeln!(nodes,"{},{:.17e},{:.17e},{:.17e}",i+1,p[0],p[1],p[2]).unwrap();let u=&x.full_disp_f64[6*i..6*i+3];writeln!(res,"{},{:.17e},{:.17e},{:.17e}",i+1,u[0],u[1],u[2]).unwrap();}
  let mut elements=File::create(dir.join("elements.csv")).unwrap();writeln!(elements,"id,n1,n2,n3,n4,thickness_m").unwrap();
  for (i,q) in m.quad_conn.chunks_exact(4).enumerate(){writeln!(elements,"{},{},{},{},{},{:.17e}",i+1,q[0]+1,q[1]+1,q[2]+1,q[3]+1,m.elem_thickness_m[i]).unwrap();}
  let mut bc=File::create(dir.join("constraints.csv")).unwrap();writeln!(bc,"node,dof").unwrap();
  for r in &m.supports{for (i,&fixed) in r.fixed_dofs.iter().enumerate(){if fixed{writeln!(bc,"{},{}",r.node_index+1,i+1).unwrap();}}}
  let mut load=File::create(dir.join("loads.csv")).unwrap();writeln!(load,"node,dof,value").unwrap();
  for r in &loads{writeln!(load,"{},2,{:.17e}",r.node_index+1,r.load_6dof[1]).unwrap();}
  let tip=m.branch_top_ring.iter().map(|&i|x.full_disp_f64[6*i+1]).sum::<f64>()/nc as f64;
  assert!(tip.is_finite()&&tip>0.);
  println!("CA-B07 native {name} nodes={} quads={} tip_uy={tip:e}",m.node_coords.len()/3,m.quad_conn.len()/4);
 }}
}
