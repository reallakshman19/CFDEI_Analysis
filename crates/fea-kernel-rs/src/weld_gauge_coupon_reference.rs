//! Idealized welded restraint line (no weld bead/notch) under exact axial + bending
//! stress field, nu=0. Signed physical gauge recovery, not a weld fatigue approval.
use crate::shell_mitc4::{solve_shell_static,ShellStaticConfig,ShellSupport,ShellNodalLoad,recover_shell_nodal_surface_tensors};
use std::{fs::File,io::Write,path::Path};
#[test]
#[ignore="independent solid replay and reviewed gauge records"]
fn native_signed_weld_gauge_coupon(){
 let out=std::env::var("CA_WELD_GAUGE_OUTPUT").unwrap();let t=0.004_f64;let w=0.02_f64;let l=0.08_f64;let ny=4;
 let mut csv=File::create(Path::new(&out).join("native-weld-gauges.csv")).unwrap();writeln!(csv,"nx,sign,side,distance_m,s11_pa,s22_pa,t12_pa,reference_pa").unwrap();
 for nx in [50,100,200]{for sign in [1.,-1.]{
  let mut p=Vec::new();let mut q=Vec::new();let mut supports=Vec::new();let mut loads=Vec::new();let id=|i:usize,j:usize|i*(ny+1)+j;
  for i in 0..=nx{for j in 0..=ny{
   let n=id(i,j);p.extend([l*i as f64/nx as f64,w*(j as f64/ny as f64-0.5),0.]);
   if i==0{supports.push(ShellSupport{node_index:n,fixed_dofs:[true;6]});}
   if i==nx{let a=(if j==0||j==ny{0.5}else{1.})/ny as f64;loads.push(ShellNodalLoad{node_index:n,load_6dof:[sign*1000.*a,0.,0.,0.,sign*1.*a,0.]});}
   if i<nx&&j<ny{q.extend([n,id(i+1,j),id(i+1,j+1),id(i,j+1)].map(|k|k as u32));}
  }}
  let cfg=ShellStaticConfig{node_coords:p.clone(),quad_conn:q.clone(),thickness_m:t,elem_thickness_m:None,youngs_modulus_pa:200e9,poissons_ratio:0.,density_kg_m3:7850.,supports,uniform_pressure_pa:0.,gravity_m_s2:None,nodal_loads:loads};
  let x=solve_shell_static(&cfg).unwrap();let (top,bot)=recover_shell_nodal_surface_tensors(&p,&q,&vec![t;q.len()/4],200e9,0.,&x.full_disp_f64).unwrap();
  for (side,surface,z) in [("TOP",&top,0.5*t),("BOTTOM",&bot,-0.5*t)]{
   let expected=sign*(1000./(w*t)+1.*z/(w*t.powi(3)/12.));
   for dist in [0.4*t,t]{let a=dist/l*nx as f64;let i=a.floor() as usize;let f=a-i as f64;let v=[0,1,2].map(|k|surface[id(i,ny/2)][k]*(1.-f)+surface[id(i+1,ny/2)][k]*f);
    assert!(v.iter().all(|x|x.is_finite()));writeln!(csv,"{nx},{sign},{side},{dist},{},{},{},{expected}",v[0],v[1],v[2]).unwrap();
   }
  }
 }}
}
