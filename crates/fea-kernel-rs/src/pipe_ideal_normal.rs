//! Exact active-set normal contacts, ideal (no finite stiffness) or explicitly finite.
use crate::pipe_exact_constraints::{solve_exact_linear_constraints,ExactConstraintRow,ExactLinearResult};
use faer::sparse::Triplet;
use serde::{Deserialize,Serialize};
use std::collections::{HashSet,HashMap};
#[derive(Clone,Debug,Deserialize,Serialize)]
pub struct IdealNormalContact{pub id:String,pub terms:Vec<(usize,f64)>,pub gap_m:f64,pub bilateral:bool,pub stiffness_nm:Option<f64>}
#[derive(Clone,Debug,Serialize)]
pub struct NormalRecord{pub id:String,pub active:bool,pub normal_force_n:f64,pub clearance_m:f64,pub reaction:Vec<(usize,f64)>,pub stiffness_nm:Option<f64>}
#[derive(Debug,Serialize)]
pub struct NormalContactTrial{pub linear:ExactLinearResult,pub contacts:Vec<NormalRecord>,pub physical_reaction:Vec<f64>,pub free_residual:f64,pub iterations:usize,pub converged:bool}
fn norm(v:&[f64])->f64{v.iter().map(|x|x*x).sum::<f64>().sqrt()}
pub fn solve_exact_normal_contacts(n:usize,k:&[Triplet<usize,usize,f64>],f:&[f64],base:&[ExactConstraintRow],contacts:&[IdealNormalContact],seed:Option<&[bool]>)->Result<NormalContactTrial,String>{
 if f.len()!=n{return Err("Exact normal HOLD: invalid force size".into());}
 let mut ids:HashSet<_>=base.iter().map(|c|&c.id).collect();
 for c in contacts{
  if c.id.is_empty()||!ids.insert(&c.id)||c.terms.is_empty()||c.terms.iter().any(|&(i,v)|i>=n||!v.is_finite())||!c.gap_m.is_finite()||c.gap_m<0.||c.stiffness_nm.is_some_and(|v|!v.is_finite()||v<=0.)||c.bilateral&&c.gap_m!=0.{return Err("Exact normal HOLD: invalid contact identity/gap/stiffness".into());}
 }
 let mut active=contacts.iter().enumerate().map(|(i,c)|c.bilateral||seed.and_then(|s|s.get(i)).copied().unwrap_or(c.gap_m==0.)).collect::<Vec<_>>();
 let mut visited=HashSet::new();let mut attempted=HashSet::new();let tol_n=1e-6;let tol_u=1e-10;
 for iter in 0..100{
  if !visited.insert(active.clone()){return Err("Exact normal HOLD: repeated incompatible contact active set".into());}
  let mut kg=k.to_vec();let mut f_eff=f.to_vec();let mut constraints=base.to_vec();let mut row_index=HashMap::new();
  for(i,c)in contacts.iter().enumerate(){if !active[i]{continue;}let plane=-c.gap_m;
   if let Some(ks)=c.stiffness_nm{for &(a,x) in &c.terms{f_eff[a]+=ks*plane*x;for &(b,y) in &c.terms{if a>=b{kg.push(Triplet::new(a,b,ks*x*y));}}}}
   else{row_index.insert(i,constraints.len());constraints.push(ExactConstraintRow{id:c.id.clone(),terms:c.terms.clone(),value:plane});}
  }
  let linear=match solve_exact_linear_constraints(n,&kg,&f_eff,&constraints){Ok(v)=>v,Err(e)=>{
   let c=contacts.iter().enumerate().filter(|(i,_)|!active[*i]&&!attempted.contains(i)).min_by(|a,b|{let load=|c:&IdealNormalContact|c.terms.iter().map(|&(i,v)|f[i]*v).sum::<f64>();load(a.1).total_cmp(&load(b.1)).then(a.0.cmp(&b.0))});
   if(e.contains("singular")||e.contains("invalid reduced stiffness diagonal"))&&c.is_some(){let (i,_)=c.unwrap();active[i]=true;attempted.insert(i);continue;}return Err(e);
  }};
  if !linear.redundant.is_empty(){return Err("Exact normal HOLD: indeterminate overlapping constraint reaction ownership".into());}
  let records=contacts.iter().enumerate().map(|(i,c)|{
   let closure=c.gap_m+c.terms.iter().map(|&(d,v)|v*linear.displacements[d]).sum::<f64>();
   let force=if !active[i]{0.}else if let Some(ks)=c.stiffness_nm{-ks*closure}else{linear.constraint_reactions[row_index[&i]]};
   NormalRecord{id:c.id.clone(),active:active[i],normal_force_n:force,clearance_m:closure,reaction:c.terms.iter().map(|&(d,v)|(d,v*force)).collect(),stiffness_nm:c.stiffness_nm}
  }).collect::<Vec<_>>();
  if let Some((i,_))=records.iter().enumerate().filter(|(i,v)|active[*i]&&!contacts[*i].bilateral&&v.normal_force_n< -tol_n).min_by(|a,b|a.1.normal_force_n.total_cmp(&b.1.normal_force_n).then(a.0.cmp(&b.0))){active[i]=false;continue;}
  if let Some((i,_))=records.iter().enumerate().filter(|(i,v)|!active[*i]&&v.clearance_m< -tol_u).min_by(|a,b|a.1.clearance_m.total_cmp(&b.1.clearance_m).then(a.0.cmp(&b.0))){active[i]=true;continue;}
  if records.iter().any(|c|c.active&&(c.clearance_m+c.stiffness_nm.map(|v|c.normal_force_n/v).unwrap_or(0.)).abs()>tol_u){return Err("Exact normal HOLD: original contact closure mismatch".into());}
  let mut physical_reaction=vec![0.;n];for(i,row)in base.iter().enumerate(){for &(j,v)in &row.terms{physical_reaction[j]+=v*linear.constraint_reactions[i];}}for c in &records{for &(j,v) in &c.reaction{physical_reaction[j]+=v;}}
  let mut residual=f.iter().zip(&physical_reaction).map(|(a,b)|-a-b).collect::<Vec<_>>();for t in k{residual[t.row]+=t.val*linear.displacements[t.col];if t.row!=t.col{residual[t.col]+=t.val*linear.displacements[t.row];}}
  let free_residual=norm(&residual)/norm(f).max(norm(&physical_reaction)).max(1.);if !free_residual.is_finite()||free_residual>1e-6{return Err("Exact normal HOLD: original physical equilibrium mismatch".into());}
  return Ok(NormalContactTrial{linear,contacts:records,physical_reaction,free_residual,iterations:iter+1,converged:true});
 }
 Err("Exact normal HOLD: iteration limit".into())
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn unilateral_ideal_gap_liftoff_and_explicit_finite_stiffness(){
  let k=[Triplet::new(0,0,100.)];let c=IdealNormalContact{id:"rest".into(),terms:vec![(0,1.)],gap_m:0.02,bilateral:false,stiffness_nm:None};
  let a=solve_exact_normal_contacts(1,&k,&[-7.],&[],&[c.clone()],None).unwrap();assert!((a.linear.displacements[0]+0.02).abs()<1e-14);assert!((a.contacts[0].normal_force_n-5.).abs()<1e-12);assert!(a.contacts[0].clearance_m.abs()<1e-14);
  let b=solve_exact_normal_contacts(1,&k,&[3.],&[],&[c.clone()],Some(&[true])).unwrap();assert!(!b.contacts[0].active);assert!((b.linear.displacements[0]-0.03).abs()<1e-14);
  let x=IdealNormalContact{stiffness_nm:Some(200.),..c.clone()};let d=solve_exact_normal_contacts(1,&k,&[-7.],&[],&[x],None).unwrap();assert!((d.linear.displacements[0]+11./300.).abs()<1e-14);assert!((d.contacts[0].normal_force_n-10./3.).abs()<1e-12);
  let b=IdealNormalContact{gap_m:0.,bilateral:true,..c};let d=solve_exact_normal_contacts(1,&k,&[3.],&[],&[b],None).unwrap();assert!((d.contacts[0].normal_force_n+3.).abs()<1e-12);
 }
}
