//! Bounded direct linear Tet10 transient. Global fixed nodes and reviewed Tri6 traction only.
//! Consistent mass and stiffness, zero initial state, Rayleigh damping and signed physical gauges.
use crate::{elements::{compute_element_stiffness,recover_element_stresses_and_forces,ElasticConstants},modal::compute_element_scalar_mass,surface::integrate_consistent_total_force,types::{ElementType,MaterialProps}};
use faer::{Col,Side,linalg::solvers::Solve};
use faer::sparse::{SparseColMat,Triplet};
use serde::{Deserialize,Serialize};
#[derive(Clone,Deserialize,Serialize)]
pub struct Config{
 pub node_coords:Vec<f64>,pub tet10_conn:Vec<u32>,pub surface_tri6:Vec<u32>,pub fixed_nodes:Vec<usize>,pub gauge_nodes:Vec<usize>,
 pub material:MaterialProps,pub dt_s:f64,pub total_force_history_n:Vec<[f64;3]>,pub rayleigh_alpha_per_s:f64,pub rayleigh_beta_s:f64,
}
#[derive(Serialize)]
pub struct Point{pub time_s:f64,pub signed_gauge_stress_pa:Vec<[f64;6]>,pub gauge_displacement_m:Vec<[f64;3]>,pub relative_residual:f64}
#[derive(Serialize)]
pub struct Receipt{pub method:&'static str,pub status:&'static str,pub mass_kg:f64,pub points:Vec<Point>}
type Mat=SparseColMat<usize,f64>;type Trip=Triplet<usize,usize,f64>;
fn mat(n:usize,t:&[Trip])->Result<Mat,String>{Mat::try_new_from_triplets(n,n,t).map_err(|e|format!("Solid transient matrix {e:?}"))}
fn norm(x:&Col<f64>)->f64{(0..x.nrows()).map(|i|x[i]*x[i]).sum::<f64>().sqrt()}
pub fn solve(c:&Config)->Result<Receipt,String>{
 let n=c.node_coords.len()/3;let d=n*3;let ne=c.tet10_conn.len()/10;
 let (max_nodes,max_elems)=if cfg!(target_arch="wasm32"){(12000,12000)}else{(30000,20000)};
 if n<10||n>max_nodes||ne==0||ne>max_elems||c.node_coords.len()!=d||c.tet10_conn.len()!=ne*10||
 c.surface_tri6.is_empty()||c.surface_tri6.len()%6!=0||c.fixed_nodes.len()<3||c.gauge_nodes.is_empty()||c.gauge_nodes.len()>16||
 c.fixed_nodes.iter().chain(&c.gauge_nodes).any(|&i|i>=n)||c.tet10_conn.iter().chain(&c.surface_tri6).any(|&i|i as usize>=n)||
 c.node_coords.iter().any(|x|!x.is_finite())||c.total_force_history_n.len()<2||c.total_force_history_n.len()>257||
 c.total_force_history_n.iter().flatten().any(|x|!x.is_finite())||c.total_force_history_n[0]!=[0.;3]||
 ![c.dt_s,c.rayleigh_alpha_per_s,c.rayleigh_beta_s,c.material.density_kg_m3].iter().all(|x|x.is_finite())||
 c.dt_s<=0.||c.rayleigh_alpha_per_s<0.||c.rayleigh_beta_s<0.||c.material.density_kg_m3<=0.{
 return Err("Bounded Tet10, Tri6, zero-start explicit signed force, fully fixed supports and gauges required".into())}
 // Only exact unique exterior Tri6 faces of this Tet10 topology.
 let mut faces=std::collections::BTreeMap::<[u32;6],(usize,[u32;6])>::new();
 for e in c.tet10_conn.chunks_exact(10){
  for local in [[0,2,1,6,5,4],[0,1,3,4,9,7],[1,2,3,5,8,9],[2,0,3,6,7,8]]{
   let order=local.map(|i|e[i]);let mut f=order;f.sort_unstable();faces.entry(f).and_modify(|v|v.0+=1).or_insert((1,order));
  }
 }
 if faces.values().any(|v|v.0>2){return Err("Nonmanifold solid face".into())}
 let mut seen=std::collections::BTreeSet::new();for face in c.surface_tri6.chunks_exact(6){
  let mut f:[u32;6]=face.try_into().unwrap();f.sort_unstable();
  let Some((count,ordered))=faces.get(&f) else{return Err("Loaded face not in solid topology".into())};
  if *count!=1||!seen.insert(f){return Err("Loaded face is not unique exterior Tet10 Tri6".into())}
  for i in 0..3{
   let a=face[i];let b=face[(i+1)%3];let m=face[i+3];
   if !(0..3).any(|j|((ordered[j]==a&&ordered[(j+1)%3]==b)||(ordered[j]==b&&ordered[(j+1)%3]==a))&&ordered[j+3]==m){return Err("Tri6 corner/midside order mismatch".into())}
  }
 }
 let ec=ElasticConstants::from_material(&c.material)?;
 let mut fixed=vec![false;n];for &i in &c.fixed_nodes{fixed[i]=true}
 let mut ix=vec![usize::MAX;d];let mut nd=0;for i in 0..d{if !fixed[i/3]{ix[i]=nd;nd+=1}}
 if nd==0{return Err("All solid nodes fixed".into())}
 let dt=c.dt_s;let typ=ElementType::Tet10;let(mut kt,mut mt,mut et)=(Vec::<Trip>::new(),Vec::<Trip>::new(),Vec::<Trip>::new());
 let mut gauge_elems=Vec::new();let mut mass_kg=0.;
 for e in c.tet10_conn.chunks_exact(10){
  if e.iter().enumerate().any(|(i,x)|e[..i].contains(x)){return Err("Repeated Tet10 node".into())}
  let ed=compute_element_stiffness(&c.node_coords,e,typ,&ec,None,c.material.density_kg_m3)?;
  let (sm,em)=compute_element_scalar_mass(&c.node_coords,e,typ,c.material.density_kg_m3,ed.volume_m3)?;mass_kg+=em;
  let mut gauges=Vec::new();for (i,&id) in c.gauge_nodes.iter().enumerate(){if let Some(j)=e.iter().position(|&v|v as usize==id){gauges.push((i,j));}}
  for i in 0..30{let a=ix[e[i/3] as usize*3+i%3];if a==usize::MAX{continue}
   for j in 0..30{let b=ix[e[j/3] as usize*3+j%3];if b==usize::MAX{continue}
    let kv=ed.ke[i*30+j];let mv=if i%3==j%3{sm[(i/3)*10+j/3]}else{0.};
    if kv!=0.{kt.push(Triplet::new(a,b,kv))}if mv!=0.{mt.push(Triplet::new(a,b,mv))}
    let ev=mv*(1.+dt/2.*c.rayleigh_alpha_per_s)+kv*(dt/2.*c.rayleigh_beta_s+dt*dt/4.);
    if a>=b&&ev!=0.{et.push(Triplet::new(a,b,ev))}
   }
  }
  if !gauges.is_empty(){gauge_elems.push((e.to_vec(),ed.ke,gauges))}
 }
 let k=mat(nd,&kt)?;drop(kt);let mass=mat(nd,&mt)?;drop(mt);let eff=mat(nd,&et)?;drop(et);
 // Require stable stiffness, not just an invertible inertial effective operator.
 k.sp_cholesky(Side::Lower).map_err(|e|format!("Unstable solid stiffness {e:?}"))?;
 let solver=eff.sp_cholesky(Side::Lower).map_err(|e|format!("Solid transient effective matrix {e:?}"))?;
 let damping=|vv:&Col<f64>|{let mv=&mass*vv;let kv=&k*vv;Col::from_fn(nd,|i|c.rayleigh_alpha_per_s*mv[i]+c.rayleigh_beta_s*kv[i])};
 let mut unit=vec![vec![0.;d];3];for a in 0..3{let mut f=[0.;3];f[a]=1.;integrate_consistent_total_force(&c.node_coords,&c.surface_tri6,6,f,&mut unit[a])?;if (unit[a].iter().sum::<f64>()-1.).abs()>1e-9{return Err("Tri6 load closure failure".into())}}
 let(mut u,mut v,mut a)=(Col::<f64>::zeros(nd),Col::<f64>::zeros(nd),Col::<f64>::zeros(nd));
 let mut points=Vec::new();
 for (step,load) in c.total_force_history_n.iter().enumerate(){
  let mut f=Col::<f64>::zeros(nd);for i in 0..d{if ix[i]!=usize::MAX{f[ix[i]]=(0..3).map(|j|unit[j][i]*load[j]).sum();}}
  if step>0{
   let up=Col::from_fn(nd,|i|u[i]+dt*v[i]+dt*dt/4.*a[i]);let vp=Col::from_fn(nd,|i|v[i]+dt/2.*a[i]);
   let ku=&k*&up;let cv=damping(&vp);let rhs=Col::from_fn(nd,|i|f[i]-ku[i]-cv[i]);let anew=solver.solve(&rhs);
   u=Col::from_fn(nd,|i|up[i]+dt*dt/4.*anew[i]);v=Col::from_fn(nd,|i|vp[i]+dt/2.*anew[i]);a=anew;
  }
  let ku=&k*&u;let ma=&mass*&a;let cv=damping(&v);let residual=norm(&Col::from_fn(nd,|i|ku[i]+ma[i]+cv[i]-f[i]))/(norm(&ku)+norm(&ma)+norm(&cv)+norm(&f)).max(1e-30);
  if !residual.is_finite()||residual>1e-6{return Err(format!("Solid transient residual {residual:e}"))}
  let full:Vec<f64>=(0..d).map(|i|if ix[i]==usize::MAX{0.}else{u[ix[i]]}).collect();let mut sums=vec![[0.;6];c.gauge_nodes.len()];let mut ws=vec![0.;sums.len()];
  for (e,ke,gauges) in &gauge_elems{
   let rec=recover_element_stresses_and_forces(&c.node_coords,e,typ,&ec,&full,ke);let w=rec.volume_m3;
   for &(i,j) in gauges{ws[i]+=w;for k in 0..6{sums[i][k]+=w*rec.nodal_stresses[j][k];}}
  }
  for (s,w) in sums.iter_mut().zip(ws){if w<=0.{return Err("Gauge not in solid elements".into())}for x in s{*x/=w;if !x.is_finite(){return Err("Nonfinite signed gauge".into())}}}
  let gauge_displacement_m=c.gauge_nodes.iter().map(|&i|[full[3*i],full[3*i+1],full[3*i+2]]).collect();
  points.push(Point{time_s:step as f64*dt,signed_gauge_stress_pa:sums,gauge_displacement_m,relative_residual:residual});
 }
 Ok(Receipt{method:"DIRECT_TET10_NEWMARK_RAYLEIGH",status:"HOLD_DYNAMIC_WELD_DESIGN_QUALIFICATION",mass_kg,points})
}

#[cfg(feature="wasm")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn run_solid_traction_transient_wasm(input:wasm_bindgen::JsValue)->Result<wasm_bindgen::JsValue,wasm_bindgen::JsValue>{
 let c:Config=serde_wasm_bindgen::from_value(input).map_err(|e|wasm_bindgen::JsValue::from_str(&e.to_string()))?;
 let r=solve(&c).map_err(|e|wasm_bindgen::JsValue::from_str(&e))?;
 serde_wasm_bindgen::to_value(&r).map_err(|e|wasm_bindgen::JsValue::from_str(&e.to_string()))
}
