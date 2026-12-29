use faer::Mat;
/// Full element mass influence: phi^T M r, not constrained free-free
/// approximation. Translational influence includes constrained nodes.
pub fn shell_modal_participation(conn:&[u32],elems:&[([[f64;24];24],[[f64;24];24],f64,[f64;3])],modes:&Mat<f64>,mode:usize,total_mass:f64)->Result<([f64;3],[f64;3],[f64;3]),String>{
 let mut gamma=[0.0;3];let mut modal_mass=0.0;
 for(q,(_,me,_,_))in elems.iter().enumerate(){
  let qd=|a:usize|conn[q*4+a/6] as usize*6+a%6;
  for a in 0..24{let phi=modes[(qd(a),mode)];for b in 0..24{
   let val=phi*me[a][b];modal_mass+=val*modes[(qd(b),mode)];if b%6<3{gamma[b%6]+=val;}
  }}
 }
 if !modal_mass.is_finite()||modal_mass<=0.0||!total_mass.is_finite()||total_mass<=0.0{return Err("Shell modal mass is invalid.".into());}
 let eff_mass=gamma.map(|v|v*v/modal_mass);
 Ok((gamma.map(|v|v/modal_mass),eff_mass,eff_mass.map(|v|v/total_mass)))
}
