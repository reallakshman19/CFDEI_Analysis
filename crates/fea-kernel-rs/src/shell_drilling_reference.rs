//! Rigid spin is an exact falsifier for independent absolute drilling penalty.
use crate::shell_mitc4::{compute_mitc4_element_km,compute_mitc4_element_km_objective};
#[test]
fn shell_objective_drilling_rigid_spin(){
 let p=[[0.,0.,0.],[0.1,0.,0.],[0.1,0.05,0.],[0.,0.05,0.]];
 let mut u=[0.;24];for (i,v) in p.iter().enumerate(){u[i*6]=-v[1];u[i*6+1]=v[0];u[i*6+5]=1.;}
 let (k,_,_,_)=compute_mitc4_element_km(&p,0.001,200e9,0.3,7850.).unwrap();
 let (j,_,_,_)=compute_mitc4_element_km_objective(&p,0.001,200e9,0.3,7850.).unwrap();
 let en=|m:&[[f64;24];24]|(0..24).map(|i|u[i]*(0..24).map(|j|m[i][j]*u[j]).sum::<f64>()).sum::<f64>()/2.;
 println!("Rigid spin energy old={} objective={}",en(&k),en(&j));assert!(en(&k)>1.);assert!(en(&j).abs()<1e-7*en(&k));
}
