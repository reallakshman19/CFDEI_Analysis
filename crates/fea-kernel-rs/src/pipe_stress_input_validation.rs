use crate::pipe_stress_nl::{NonlinearPipeStressConfig,NonlinearPipeSupport,PipeFittingKind};
use std::collections::{HashSet,VecDeque};
pub(crate) fn validate_pipe_stress_input(c:&NonlinearPipeStressConfig)->Result<(),String>{
 let pos=|v:f64|v.is_finite()&&v>0.;let nn=|v:f64|v.is_finite()&&v>=0.;
 let n=c.nodes_m.len();let vec_ok=|v:[f64;3]|v.iter().all(|x|x.is_finite());
 let direction_ok=|v:[f64;3]|vec_ok(v)&&v.iter().map(|x|x*x).sum::<f64>()>1e-20;
 if n<2||c.elements.is_empty()||c.nodes_m.iter().any(|x|!vec_ok(*x))||!pos(c.youngs_modulus_pa)||!c.poissons_ratio.is_finite()||c.poissons_ratio<=-1.||c.poissons_ratio>=0.5||!pos(c.metal_density_kg_m3)||!c.thermal_alpha_per_k.is_finite()||!pos(c.allowable_sc_pa)||!pos(c.allowable_sh_pa)||!c.cyclic_factor_f.unwrap_or(1.).is_finite()||!(0.1..=1.2).contains(&c.cyclic_factor_f.unwrap_or(1.))||c.num_modes.is_some_and(|v|v==0)||c.seismic_accel_g.is_some_and(|v|!vec_ok(v))||c.extra_thermal_scale_cases.as_ref().is_some_and(|v|v.iter().any(|x|!x.is_finite())){return Err("Invalid pipe-stress material, allowable, coordinate or load case.".into());}
 let mut ids=HashSet::new();let mut graph=vec![vec![];n];
 for e in &c.elements{
  let corrosion=e.corrosion_allowance_mm.unwrap_or(0.);
  if e.id.trim().is_empty()||!ids.insert(e.id.as_str())||e.start_node>=n||e.end_node>=n||e.start_node==e.end_node||!pos(e.outer_diameter_mm)||!pos(e.wall_thickness_mm)||2.*e.wall_thickness_mm>=e.outer_diameter_mm||!nn(corrosion)||corrosion>=e.wall_thickness_mm||!nn(e.pressure_pa)||!e.delta_temp_c.is_finite()||!nn(e.fluid_density_kg_m3)||!nn(e.insulation_mass_kg_m.unwrap_or(0.))||e.component_dry_mass_kg.is_some_and(|v|!nn(v))||e.metal_density_kg_m3.is_some_and(|v|!pos(v))||e.bend_radius_m.is_some_and(|v|!pos(v))||e.pad_thickness_mm.is_some_and(|v|!nn(v))||e.branch_od_mm.is_some_and(|v|!pos(v))||e.branch_wall_mm.is_some_and(|v|!pos(v))||e.branch_od_mm.zip(e.branch_wall_mm).is_some_and(|(d,t)|2.*t>=d){return Err(format!("Invalid pipe stress element {}",e.id));}
  if e.fitting_header_od_mm.is_some()||e.fitting_header_wall_mm.is_some(){
   let valid=e.fitting_header_od_mm.zip(e.fitting_header_wall_mm).zip(e.branch_od_mm.zip(e.branch_wall_mm)).is_some_and(|((d,t),(b,_))|pos(d)&&pos(t)&&2.*t<d&&b<=d);
   if !valid||!matches!(e.fitting_kind,PipeFittingKind::UnreinforcedTee|PipeFittingKind::ReinforcedTee|PipeFittingKind::ForgedTee|PipeFittingKind::Weldolet){return Err(format!("Invalid fitting header/branch geometry {}",e.id));}
  }
  if e.fitting_kind==PipeFittingKind::WeldingElbow&&!e.bend_radius_m.is_some_and(pos){return Err(format!("Elbow {} requires bend radius.",e.id));}
  let a=c.nodes_m[e.start_node];let b=c.nodes_m[e.end_node];if (0..3).map(|k|(a[k]-b[k]).powi(2)).sum::<f64>()<=1e-12{return Err(format!("Coincident pipe endpoints {}",e.id));}
  graph[e.start_node].push(e.end_node);graph[e.end_node].push(e.start_node);
 }
 let mut slaves=HashSet::new();
 for e in &c.rigid_links{
  if e.id.trim().is_empty()||!ids.insert(e.id.as_str())||e.master_node>=n||e.slave_node>=n||e.master_node==e.slave_node||!slaves.insert(e.slave_node){return Err("Invalid rigid pipe offset.".into());}
  let a=c.nodes_m[e.master_node];let b=c.nodes_m[e.slave_node];if (0..3).map(|k|(a[k]-b[k]).powi(2)).sum::<f64>()<=1e-16{return Err("Coincident rigid pipe offset.".into());}
  graph[e.master_node].push(e.slave_node);graph[e.slave_node].push(e.master_node);
 }
 if c.rigid_links.iter().any(|x|slaves.contains(&x.master_node)){return Err("Chained or cyclic rigid pipe offsets not qualified.".into());}
 let mut anchors=HashSet::new();
 for s in &c.supports{
  let (i,valid)=match *s{
   NonlinearPipeSupport::Anchor{node_index}=>{anchors.insert(node_index);(node_index,true)},
   NonlinearPipeSupport::RestY{node_index,gap_m,friction_mu,stiffness_n_m}=>(node_index,nn(gap_m)&&nn(friction_mu)&&!stiffness_n_m.is_some_and(|x|!pos(x))),
   NonlinearPipeSupport::GuideGap{node_index,direction,gap_m,stiffness_n_m}=>(node_index,direction_ok(direction)&&nn(gap_m)&&!stiffness_n_m.is_some_and(|x|!pos(x))),
   NonlinearPipeSupport::LimitStop{node_index,direction,pos_gap_m,neg_gap_m,stiffness_n_m}=>(node_index,direction_ok(direction)&&nn(pos_gap_m)&&!neg_gap_m.is_some_and(|x|!nn(x))&&!stiffness_n_m.is_some_and(|x|!pos(x))),
   NonlinearPipeSupport::SpringHanger{node_index,cold_load_n,spring_rate_n_m}=>(node_index,nn(cold_load_n)&&pos(spring_rate_n_m)),
  };if i>=n||!valid||slaves.contains(&i){return Err("Invalid pipe stress support/index or rigid slave support.".into());}
 }
 let mut seen=vec![false;n];for i in 0..n{if seen[i]{continue;}let mut connected_anchor=false;let mut q=VecDeque::from([i]);seen[i]=true;while let Some(v)=q.pop_front(){connected_anchor|=anchors.contains(&v);for &j in &graph[v]{if !seen[j]{seen[j]=true;q.push_back(j);}}}if !connected_anchor||graph[i].is_empty(){return Err("Each connected pipe system requires an explicit anchor and connected elements.".into());}}
 for f in &c.occasional_forces{if f.node_index>=n||!vec_ok(f.force_n){return Err("Invalid occasional force/index.".into());}}
 Ok(())
}
