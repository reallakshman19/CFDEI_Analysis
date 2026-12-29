use crate::{shell_harmonic_linear::{ShellHarmonicPressureConfig,solve_shell_harmonic_pressure},shell_mitc4::ShellSupport};
use std::{f64::consts::PI,io::Write};

#[test]
#[ignore="independent analytic pressure breathing control, hosted replay"]
fn native_cylinder_harmonic_pressure_controls(){
    let root=std::env::var("CA_TEE_CCX_OUTPUT").unwrap();
    let path=std::path::Path::new(&root).join("cylinder-harmonic.csv");
    let mut receipt=std::fs::File::create(path).unwrap();
    writeln!(receipt,"circumference,frequency_hz,ratio,radial_real_m,radial_imag_m,ref_real_m,ref_imag_m,membrane_vm_real_pa,membrane_vm_imag_pa,ref_vm_real_pa,ref_vm_imag_pa,disp_error_pct,stress_error_pct,residual,status").unwrap();
    let (r,t,length,e,nu,rho,p,eta)=(0.25_f64,0.005_f64,0.5_f64,200e9_f64,0.3_f64,7850_f64,100000_f64,0.02_f64);
    let f0=(e/(rho*(1.-nu*nu))).sqrt()/(2.*PI*r);
    let us=(1.-nu*nu)*p*r*r/(e*t);let vm0=p*r/t*(1.-nu+nu*nu).sqrt();
    let nz=4;
    for nc in [24,48,96]{
      let mut x=Vec::new();let mut conn=Vec::new();let mut supports=Vec::new();
      for j in 0..=nz{for i in 0..nc{
        let a=2.*PI*i as f64/nc as f64;let id=j*nc+i;
        x.extend([r*a.cos(),r*a.sin(),length*j as f64/nz as f64]);
        supports.push(ShellSupport{node_index:id,fixed_dofs:[j==0&&i==nc/4,j==0&&(i==0||i==nc/2),true,false,false,false]});
        if j<nz{let k=j*nc+(i+1)%nc;conn.extend([id as u32,k as u32,(k+nc) as u32,(id+nc) as u32]);}
      }}
      let ne=conn.len()/4;
      for ratio in [0.1_f64,0.5,0.8,1.2]{
        let cfg=ShellHarmonicPressureConfig{node_coords:x.clone(),quad_conn:conn.clone(),elem_thickness_m:vec![t;ne],youngs_modulus_pa:e,poissons_ratio:nu,density_kg_m3:rho,supports:supports.clone(),frequency_hz:f0*ratio,loss_factor:eta,pressure_real_pa:vec![p;ne],pressure_imag_pa:vec![0.;ne]};
        let out=solve_shell_harmonic_pressure(&cfg).unwrap();let den=(1.-ratio*ratio).powi(2)+eta*eta;
        let hreal=(1.-ratio*ratio)/den;let himag=-eta/den;
        let mut ur=0.;let mut ui=0.;let mut vmr=0.;let mut vmi=0.;
        let vm=|a:[f64;3],b:[f64;3]|{let s=(a[0]+b[0])/2.;let t=(a[1]+b[1])/2.;let sh=(a[2]+b[2])/2.;(s*s-s*t+t*t+3.*sh*sh).sqrt()};
        for i in 2*nc..3*nc{ur+=(out.real_u[i*6]*x[i*3]+out.real_u[i*6+1]*x[i*3+1])/r/nc as f64;
          ui+=(out.imag_u[i*6]*x[i*3]+out.imag_u[i*6+1]*x[i*3+1])/r/nc as f64;
          vmr+=vm(out.real_top[i],out.real_bottom[i])/nc as f64;vmi+=vm(out.imag_top[i],out.imag_bottom[i])/nc as f64;}
        let de=100.*(ur-us*hreal).hypot(ui-us*himag)/(us*hreal).hypot(us*himag);
        let se=100.*(vmr-vm0*hreal.abs()).hypot(vmi-vm0*himag.abs())/(vm0*hreal).hypot(vm0*himag);
        let status=if de<=5.&&se<=5.{"WITHIN"}else{"HOLD_DIFFERENCE"};
        assert!(de.is_finite()&&se.is_finite());
        println!("CA-EI04 harmonic cylinder nc={nc}, ratio={ratio}, f0={f0}, signed ur={ur:e}, ui={ui:e}, disp_error={de:.6}%, stress_error={se:.6}%, {status}");
        writeln!(receipt,"{nc},{},{ratio},{ur},{ui},{},{},{vmr},{vmi},{},{},{de},{se},{},{status}",cfg.frequency_hz,us*hreal,us*himag,vm0*hreal.abs(),vm0*himag.abs(),out.relative_equation_residual).unwrap();
      }
    }
}

#[test]
#[ignore="independent inextensional ring control; mesh convergence and model limits recorded"]
fn native_cylinder_ovalling_pressure_controls(){
 let root=std::env::var("CA_TEE_CCX_OUTPUT").unwrap();let mut csv=std::fs::File::create(std::path::Path::new(&root).join("cylinder-ovalling.csv")).unwrap();
 writeln!(csv,"nc,wave_order,ratio,frequency_hz,radial_real_m,radial_imag_m,reference_real_m,reference_imag_m,disp_error_pct,peak_vm_real_pa,peak_vm_imag_pa,reference_vm_real_pa,reference_vm_imag_pa,stress_error_pct,residual,status").unwrap();
 let (r,t,length,e,nu,rho,p,eta)=(0.25_f64,0.003_f64,0.5_f64,200e9_f64,0.3_f64,7850_f64,1000_f64,0.02_f64);
 let nz=4;let rigidity=e*t.powi(3)/(12.*(1.-nu*nu));
 for nc in [24,48,96,192]{
  let mut x=Vec::new();let mut conn=Vec::new();let mut supports=Vec::new();
  for j in 0..=nz{for i in 0..nc{let a=2.*PI*i as f64/nc as f64;let id=j*nc+i;x.extend([r*a.cos(),r*a.sin(),length*j as f64/nz as f64]);
   supports.push(ShellSupport{node_index:id,fixed_dofs:[j==0&&i==nc/4,j==0&&(i==0||i==nc/2),true,false,false,false]});
   if j<nz{let k=j*nc+(i+1)%nc;conn.extend([id as u32,k as u32,(k+nc) as u32,(id+nc) as u32]);}
  }}
  let ne=conn.len()/4;
  for order in [2_f64,4.,6.]{let n2=order*order;let fn_hz=(rigidity*(n2-1.).powi(2)/(rho*t*r.powi(4)*(1.+1./n2))).sqrt()/(2.*PI);
   let us=p*r.powi(4)/(rigidity*(n2-1.).powi(2));
   // Linear small deformation: restrict pressure magnitude for low stiffness n=2.
   if us/r>0.05{continue;}
   let vm0=e*t/2./(1.-nu*nu)*(n2-1.)*us/(r*r)*(1.-nu+nu*nu).sqrt();
   let pressure:Vec<_>=(0..ne).map(|i|p*(order*2.*PI*((i%nc) as f64+0.5)/nc as f64).cos()).collect();
   for ratio in [0.25_f64,0.65]{
    let req=ShellHarmonicPressureConfig{node_coords:x.clone(),quad_conn:conn.clone(),elem_thickness_m:vec![t;ne],youngs_modulus_pa:e,poissons_ratio:nu,density_kg_m3:rho,supports:supports.clone(),frequency_hz:fn_hz*ratio,loss_factor:eta,pressure_real_pa:pressure.clone(),pressure_imag_pa:vec![0.;ne]};
    let out=solve_shell_harmonic_pressure(&req).unwrap();let den=(1.-ratio*ratio).powi(2)+eta*eta;let hr=(1.-ratio*ratio)/den;let hi=-eta/den;
    let mut ur=0.;let mut ui=0.;let mut vmr=0_f64;let mut vmi=0_f64;
    let bend_vm=|a:[f64;3],b:[f64;3]|{let s=(a[0]-b[0])/2.;let t=(a[1]-b[1])/2.;let sh=(a[2]-b[2])/2.;(s*s-s*t+t*t+3.*sh*sh).sqrt()};
    for i in 2*nc..3*nc{let cos=(order*2.*PI*(i%nc) as f64/nc as f64).cos();
      ur+=2.*cos*(out.real_u[i*6]*x[i*3]+out.real_u[i*6+1]*x[i*3+1])/r/nc as f64;
      ui+=2.*cos*(out.imag_u[i*6]*x[i*3]+out.imag_u[i*6+1]*x[i*3+1])/r/nc as f64;
      vmr=vmr.max(bend_vm(out.real_top[i],out.real_bottom[i]));vmi=vmi.max(bend_vm(out.imag_top[i],out.imag_bottom[i]));}
    let de=100.*(ur-us*hr).hypot(ui-us*hi)/(us*hr).hypot(us*hi);let se=100.*(vmr-vm0*hr.abs()).hypot(vmi-vm0*hi.abs())/(vm0*hr).hypot(vm0*hi);
    let status=if de<=5.&&se<=5.{"WITHIN_RING_APPROX"}else{"HOLD_RING_DIFFERENCE"};
    println!("CA-EI04 ovalling nc={nc} n={order} freq={} radial={} disp_error={de:.6}% stress_error={se:.6}% {status}",req.frequency_hz,ur);
    writeln!(csv,"{nc},{order},{ratio},{},{ur},{ui},{},{},{de},{vmr},{vmi},{},{},{se},{},{status}",req.frequency_hz,us*hr,us*hi,vm0*hr.abs(),vm0*hi.abs(),out.relative_equation_residual).unwrap();
   }
  }
 }
}
