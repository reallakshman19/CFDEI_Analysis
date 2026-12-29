use super::*;
const TET4:[f64;12]=[0.,0.,0.,1.,0.,0.,0.,1.,0.,0.,0.,1.];
const TET10:[f64;30]=[0.,0.,0.,1.,0.,0.,0.,1.,0.,0.,0.,1.,0.5,0.,0.,0.5,0.5,0.,0.,0.5,0.,0.,0.,0.5,0.,0.5,0.5,0.5,0.,0.5];
fn material()->ElasticConstants{ElasticConstants{c11:2e9,c12:0.,mu:1e9}}
fn affine_disp(x:&[f64],stretch:f64)->Vec<f64>{x.chunks_exact(3).flat_map(|p|[(stretch-1.)*p[0],0.,0.]).collect()}
#[test]
fn finite_rotation_has_zero_green_strain_for_tet4_and_tet10(){
 let theta=0.9_f64;let (sn,cs)=theta.sin_cos();
 for (x,kind) in [(&TET4[..],ElementType::Tet4),(&TET10[..],ElementType::Tet10)]{
  let u:Vec<_>=x.chunks_exact(3).flat_map(|p|[cs*p[0]-sn*p[1]-p[0],sn*p[0]+cs*p[1]-p[1],0.]).collect();
  let (f,_,vm,energy)=evaluate_tl_control(x,kind,&u,&material()).unwrap();
  assert!(f.iter().all(|x|x.abs()<1e-5));assert!(vm<1e-5);assert!(energy.abs()<1e-14);
 }
}
#[test]
fn affine_stretch_energy_pk2_and_tangent_agree_with_independent_calculus(){
 let stretch=1.15;let e=0.5*(stretch*stretch-1.);let expected_pk2=2e9*e;let expected_energy=0.5*expected_pk2*e/6.;
 for (x,kind) in [(&TET4[..],ElementType::Tet4),(&TET10[..],ElementType::Tet10)]{
  let u=affine_disp(x,stretch);let (f,k,vm,energy)=evaluate_tl_control(x,kind,&u,&material()).unwrap();
  assert!((vm/expected_pk2-1.).abs()<1e-12);assert!((energy/expected_energy-1.).abs()<1e-12);
  let n=u.len();let dir:Vec<_>=(0..n).map(|j|((j as f64+1.)*0.71).sin()).collect();let h=1e-6;
  let plus:Vec<_>=u.iter().zip(&dir).map(|(u,d)|u+h*d).collect();let minus:Vec<_>=u.iter().zip(&dir).map(|(u,d)|u-h*d).collect();
  let (fp,_,_,ep)=evaluate_tl_control(x,kind,&plus,&material()).unwrap();
  let (fm,_,_,em)=evaluate_tl_control(x,kind,&minus,&material()).unwrap();
  let d_force:Vec<_>=(0..n).map(|j|(fp[j]-fm[j])/(2.*h)).collect();
  let k_dir:Vec<f64>=(0..n).map(|i|(0..n).map(|j|k[i*n+j]*dir[j]).sum()).collect();
  let norm=d_force.iter().map(|z|z*z).sum::<f64>().sqrt();
  let tangent_error=d_force.iter().zip(&k_dir).map(|(a,b)|(a-b).powi(2)).sum::<f64>().sqrt()/norm;
  assert!(tangent_error<1e-7,"tangent finite-difference error {tangent_error}");
  let virtual_work=f.iter().zip(&dir).map(|(a,b)|a*b).sum::<f64>();
  assert!(((ep-em)/(2.*h)-virtual_work).abs()/virtual_work.abs().max(1.)<1e-7);
  let inversion=affine_disp(x,-0.1);
  assert!(evaluate_tl_control(x,kind,&inversion,&material()).is_err());
 }
}

#[test]
fn incorrect_last_two_tet10_nodes_rejected(){
 let mut wrong=TET10; for i in 0..3{wrong.swap(24+i,27+i);}
 assert!(evaluate_tl_control(&wrong,ElementType::Tet10,&[0.;30],&material()).is_err());
}
