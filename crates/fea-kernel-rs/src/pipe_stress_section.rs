//! Signed uniform member-load equilibrium section envelope, in N and N*m.
//! Includes all stationary values of the weighted bending norm along the beam.
pub(crate) fn uniform_section_envelope(fl:&[f64;12],w:[f64;3],l:f64,ii:f64,io:f64)->(f64,f64,f64){
 let a=[ii*fl[5],io*fl[4]];let b=[-ii*fl[1]*l,io*fl[2]*l];let c=[-ii*w[1]*l*l/2.,io*w[2]*l*l/2.];
 let dot=|u:[f64;2],v:[f64;2]|u[0]*v[0]+u[1]*v[1];
 let d=[dot(a,b),dot(b,b)+2.*dot(a,c),3.*dot(b,c),2.*dot(c,c)];
 let scale=d.iter().map(|v|v.abs()).fold(1e-30,f64::max);let q=d.map(|x|x/scale);
 let f=|x:f64|((q[3]*x+q[2])*x+q[1])*x+q[0];
 let mut breaks=vec![0.,1.];let aa=3.*q[3];let bb=2.*q[2];let cc=q[1];let disc=bb*bb-4.*aa*cc;
 if aa.abs()<1e-14 {if bb.abs()>1e-14{breaks.push(-cc/bb);}}
 else if disc>=0.{breaks.push((-bb-disc.sqrt())/(2.*aa));breaks.push((-bb+disc.sqrt())/(2.*aa));}
 breaks.retain(|x|*x>=0.&&*x<=1.);breaks.sort_by(|a,b|a.total_cmp(b));let mut stations=breaks.clone();
 for p in breaks.windows(2){let(mut lo,mut hi)=(p[0],p[1]);let mut v=f(lo);if v*f(hi)>=0.{continue}for _ in 0..60{let mid=(lo+hi)/2.;let k=f(mid);if v*k<=0.{hi=mid;}else{lo=mid;v=k;}}stations.push((lo+hi)/2.);}
 let bending=stations.iter().map(|x|(a[0]+b[0]*x+c[0]*x*x).hypot(a[1]+b[1]*x+c[1]*x*x)).fold((ii*fl[11]).hypot(io*fl[10]),f64::max);
 (bending,fl[0].abs().max((fl[0]+w[0]*l).abs()).max(fl[6].abs()),fl[3].abs().max(fl[9].abs()))
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn simple_support_uniform_load_has_interior_moment(){
  let mut f=[0.;12];f[1]=400.;f[7]=400.;
  let (m,_,_)=uniform_section_envelope(&f,[0.,-100.,0.],8.,1.,1.);
  assert!((m-800.).abs()<1e-8);
 }
 #[test]fn fixed_beam_and_cantilever_uniform_load_end_moments(){
  let mut f=[0.;12];f[1]=400.;f[7]=400.;f[5]=100.*64./12.;f[11]=-f[5];
  assert!((uniform_section_envelope(&f,[0.,-100.,0.],8.,1.,1.).0-100.*64./12.).abs()<1e-8);
  f=[0.;12];f[1]=800.;f[5]=3200.;assert!((uniform_section_envelope(&f,[0.,-100.,0.],8.,1.,1.).0-3200.).abs()<1e-8);
 }
}
