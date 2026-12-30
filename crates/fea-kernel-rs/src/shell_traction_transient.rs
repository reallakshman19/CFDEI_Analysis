//! Explicit linear MITC4 transient with consistent mass, Rayleigh damping,
//! average-acceleration Newmark. Initial static equilibrium at first sample.
use crate::shell_mitc4::{compute_mitc4_element_km,recover_shell_nodal_surface_tensors,ShellSupport};
use faer::{Col,Side,linalg::solvers::Solve};
use faer::sparse::{SparseColMat,Triplet};
use serde::{Deserialize,Serialize};

#[derive(Clone,Deserialize,Serialize)]
pub struct Config {
 pub node_coords:Vec<f64>, pub quad_conn:Vec<u32>, pub thickness_m:f64,
 pub youngs_modulus_pa:f64,pub poissons_ratio:f64,pub density_kg_m3:f64,
 pub supports:Vec<ShellSupport>,pub dt_s:f64,pub substeps:usize,
 pub rayleigh_alpha_per_s:f64,pub rayleigh_beta_s:f64,
 pub loads_6dof:Vec<Vec<f64>>,pub gauge_nodes:Vec<usize>,
}
#[derive(Clone,Serialize)]
pub struct Point {
 pub time_from_first_s:f64,pub max_displacement_m:f64,
 pub gauge_u_m:Vec<[f64;3]>,pub gauge_top_pa:Vec<[f64;3]>,pub gauge_bottom_pa:Vec<[f64;3]>,
 pub relative_equation_residual:f64,
}
#[derive(Clone,Serialize)]
pub struct ResultHistory { pub method:&'static str,pub status:&'static str,pub points:Vec<Point> }
type Mat=SparseColMat<usize,f64>;
type Trip=Triplet<usize,usize,f64>;
fn matrix(n:usize,t:&[Trip])->Result<Mat,String>{Mat::try_new_from_triplets(n,n,t).map_err(|e|format!("Transient assembly: {e:?}"))}
fn norm(x:&Col<f64>)->f64{(0..x.nrows()).map(|i|x[i]*x[i]).sum::<f64>().sqrt()}
pub fn solve(c:&Config)->Result<ResultHistory,String>{
 let n=c.node_coords.len()/3;let d=n*6;let ne=c.quad_conn.len()/4;
 if n<4||n>2000||ne<1||ne>4000||c.node_coords.len()!=3*n||c.quad_conn.len()!=4*ne||
    c.loads_6dof.len()<2||c.loads_6dof.len()>129||![1,2,4,8].contains(&c.substeps)||
    c.loads_6dof.len()*c.substeps>513||c.gauge_nodes.is_empty()||c.gauge_nodes.len()>16||
    c.gauge_nodes.iter().any(|&i|i>=n)||c.node_coords.iter().any(|x|!x.is_finite())||
    c.loads_6dof.iter().any(|v|v.len()!=d||v.iter().any(|x|!x.is_finite()))||
    ![c.dt_s,c.thickness_m,c.youngs_modulus_pa,c.poissons_ratio,c.density_kg_m3,c.rayleigh_alpha_per_s,c.rayleigh_beta_s].iter().all(|x|x.is_finite())||
    c.dt_s<=0.||c.thickness_m<=0.||c.youngs_modulus_pa<=0.||c.density_kg_m3<=0.||c.poissons_ratio<=-1.||c.poissons_ratio>=0.5||c.rayleigh_alpha_per_s<0.||c.rayleigh_beta_s<0.{
    return Err("Explicit bounded mesh, uniform sampled loads, Rayleigh coefficients and gauge identities required".into())
 }
 let dt=c.dt_s/c.substeps as f64;
 let mut fixed=vec![false;d];
 for s in &c.supports{if s.node_index>=n{return Err("Invalid support".into())}for j in 0..6{fixed[6*s.node_index+j]|=s.fixed_dofs[j];}}
 if !fixed.iter().any(|x|*x)||fixed.iter().all(|x|*x){return Err("Invalid supports".into())}
 let mut ix=vec![usize::MAX;d];let mut m=0;
 for i in 0..d{if !fixed[i]{ix[i]=m;m+=1;}}
 let(mut kt,mut mt,mut et)=(Vec::<Trip>::new(),Vec::<Trip>::new(),Vec::<Trip>::new());
 for q in c.quad_conn.chunks_exact(4){
  if q.iter().any(|&i|i as usize>=n)||q.iter().enumerate().any(|(i,v)|q[..i].contains(v)){return Err("Invalid shell quad".into())}
  let mut p=[[0.;3];4];for i in 0..4{p[i].copy_from_slice(&c.node_coords[q[i] as usize*3..q[i] as usize*3+3]);}
  let(k,mass,_,_)=compute_mitc4_element_km(&p,c.thickness_m,c.youngs_modulus_pa,c.poissons_ratio,c.density_kg_m3)?;
  for i in 0..24{let a=ix[q[i/6] as usize*6+i%6];if a==usize::MAX{continue}
   for j in 0..24{let b=ix[q[j/6] as usize*6+j%6];if b==usize::MAX{continue}
    let kv=k[i][j];let mv=mass[i][j];
    if kv!=0.{kt.push(Triplet::new(a,b,kv))}
    if mv!=0.{mt.push(Triplet::new(a,b,mv))}
    let ev=mv*(1.+dt/2.*c.rayleigh_alpha_per_s)+kv*(dt/2.*c.rayleigh_beta_s+dt*dt/4.);
    if ev!=0.{et.push(Triplet::new(a,b,ev))}
   }
  }
 }
 let k=matrix(m,&kt)?;drop(kt);let mass=matrix(m,&mt)?;drop(mt);let eff=matrix(m,&et)?;drop(et);
 let eff_factor=eff.sp_cholesky(Side::Lower).map_err(|e|format!("Transient effective mass: {e:?}"))?;
 let force=|step:usize,part:f64|{let mut f=Col::zeros(m);for i in 0..d{if ix[i]!=usize::MAX{f[ix[i]]=c.loads_6dof[step][i]*(1.-part)+c.loads_6dof[(step+1).min(c.loads_6dof.len()-1)][i]*part;}}f};
 let mut f=force(0,0.);
 let mut u=k.sp_cholesky(Side::Lower).map_err(|e|format!("Initial static equilibrium: {e:?}"))?.solve(&f);
 let(mut v,mut a)=(Col::<f64>::zeros(m),Col::<f64>::zeros(m));
 let damping=|vv:&Col<f64>|{let mv=&mass*vv;let kv=&k*vv;Col::from_fn(m,|i|c.rayleigh_alpha_per_s*mv[i]+c.rayleigh_beta_s*kv[i])};
 let mut points=Vec::new();
 let thickness=vec![c.thickness_m;ne];
 let count=(c.loads_6dof.len()-1)*c.substeps;
 for step in 0..=count{
  if step>0{
   let (left,fraction)=((step-1)/c.substeps,((step-1)%c.substeps+1) as f64/c.substeps as f64);
   f=force(left,fraction);
   let up=Col::from_fn(m,|i|u[i]+dt*v[i]+dt*dt/4.*a[i]);
   let vp=Col::from_fn(m,|i|v[i]+dt/2.*a[i]);
   let ku=&k*&up;let cv=damping(&vp);
   let rhs=Col::from_fn(m,|i|f[i]-ku[i]-cv[i]);
   let anew=eff_factor.solve(&rhs);
   u=Col::from_fn(m,|i|up[i]+dt*dt/4.*anew[i]);v=Col::from_fn(m,|i|vp[i]+dt/2.*anew[i]);a=anew;
  }
  let ku=&k*&u;let ma=&mass*&a;let cv=damping(&v);
  let residual=norm(&Col::from_fn(m,|i|ku[i]+ma[i]+cv[i]-f[i]))/(norm(&ku)+norm(&ma)+norm(&cv)+norm(&f)).max(1e-30);
  if !residual.is_finite()||residual>1e-6{return Err(format!("Transient equation residual {residual:e}"))}
  let full:Vec<f64>=(0..d).map(|i|if ix[i]==usize::MAX{0.}else{u[ix[i]]}).collect();
  let (top,bottom)=recover_shell_nodal_surface_tensors(&c.node_coords,&c.quad_conn,&thickness,c.youngs_modulus_pa,c.poissons_ratio,&full)?;
  let max_displacement_m=full.chunks_exact(6).map(|v|v[0].hypot(v[1]).hypot(v[2])).fold(0.,f64::max);
  let gauge_u_m=c.gauge_nodes.iter().map(|&i|[full[i*6],full[i*6+1],full[i*6+2]]).collect();
  let gauge_top_pa=c.gauge_nodes.iter().map(|&i|top[i]).collect::<Vec<_>>();
  let gauge_bottom_pa=c.gauge_nodes.iter().map(|&i|bottom[i]).collect::<Vec<_>>();
  if !max_displacement_m.is_finite()||gauge_top_pa.iter().chain(&gauge_bottom_pa).flatten().any(|x|!x.is_finite()){return Err("Nonfinite transient response".into())}
  points.push(Point{time_from_first_s:step as f64*dt,max_displacement_m,gauge_u_m,gauge_top_pa,gauge_bottom_pa,relative_equation_residual:residual});
 }
 Ok(ResultHistory{method:"DIRECT_MITC4_NEWMARK_RAYLEIGH",status:"HOLD_DYNAMIC_WELD_FATIGUE_QUALIFICATION",points})
}
#[cfg(feature="wasm")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn run_shell_traction_transient_wasm(input:wasm_bindgen::JsValue)->Result<wasm_bindgen::JsValue,wasm_bindgen::JsValue>{
 let c:Config=serde_wasm_bindgen::from_value(input).map_err(|e|wasm_bindgen::JsValue::from_str(&e.to_string()))?;
 let r=solve(&c).map_err(|e|wasm_bindgen::JsValue::from_str(&e))?;
 serde_wasm_bindgen::to_value(&r).map_err(|e|wasm_bindgen::JsValue::from_str(&e.to_string()))
}
