//! Actual Tet10 analysis of explicit synthetic fused double-fillet T-joint geometry.
//! Same supplied mesh and face tractions independently solved in CalculiX.
use crate::{solver::solve_linear_static,types::{SolveConfig,ElementType,MaterialProps,BoundaryConstraint,SurfaceOrBodyLoad}};
use std::{fs::File,io::Write,path::Path};
#[test]
#[ignore="independent synthetic fillet mesh and CalculiX replay"]
fn native_actual_fillet_gauge_controls(){
 let root=std::env::var("CA_WELD_FILLET_OUTPUT").unwrap();
 for tag in ["2","1","0p5"]{
  let case=Path::new(&root).join(format!("fillet_h{tag}"));
  let read=|name:&str|std::fs::read_to_string(case.join(name)).unwrap().lines().map(|l|l.split(',').map(str::to_string).collect::<Vec<_>>()).collect::<Vec<_>>();
  let coords:Vec<f64>=read("coords.csv").into_iter().flat_map(|r|{assert_eq!(r.len(),3);r.into_iter().map(|s|s.parse().unwrap())}).collect();
  let conn:Vec<u32>=read("conn.csv").into_iter().flat_map(|r|{assert_eq!(r.len(),10);r.into_iter().map(|s|s.parse().unwrap())}).collect();
  let tris:Vec<u32>=read("top-tri6.csv").into_iter().flat_map(|r|{assert_eq!(r.len(),6);r.into_iter().map(|s|s.parse().unwrap())}).collect();
  let fixed:Vec<u32>=read("fixed.csv").into_iter().map(|r|{assert_eq!(r.len(),1);r[0].parse().unwrap()}).collect();
  let gauges=read("gauges.csv");
  let mut csv=File::create(case.join("native-fillet-gauges.csv")).unwrap();
  writeln!(csv,"sign,node,distance_m,sxx,syy,szz,sxy,sxz,syz,ux,uy,uz,force_balance,moment_balance,max_disp_m").unwrap();
  for sign in [1.,-1.]{
   let config=SolveConfig{element_type:ElementType::Tet10,material:MaterialProps{youngs_modulus_pa:200e9,poissons_ratio:0.3,density_kg_m3:7850.,yield_strength_pa:250e6,strength_knockdown:None},constraints:vec![BoundaryConstraint::Fixed{node_indices:fixed.clone()}],loads:vec![SurfaceOrBodyLoad::TotalFaceForce{surface_tris:tris.clone(),nodes_per_tri:6,force_n:[100.*sign,0.,0.]}],thermal_field:None,num_threads:Some(4)};
   let r=solve_linear_static(&coords,&conn,&config).unwrap();
   assert!((r.audit.total_applied_force_n[0]-100.*sign).abs()<1e-8);
   for g in &gauges {let i=g[0].parse::<usize>().unwrap();let v=&r.nodal_stress_tensor_f32[6*i..6*i+6];let u=&r.nodal_disp_f32[3*i..3*i+3];
    // Native [xx,yy,zz,xy,yz,zx] → explicit global [xx,yy,zz,xy,xz,yz].
    writeln!(csv,"{sign},{i},{},{},{},{},{},{},{},{},{},{},{},{},{}",g[1],v[0],v[1],v[2],v[3],v[5],v[4],u[0],u[1],u[2],r.audit.force_balance_rel_error,r.audit.moment_balance_rel_error,r.max_displacement_m).unwrap();
   }
   println!("CA-X solid fillet {tag} sign={sign} nodes={} applied={:?} reaction={:?} force_error={} moment_error={}",coords.len()/3,r.audit.total_applied_force_n,r.audit.total_reaction_force_n,r.audit.force_balance_rel_error,r.audit.moment_balance_rel_error);
  }
 }
}
