// Small independent inertia witness for future shell band-count certification.
// This is not a replacement of the existing sparse shell eigensolver.
use faer::prelude::*;
use faer::{Mat,Side};
use std::collections::HashSet;

#[derive(Debug,Clone,PartialEq,Eq)]
pub struct InertiaWitness {
 pub negative:usize, pub positive:usize, pub indeterminate:usize,
}
impl InertiaWitness {
 pub fn complete(&self)->bool { self.indeterminate==0 }
}

/// A fully assembled symmetric upper-triangle control. Scaling is invariant;
/// eigenvalues near zero are explicitly indeterminate, not regularized to a sign.
/// Larger production systems must use a separately qualified sparse inertia algorithm.
pub fn dense_inertia_witness(n:usize,upper:&[(usize,usize,f64)])->Result<InertiaWitness,String>{
 if n==0 || n>128 {return Err("Dense inertia witness supports 1..128 control DOFs only.".into());}
 let mut seen=HashSet::new();let mut scale=0.0_f64;
 for &(i,j,v) in upper{
   if i>j||j>=n||!v.is_finite()||!seen.insert((i,j)){return Err("Invalid or duplicate symmetric entry.".into());}
   scale=scale.max(v.abs());
 }
 if scale==0.0{return Ok(InertiaWitness{negative:0,positive:0,indeterminate:n});}
 let mut a=Mat::<f64>::zeros(n,n);
 for &(i,j,v) in upper{a[(i,j)]=v/scale;a[(j,i)]=v/scale;}
 let eig=a.self_adjoint_eigen(Side::Lower).map_err(|_|"Independent dense eigen witness failed.")?;
 let values=eig.S().column_vector();
 let tol=128.0*f64::EPSILON*n as f64;
 let mut w=InertiaWitness{negative:0,positive:0,indeterminate:0};
 for i in 0..n{let v=values[i];if !v.is_finite(){return Err("Nonfinite witness eigenvalue.".into());}
 if v< -tol{w.negative+=1;}else if v>tol{w.positive+=1;}else{w.indeterminate+=1;}}
 Ok(w)
}

#[cfg(test)]
mod tests {
 use super::*;
 #[test]
 fn known_spectra_repeated_scaled_and_singular_inertia() {
  // Off-diagonal 2x2 [[0,2],[2,0]] has eigenvalues -2,+2;
  // the diagonal block contributes two repeated +3, one -5 and one zero.
  let entries=[(0,1,2.),(2,2,3.),(3,3,3.),(4,4,-5.),(5,5,0.)];
  for multiplier in [1e-100,1.,1e100]{
   let a:Vec<_>=entries.iter().map(|&(i,j,v)|(i,j,v*multiplier)).collect();
   let w=dense_inertia_witness(6,&a).unwrap();assert_eq!(w,InertiaWitness{negative:2,positive:3,indeterminate:1});assert!(!w.complete());
  }
  assert_eq!(dense_inertia_witness(3,&[]).unwrap().indeterminate,3);
  assert!(dense_inertia_witness(2,&[(0,1,1.),(0,1,1.)]).is_err());
  assert!(dense_inertia_witness(2,&[(2,2,1.)]).is_err());
  assert!(dense_inertia_witness(129,&[]).is_err());
 }
 #[test]
 fn generalized_shifted_sturm_band_known_exact_counts(){
  // K = diag([4,8,8,40]), M = diag([1,2,1,4]); eigenvalues 4,4,8,10.
  let k=[4.,8.,8.,40.];let m=[1.,2.,1.,4.];
  let witness=|shift:f64|{let a:Vec<_>=k.iter().zip(m).enumerate().map(|(i,(x,y))|(i,i,x-shift*y)).collect();dense_inertia_witness(4,&a).unwrap()};
  assert_eq!(witness(3.).negative,0);assert_eq!(witness(5.).negative,2);
  assert_eq!(witness(9.).negative,3);assert_eq!(witness(11.).negative,4);
  assert_eq!(witness(4.).indeterminate,2);assert!(!witness(8.).complete());
 }
 #[test]
 fn symmetrically_coupled_far_offdiagonal_does_not_disappear(){
  // Exchange pairs with remote indices: eigenvalues ±1, ±2, ±3, regardless of permutation.
  let w=dense_inertia_witness(6,&[(0,5,1.),(1,4,2.),(2,3,3.)]).unwrap();
  assert_eq!(w,InertiaWitness{negative:3,positive:3,indeterminate:0});assert!(w.complete());
 }
}
