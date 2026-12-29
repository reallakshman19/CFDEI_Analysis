//! Exact active-set normal contacts, ideal (no finite stiffness) or explicitly finite.
use crate::pipe_exact_constraints::{PreparedExactSystem,ExactConstraintRow,ExactLinearResult};
use faer::sparse::Triplet;
use serde::{Deserialize,Serialize};
use std::collections::{HashSet,HashMap};
use crate::pipe_coupled_disk::{solve_coupled_ideal_disk,CoupledDiskRow};
#[derive(Clone,Debug,Deserialize,Serialize)]
pub struct IdealFrictionState{pub mu:f64,pub tangents:[Vec<(usize,f64)>;2],pub reference_m:[f64;2],pub initial_force_n:[f64;2]}
#[derive(Clone,Debug,Deserialize,Serialize)]
pub struct IdealNormalContact{pub id:String,pub terms:Vec<(usize,f64)>,pub gap_m:f64,pub bilateral:bool,pub stiffness_nm:Option<f64>,pub friction:Option<IdealFrictionState>}
#[derive(Clone,Debug,Serialize)]
pub struct NormalRecord{pub id:String,pub active:bool,pub normal_force_n:f64,pub clearance_m:f64,pub reaction:Vec<(usize,f64)>,pub stiffness_nm:Option<f64>,pub friction_n:[f64;2],pub relative_tangent_m:[f64;2],pub reference_m:[f64;2],pub mode:String}
#[derive(Debug,Serialize)]
pub struct NormalContactTrial{pub linear:ExactLinearResult,pub contacts:Vec<NormalRecord>,pub physical_reaction:Vec<f64>,pub free_residual:f64,pub iterations:usize,pub converged:bool}
fn row_dot(t:&[(usize,f64)],u:&[f64])->f64{t.iter().map(|&(i,v)|v*u[i]).sum()}
fn norm(v:&[f64])->f64{v.iter().map(|x|x*x).sum::<f64>().sqrt()}
pub fn solve_exact_normal_contacts(n:usize,k:&[Triplet<usize,usize,f64>],f:&[f64],base:&[ExactConstraintRow],contacts:&[IdealNormalContact],seed:Option<&[bool]>)->Result<NormalContactTrial,String>{
 if f.len()!=n{return Err("Exact normal HOLD: invalid force size".into());}
 let mut ids:HashSet<_>=base.iter().map(|c|&c.id).collect();
 for c in contacts{
  if c.id.is_empty()||!ids.insert(&c.id)||c.terms.is_empty()||c.terms.iter().any(|&(i,v)|i>=n||!v.is_finite())||!c.gap_m.is_finite()||c.gap_m<0.||c.stiffness_nm.is_some_and(|v|!v.is_finite()||v<=0.)||c.bilateral&&c.gap_m!=0.{return Err("Exact normal HOLD: invalid contact identity/gap/stiffness".into());}
  if c.friction.as_ref().is_some_and(|v|!v.mu.is_finite()||v.mu<=0.||c.stiffness_nm.is_some()||!v.reference_m.iter().chain(&v.initial_force_n).all(|x|x.is_finite())||v.tangents.iter().any(|t|t.is_empty()||t.iter().any(|&(i,x)|i>=n||!x.is_finite()))){return Err("Ideal Coulomb HOLD: invalid reviewed friction".into());}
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
  let prepared_result=PreparedExactSystem::new(n,&kg,&constraints).and_then(|p|p.solve(&f_eff,false).map(|v|(p,v)));
  let (prepared,mut linear)=match prepared_result{Ok(v)=>v,Err(e)=>{
   let c=contacts.iter().enumerate().filter(|(i,_)|!active[*i]&&!attempted.contains(i)).min_by(|a,b|{let load=|c:&IdealNormalContact|c.terms.iter().map(|&(i,v)|f[i]*v).sum::<f64>();load(a.1).total_cmp(&load(b.1)).then(a.0.cmp(&b.0))});
   if(e.contains("singular")||e.contains("invalid reduced stiffness diagonal"))&&c.is_some(){let (i,_)=c.unwrap();active[i]=true;attempted.insert(i);continue;}return Err(e);
  }};
  if !linear.redundant.is_empty(){return Err("Exact normal HOLD: indeterminate overlapping constraint reaction ownership".into());}
  let bearing=contacts.iter().enumerate().filter_map(|(i,c)|if active[i]{c.friction.as_ref().map(|fr|(i,c,fr))}else{None}).collect::<Vec<_>>();
  let mut friction_by_contact=HashMap::new();
  if !bearing.is_empty(){
   let tangents=bearing.iter().flat_map(|(_,_,fr)|fr.tangents.iter()).collect::<Vec<_>>();
   let mut cols:Vec<(Vec<f64>,Vec<f64>)>=Vec::new();for t in &tangents{let mut rhs=vec![0.;n];for &(d,v) in t.iter(){rhs[d]+=1000.*v;}let inc=prepared.solve(&rhs,true)?;cols.push((tangents.iter().map(|t|row_dot(t,&inc.displacements)/1000.).collect(),bearing.iter().map(|(i,_,_)|inc.constraint_reactions[row_index[i]]/1000.).collect()));}
   let disk=bearing.iter().enumerate().map(|(i,(index,c,fr))|CoupledDiskRow{mu:fr.mu,bilateral:c.bilateral,normal_at_zero:linear.constraint_reactions[row_index[index]],normal_sensitivity:cols.iter().map(|c|c.1[i]).collect(),tangential_at_zero:[0,1].map(|j|row_dot(&fr.tangents[j],&linear.displacements)-fr.reference_m[j]),tangent_x:cols.iter().map(|c|c.0[2*i]).collect(),tangent_y:cols.iter().map(|c|c.0[2*i+1]).collect()}).collect::<Vec<_>>();
   let initial=bearing.iter().flat_map(|(_,_,fr)|fr.initial_force_n).collect::<Vec<_>>();
   let(solution,_,_)=solve_coupled_ideal_disk(&disk,&initial,100)?;
   let mut delta=vec![0.;n];for(i,(index,_,fr))in bearing.iter().enumerate(){let force=[solution[2*i],solution[2*i+1]];friction_by_contact.insert(*index,force);for(j,t)in fr.tangents.iter().enumerate(){for &(d,v)in t{delta[d]+=force[j]*v;}}}
   let inc=prepared.solve(&delta,true)?;for(i,v)in inc.displacements.iter().enumerate(){linear.displacements[i]+=v;}for(i,v)in inc.constraint_reactions.iter().enumerate(){linear.constraint_reactions[i]+=v;}
  }
  let records=contacts.iter().enumerate().map(|(i,c)|{
   let closure=c.gap_m+row_dot(&c.terms,&linear.displacements);let force=if !active[i]{0.}else if let Some(ks)=c.stiffness_nm{-ks*closure}else{linear.constraint_reactions[row_index[&i]]};
   let friction_n=friction_by_contact.get(&i).copied().unwrap_or([0.;2]);let tangent=c.friction.as_ref().map(|fr|[0,1].map(|j|row_dot(&fr.tangents[j],&linear.displacements))).unwrap_or([0.;2]);
   let relative_tangent_m=c.friction.as_ref().map(|fr|[0,1].map(|j|tangent[j]-fr.reference_m[j])).unwrap_or([0.;2]);let mode=if !active[i]{"OPEN"}else if c.friction.is_none(){"NORMAL"}else if norm(&relative_tangent_m)<=tol_u{"STICK"}else{"SLIP"};
   let reference_m=if mode=="STICK"{c.friction.as_ref().unwrap().reference_m}else{tangent};let mut reaction=c.terms.iter().map(|&(d,v)|(d,v*force)).collect::<Vec<_>>();
   if let Some(fr)=&c.friction{for(j,t)in fr.tangents.iter().enumerate(){for &(d,v)in t{reaction.push((d,v*friction_n[j]));}}}
   NormalRecord{id:c.id.clone(),active:active[i],normal_force_n:force,clearance_m:closure,reaction,stiffness_nm:c.stiffness_nm,friction_n,relative_tangent_m,reference_m,mode:mode.into()}
  }).collect::<Vec<_>>();
  if let Some((i,_))=records.iter().enumerate().filter(|(i,v)|active[*i]&&!contacts[*i].bilateral&&v.normal_force_n< -tol_n).min_by(|a,b|a.1.normal_force_n.total_cmp(&b.1.normal_force_n).then(a.0.cmp(&b.0))){active[i]=false;continue;}
  if let Some((i,_))=records.iter().enumerate().filter(|(i,v)|!active[*i]&&v.clearance_m< -tol_u).min_by(|a,b|a.1.clearance_m.total_cmp(&b.1.clearance_m).then(a.0.cmp(&b.0))){active[i]=true;continue;}
  if records.iter().any(|c|c.active&&(c.clearance_m+c.stiffness_nm.map(|v|c.normal_force_n/v).unwrap_or(0.)).abs()>tol_u){return Err("Exact normal HOLD: original contact closure mismatch".into());}
  for(i,r)in records.iter().enumerate(){if !r.active{continue;}let Some(fr)=&contacts[i].friction else{continue;};let cap=fr.mu*if contacts[i].bilateral{r.normal_force_n.abs()}else{r.normal_force_n.max(0.)};let mag=norm(&r.friction_n);let slip=norm(&r.relative_tangent_m);if mag>cap+tol_n||slip>tol_u&&norm(&[0,1].map(|j|r.friction_n[j]+cap*r.relative_tangent_m[j]/slip))>tol_n{return Err("Ideal Coulomb HOLD: current-normal disk or signed slip residual failed".into());}}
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
  let k=[Triplet::new(0,0,100.)];let c=IdealNormalContact{id:"rest".into(),terms:vec![(0,1.)],gap_m:0.02,bilateral:false,stiffness_nm:None,friction:None};
  let a=solve_exact_normal_contacts(1,&k,&[-7.],&[],&[c.clone()],None).unwrap();assert!((a.linear.displacements[0]+0.02).abs()<1e-14);assert!((a.contacts[0].normal_force_n-5.).abs()<1e-12);assert!(a.contacts[0].clearance_m.abs()<1e-14);
  let b=solve_exact_normal_contacts(1,&k,&[3.],&[],&[c.clone()],Some(&[true])).unwrap();assert!(!b.contacts[0].active);assert!((b.linear.displacements[0]-0.03).abs()<1e-14);
  let x=IdealNormalContact{stiffness_nm:Some(200.),..c.clone()};let d=solve_exact_normal_contacts(1,&k,&[-7.],&[],&[x],None).unwrap();assert!((d.linear.displacements[0]+11./300.).abs()<1e-14);assert!((d.contacts[0].normal_force_n-10./3.).abs()<1e-12);
  let b=IdealNormalContact{gap_m:0.,bilateral:true,..c};let d=solve_exact_normal_contacts(1,&k,&[3.],&[],&[b],None).unwrap();assert!((d.contacts[0].normal_force_n+3.).abs()<1e-12);
 }
 #[test]fn exact_ideal_contact_accepted_memory_and_reversal(){
  let k=[Triplet::new(0,0,100.),Triplet::new(1,1,200.),Triplet::new(2,2,100.)];
  let mut c=IdealNormalContact{id:"rest".into(),terms:vec![(1,1.)],gap_m:0.,bilateral:false,stiffness_nm:None,friction:Some(IdealFrictionState{mu:0.3,tangents:[vec![(0,1.)],vec![(2,1.)]],reference_m:[0.;2],initial_force_n:[0.;2]})};
  let cases=[([10.,-100.,0.],"STICK",0.,-10.),([100.,-100.,0.],"SLIP",0.7,-30.),([60.,-100.,0.],"STICK",0.7,10.),([0.,-100.,0.],"SLIP",0.3,30.),([0.,10.,0.],"OPEN",0.,0.)];
  let mut active=None;for(force,mode,u,t)in cases{let r=solve_exact_normal_contacts(3,&k,&force,&[],&[c.clone()],active.as_ref().map(|x:&Vec<bool>|x.as_slice())).unwrap();let rec=&r.contacts[0];assert_eq!(rec.mode,mode);assert!((r.linear.displacements[0]-u).abs()<1e-9&& (rec.friction_n[0]-t).abs()<1e-8&&r.free_residual<1e-9);let fr=c.friction.as_mut().unwrap();fr.reference_m=rec.reference_m;fr.initial_force_n=rec.friction_n;active=Some(vec![rec.active]);}
 }

}
