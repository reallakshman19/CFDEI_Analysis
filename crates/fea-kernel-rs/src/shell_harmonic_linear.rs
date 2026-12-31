//! Direct damped linear MITC4 shell response to explicit coherent per-face pressure.
//! A separate candidate; no change to legacy AIV modal/empirical or static solver defaults.
use crate::shell_mitc4::{compute_mitc4_element_km,recover_shell_nodal_surface_tensors,ShellSupport};
use faer::{Col, linalg::solvers::Solve};
use faer::sparse::{SparseColMat,Triplet};
use serde::{Deserialize,Serialize};
use std::f64::consts::PI;

#[derive(Debug,Clone,Serialize,Deserialize)]
pub struct ShellHarmonicPressureConfig {
    pub node_coords:Vec<f64>,
    pub quad_conn:Vec<u32>,
    pub elem_thickness_m:Vec<f64>,
    pub youngs_modulus_pa:f64,
    pub poissons_ratio:f64,
    pub density_kg_m3:f64,
    pub supports:Vec<ShellSupport>,
    pub frequency_hz:f64,
    pub loss_factor:f64,
    pub pressure_real_pa:Vec<f64>,
    pub pressure_imag_pa:Vec<f64>,
}
#[derive(Debug,Clone,Serialize)]
pub struct ShellHarmonicPressureResult {
    pub method:&'static str,
    pub status:&'static str,
    pub frequency_hz:f64,
    pub relative_equation_residual:f64,
    pub real_u:Vec<f64>,
    pub imag_u:Vec<f64>,
    pub real_top:Vec<[f64;3]>,
    pub real_bottom:Vec<[f64;3]>,
    pub imag_top:Vec<[f64;3]>,
    pub imag_bottom:Vec<[f64;3]>,
}
pub fn solve_shell_harmonic_pressure(c:&ShellHarmonicPressureConfig)->Result<ShellHarmonicPressureResult,String>{
    let n=c.node_coords.len()/3;let ne=c.quad_conn.len()/4;let d=n*6;
    if n<4||n>1600||ne<1||ne>3200||c.node_coords.len()!=3*n||c.quad_conn.len()!=4*ne||
      c.elem_thickness_m.len()!=ne||c.pressure_real_pa.len()!=ne||c.pressure_imag_pa.len()!=ne||
      ![c.youngs_modulus_pa,c.poissons_ratio,c.density_kg_m3,c.frequency_hz,c.loss_factor].iter().all(|v|v.is_finite())||
      c.youngs_modulus_pa<=0.||c.poissons_ratio<= -1.||c.poissons_ratio>=0.5||c.density_kg_m3<=0.||
      c.frequency_hz<0.||c.loss_factor<0.||c.loss_factor>0.5||c.supports.is_empty()||
      c.elem_thickness_m.iter().any(|v|!v.is_finite()||*v<=0.)||
      c.node_coords.iter().chain(c.pressure_real_pa.iter()).chain(c.pressure_imag_pa.iter()).any(|x|!x.is_finite()){
      return Err("Explicit bounded shell mesh, coherent signed face pressures, material and supports required".into());
    }
    let mut fixed=vec![false;d];
    for r in &c.supports {if r.node_index>=n{return Err("Support outside mesh".into());}
      for k in 0..6{fixed[r.node_index*6+k]|=r.fixed_dofs[k];}}
    if !fixed.iter().any(|x|*x)||fixed.iter().all(|x|*x){return Err("Invalid restraint mask".into());}
    let mut active=vec![usize::MAX;d];let mut m=0;
    for i in 0..d {if !fixed[i]{active[i]=m;m+=1;}}
    let mut trips=Vec::<Triplet<usize,usize,f64>>::new();let mut rhs=vec![0.;2*m];
    let omega2=(2.*PI*c.frequency_hz).powi(2);
    for e in 0..ne{
      let ns=&c.quad_conn[4*e..4*e+4];
      if ns.iter().any(|&v|v as usize>=n)||ns.iter().enumerate().any(|(i,v)|ns[..i].contains(v)){return Err("Invalid quad connectivity".into());}
      let mut p=[[0.;3];4];let mut dofs=[0usize;24];
      for i in 0..4{let idx=ns[i] as usize;p[i].copy_from_slice(&c.node_coords[3*idx..3*idx+3]);for j in 0..6{dofs[6*i+j]=idx*6+j;}}
      let (k,mass,area,normal)=compute_mitc4_element_km(&p,c.elem_thickness_m[e],c.youngs_modulus_pa,c.poissons_ratio,c.density_kg_m3)?;
      for i in 0..24{let a=active[dofs[i]];if a==usize::MAX{continue;}
        if i%6<3{let g=area*normal[i%6]/4.;rhs[a]+=g*c.pressure_real_pa[e];rhs[a+m]+=g*c.pressure_imag_pa[e];}
        for j in 0..24{let b=active[dofs[j]];if b==usize::MAX{continue;}
          let real=k[i][j]-omega2*mass[i][j];let imag=c.loss_factor*k[i][j];
          if !real.is_finite()||!imag.is_finite(){return Err("Nonfinite harmonic element".into());}
          if real!=0.{trips.push(Triplet::new(a,b,real));trips.push(Triplet::new(a+m,b+m,real));}
          if imag!=0.{trips.push(Triplet::new(a,b+m,-imag));trips.push(Triplet::new(a+m,b,imag));}
        }
      }
    }
    let mat=SparseColMat::<usize,f64>::try_new_from_triplets(2*m,2*m,&trips).map_err(|e|format!("Shell harmonic assembly: {e:?}"))?;
    let b=Col::<f64>::from_fn(2*m,|i|rhs[i]);
    let x=mat.sp_lu().map_err(|e|format!("Shell harmonic singular: {e:?}"))?.solve(&b);
    let ax=&mat*&x;let mut res=0.;let mut norm=0.;for i in 0..2*m{res+=(ax[i]-rhs[i]).powi(2);norm+=ax[i]*ax[i]+rhs[i]*rhs[i];}
    let residual=res.sqrt()/norm.sqrt().max(1e-30);
    if !residual.is_finite()||residual>1e-6{return Err("Harmonic shell equilibrium unresolved".into());}
    let mut real=vec![0.;d];let mut imag=vec![0.;d];
    for i in 0..d{let a=active[i];if a!=usize::MAX{real[i]=x[a];imag[i]=x[a+m];}}
    if real.iter().chain(imag.iter()).any(|x|!x.is_finite()){return Err("Nonfinite shell response".into());}
    let (rt,rb)=recover_shell_nodal_surface_tensors(&c.node_coords,&c.quad_conn,&c.elem_thickness_m,c.youngs_modulus_pa,c.poissons_ratio,&real)?;
    let (it,ib)=recover_shell_nodal_surface_tensors(&c.node_coords,&c.quad_conn,&c.elem_thickness_m,c.youngs_modulus_pa,c.poissons_ratio,&imag)?;
    Ok(ShellHarmonicPressureResult{method:"DIRECT_COMPLEX_MITC4_FACE_PRESSURE",status:"HOLD_JUNCTION_FATIGUE_QUALIFICATION",frequency_hz:c.frequency_hz,relative_equation_residual:residual,real_u:real,imag_u:imag,real_top:rt,real_bottom:rb,imag_top:it,imag_bottom:ib})
}

#[cfg(feature="wasm")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn run_shell_harmonic_pressure_candidate_wasm(input:wasm_bindgen::JsValue)->Result<wasm_bindgen::JsValue,wasm_bindgen::JsValue>{
    let c:ShellHarmonicPressureConfig=serde_wasm_bindgen::from_value(input).map_err(|e|wasm_bindgen::JsValue::from_str(&e.to_string()))?;
    let r=solve_shell_harmonic_pressure(&c).map_err(|e|wasm_bindgen::JsValue::from_str(&e))?;
    serde_wasm_bindgen::to_value(&r).map_err(|e|wasm_bindgen::JsValue::from_str(&e.to_string()))
}
