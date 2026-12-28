use crate::acoustic_network::AcousticNetworkConfig;
use std::collections::{HashSet,VecDeque};
pub fn validate_acoustic_input(cfg:&AcousticNetworkConfig)->Result<(),String>{
 let n=cfg.nodes.len();let positive=|v:f64|v.is_finite()&&v>0.;let nonnegative=|v:f64|v.is_finite()&&v>=0.;
 if n<2||cfg.pipes.is_empty()||cfg.sources.is_empty()||!positive(cfg.fluid_density_kg_m3)||!(cfg.speed_of_sound_m_s.is_finite()&&cfg.speed_of_sound_m_s>10.)||!positive(cfg.line_pressure_pa)||
    !nonnegative(cfg.kinematic_viscosity_m2_s.unwrap_or(1.2e-5))||!positive(cfg.freq_min_hz)||!positive(cfg.freq_max_hz)||cfg.freq_max_hz<=cfg.freq_min_hz||
    !(1..=2000).contains(&cfg.num_freq_steps)||cfg.discrete_freqs_hz.iter().any(|v|!positive(*v)){
  return Err("Invalid acoustic fluid properties, positive frequency sweep, source or topology.".into());
 }
 let mut ids=HashSet::new();let mut graph=vec![vec![];n];
 for node in &cfg.nodes{
  if node.id.trim().is_empty()||!ids.insert(node.id.as_str())||node.position_m.iter().any(|v|!v.is_finite())||!["internal","open","closed","anechoic"].contains(&node.bc_kind.as_str())||
    node.anechoic_id_mm.is_some_and(|v|!positive(v))||node.bottle_volume_m3.is_some_and(|v|!nonnegative(v))||node.dead_leg.is_some_and(|v|!positive(v[0])||!positive(v[1])){
   return Err(format!("Invalid or duplicate acoustic node {}",node.id));
  }
 }
 ids.clear();
 for pipe in &cfg.pipes{
  if pipe.id.trim().is_empty()||!ids.insert(pipe.id.as_str())||pipe.start_node>=n||pipe.end_node>=n||pipe.start_node==pipe.end_node||!positive(pipe.inner_diameter_mm)||!nonnegative(pipe.damping_factor.unwrap_or(0.012))||pipe.length_override_m.is_some_and(|v|!positive(v)){
   return Err(format!("Invalid acoustic pipe {}",pipe.id));
  }
  let (a,b)=(pipe.start_node,pipe.end_node);let p=cfg.nodes[a].position_m;let q=cfg.nodes[b].position_m;
  let len=((p[0]-q[0]).powi(2)+(p[1]-q[1]).powi(2)+(p[2]-q[2]).powi(2)).sqrt();
  if len<=1e-6||pipe.length_override_m.is_some_and(|v|v+1e-9<len){return Err(format!("Pipe {} has coincident endpoints or impossible override length.",pipe.id));}
  graph[a].push(b);graph[b].push(a);
 }
 for o in &cfg.orifices{
  if o.id.trim().is_empty()||!ids.insert(o.id.as_str())||o.start_node>=n||o.end_node>=n||o.start_node==o.end_node||!nonnegative(o.resistance_pa_s_m3)||!nonnegative(o.inertance_kg_m4.unwrap_or(0.))||(o.resistance_pa_s_m3==0.&&o.inertance_kg_m4.unwrap_or(0.)==0.){return Err(format!("Invalid acoustic orifice {}",o.id));}
  graph[o.start_node].push(o.end_node);graph[o.end_node].push(o.start_node);
 }
 let mut seen=vec![false;n];let mut q=VecDeque::from([0]);seen[0]=true;
 while let Some(i)=q.pop_front(){for &j in &graph[i]{if !seen[j]{seen[j]=true;q.push_back(j);}}}
 if seen.iter().any(|v|!*v){return Err("Acoustic network is disconnected; separate or repair components.".into());}
 for s in &cfg.sources{
  if s.node_index>=n||!s.q_re_m3_s.is_finite()||!s.q_im_m3_s.is_finite()||cfg.nodes[s.node_index].bc_kind=="open"{return Err("Invalid acoustic source or incompatible prescribed-pressure injection node.".into());}
 }
 for (i,node) in cfg.nodes.iter().enumerate(){if node.bc_kind=="anechoic"&&node.anechoic_id_mm.is_none(){let d:Vec<_>=cfg.pipes.iter().filter(|p|p.start_node==i||p.end_node==i).map(|p|p.inner_diameter_mm).collect();if d.is_empty()||d.iter().any(|v|(*v-d[0]).abs()>1e-8){return Err(format!("Anechoic impedance for {} requires explicit diameter.",node.id));}}}
 Ok(())
}
pub fn termination_diameter_mm(cfg:&AcousticNetworkConfig,index:usize)->f64{
 cfg.nodes[index].anechoic_id_mm.unwrap_or_else(||cfg.pipes.iter().find(|p|p.start_node==index||p.end_node==index).unwrap().inner_diameter_mm)
}
