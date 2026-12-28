use crate::surge_network::SurgeNetworkConfig;
use std::collections::{HashSet,VecDeque};
pub(crate) const ATM_PA:f64=101325.0;
pub(crate) fn validate_surge_input(c:&SurgeNetworkConfig)->Result<(),String>{
 let pos=|x:f64|x.is_finite()&&x>0.;let nn=|x:f64|x.is_finite()&&x>=0.;let gauge=|p:f64|p.is_finite()&&p+ATM_PA>0.;
 let n=c.nodes.len();
 if n<2||c.pipes.is_empty()||!pos(c.fluid_density_kg_m3)||!pos(c.fluid_bulk_modulus_pa)||!pos(c.pipe_youngs_modulus_pa)||!pos(c.vapor_pressure_pa)||!gauge(c.initial_ref_pressure_pa)||c.initial_ref_pressure_pa+ATM_PA<c.vapor_pressure_pa||!pos(c.simulation_time_s)||!(2..=40).contains(&c.min_reaches_shortest_pipe){return Err("Invalid surge fluid, gauge pressure, time or mesh input.".into());}
 let mut ids=HashSet::new();let mut graph=vec![vec![];n];let mut reference=false;
 for node in &c.nodes{
  if node.id.trim().is_empty()||!ids.insert(node.id.as_str())||node.position_m.iter().any(|x|!x.is_finite())||!["junction","reservoir","valve","dead_end","pump_trip","surge_vessel","air_valve","relief_valve"].contains(&node.kind.as_str()) {return Err(format!("Invalid/duplicate surge node {}",node.id));}
  if node.kind=="reservoir"{reference=true;if !node.reservoir_pressure_pa.is_some_and(gauge){return Err(format!("Reservoir {} requires gauge pressure.",node.id));}let p=node.reservoir_pressure_pa.unwrap();if p+ATM_PA<c.vapor_pressure_pa||!gauge(p+node.reservoir_step_pressure_pa.unwrap_or(0.)){return Err(format!("Invalid reservoir initial/step pressure {}",node.id));}}
  if (node.kind=="valve")!=node.valve.is_some() || (node.kind=="pump_trip")!=node.pump.is_some() ||(node.kind=="surge_vessel")!=node.surge_vessel.is_some() ||(node.kind=="air_valve")!=node.air_valve.is_some()||(node.kind=="relief_valve")!=node.relief_valve.is_some(){return Err(format!("Boundary {} missing or mismatches device data.",node.id));}
  if let Some(v)=&node.valve{if !gauge(v.downstream_pressure_pa)||!nn(v.close_start_s)||!nn(v.close_duration_s)||!pos(v.closure_exponent.unwrap_or(1.)){return Err(format!("Invalid timed valve {}",node.id));}}
  if let Some(p)=&node.pump{reference=true;if !gauge(p.suction_pressure_pa)||!pos(p.rated_head_m)||!pos(p.shutoff_head_m)||p.shutoff_head_m<p.rated_head_m||!pos(p.rated_flow_m3_s)||!pos(p.rated_rpm)||!pos(p.inertia_kg_m2)||!nn(p.trip_time_s){return Err(format!("Invalid pump {}",node.id));}}
  if let Some(v)=&node.surge_vessel{if !pos(v.initial_gas_volume_m3)||!v.polytropic_exponent.is_finite()||!(1.0..=1.6).contains(&v.polytropic_exponent)||!nn(v.orifice_loss_coeff){return Err(format!("Invalid vessel {}",node.id));}}
  if let Some(a)=&node.air_valve{let cd=a.cd.unwrap_or(0.65);if !pos(a.inflow_orifice_mm)||!pos(a.outflow_orifice_mm)||!pos(cd)||cd>1.{return Err(format!("Invalid air valve {}",node.id));}}
  if let Some(v)=&node.relief_valve{if !gauge(v.set_pressure_pa)||!gauge(v.full_open_pressure_pa)||v.full_open_pressure_pa<=v.set_pressure_pa||!pos(v.full_open_flow_m3_s){return Err(format!("Invalid relief valve {}",node.id));}}
 }
 if !reference{return Err("Surge network requires a physical reservoir or pump boundary.".into());}
 ids.clear();
 for p in &c.pipes{
  if p.id.trim().is_empty()||!ids.insert(p.id.as_str())||p.start_node>=n||p.end_node>=n||p.start_node==p.end_node||!pos(p.inner_diameter_mm)||!pos(p.wall_thickness_mm)||!nn(p.darcy_friction)||!p.initial_flow_m3_s.is_finite()||p.wave_speed_override_m_s.is_some_and(|x|!pos(x))||p.length_override_m.is_some_and(|x|!pos(x))||p.check_valve_slam_vel_m_s.is_some_and(|x|!nn(x)){return Err(format!("Invalid surge pipe {}",p.id));}
  let a=c.nodes[p.start_node].position_m;let b=c.nodes[p.end_node].position_m;let l=((a[0]-b[0]).powi(2)+(a[1]-b[1]).powi(2)+(a[2]-b[2]).powi(2)).sqrt();
  if l<=1e-6||p.length_override_m.is_some_and(|x|x+1e-9<l){return Err(format!("Invalid/coincident geometry or shorter-than-chord length {}",p.id));}
  graph[p.start_node].push(p.end_node);graph[p.end_node].push(p.start_node);
 }
 let mut seen=vec![false;n];let mut q=VecDeque::from([0]);seen[0]=true;while let Some(i)=q.pop_front(){for &j in &graph[i]{if !seen[j]{seen[j]=true;q.push_back(j);}}}if seen.iter().any(|x|!*x){return Err("Disconnected surge network.".into());}
 Ok(())
}
