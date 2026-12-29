//! Exact six-DOF master/slave rigid offsets. The original element geometry is
//! retained, while T^T K T, T^T M T and T^T f preserve virtual work.
use crate::pipe_stress_nl::NonlinearPipeStressConfig;
pub(crate) struct PipeRigidMap{pub rows:Vec<Vec<(usize,f64)>>,pub slaves:Vec<usize>}
impl PipeRigidMap{
 pub fn new(c:&NonlinearPipeStressConfig)->Self{
  let mut rows=(0..c.nodes_m.len()*6).map(|i|vec![(i,1.)]).collect::<Vec<_>>();let mut slaves=Vec::new();
  for x in &c.rigid_links{
   let m=x.master_node*6;let n=x.slave_node*6;let p=c.nodes_m[x.master_node];let q=c.nodes_m[x.slave_node];let (x0,y,z)=(q[0]-p[0],q[1]-p[1],q[2]-p[2]);
   slaves.push(x.slave_node);
   rows[n]=vec![(m,1.),(m+4,z),(m+5,-y)];rows[n+1]=vec![(m+1,1.),(m+3,-z),(m+5,x0)];rows[n+2]=vec![(m+2,1.),(m+3,y),(m+4,-x0)];
   for k in 3..6{rows[n+k]=vec![(m+k,1.)];}
  }
  Self{rows,slaves}
 }
 pub fn add(&self,f:&mut [f64],i:usize,v:f64){for &(j,c) in &self.rows[i]{f[j]+=v*c;}}
 pub fn value(&self,u:&[f64],i:usize)->f64{self.rows[i].iter().map(|&(j,c)|c*u[j]).sum()}
}
