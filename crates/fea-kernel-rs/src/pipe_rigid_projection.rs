use serde::{Deserialize,Serialize};
use faer::sparse::Triplet;
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct PipeStressRigidBodySpec{
 pub id:String,pub start_node:usize,pub end_node:usize,pub mass_kg:f64,pub cog_m:[f64;3],pub zero_thermal_strain_reviewed:bool
}
pub struct RigidProjection{pub rows:Vec<Vec<(usize,f64)>>,pub fixed:Vec<bool>}
impl RigidProjection{
 pub fn build(nodes:&[[f64;3]],links:&[PipeStressRigidBodySpec],anchors:&[usize])->Result<Self,String>{
  let n=nodes.len();let mut groups=(0..n).collect::<Vec<_>>();let mut ids=std::collections::HashSet::new();
  fn root(groups:&mut [usize],mut i:usize)->usize{while groups[i]!=i{groups[i]=groups[groups[i]];i=groups[i];}i}
  for l in links{
   if l.id.is_empty()||!ids.insert(&l.id)||l.start_node>=n||l.end_node>=n||l.start_node==l.end_node||!l.mass_kg.is_finite()||l.mass_kg<0.0||!l.cog_m.iter().all(|x|x.is_finite())||!l.zero_thermal_strain_reviewed{return Err("Rigid projection HOLD: invalid body identity, ports, mass or COG".into());}
   let a=nodes[l.start_node];let b=nodes[l.end_node];if a.iter().zip(b).map(|(x,y)|(x-y).powi(2)).sum::<f64>().sqrt()<1e-9{return Err("Rigid projection HOLD: coincident rigid ports".into());}
   let ra=root(&mut groups,l.start_node);let rb=root(&mut groups,l.end_node);if ra==rb{return Err("Rigid projection HOLD: redundant/cyclic rigid constraints".into());}groups[rb]=ra;
  }
  let mut roots=(0..n).map(|i|root(&mut groups,i)).collect::<Vec<_>>();
  let mut root_anchors=std::collections::HashMap::new();let mut anchor_set=std::collections::HashSet::new();
  for &a in anchors{if a>=n||!anchor_set.insert(a)||root_anchors.insert(roots[a],a).is_some(){return Err("Rigid projection HOLD: multiple anchors on one rigid body".into());}}
  for r in &mut roots{*r=*root_anchors.get(r).unwrap_or(r);}
  let fixed=(0..6*n).map(|d|roots[d/6]!=d/6||anchor_set.contains(&(d/6))).collect::<Vec<_>>();
  let mut rows=vec![Vec::new();6*n];
  for i in 0..n{
   let r=roots[i];let d=[nodes[i][0]-nodes[r][0],nodes[i][1]-nodes[r][1],nodes[i][2]-nodes[r][2]];
   let b=[[0.0,d[2],-d[1]],[-d[2],0.0,d[0]],[d[1],-d[0],0.0]];
   for j in 0..3{rows[6*i+j].push((6*r+j,1.0));rows[6*i+j+3].push((6*r+j+3,1.0));for k in 0..3{if b[j][k]!=0.0{rows[6*i+j].push((6*r+3+k,b[j][k]));}}}
  }
  Ok(Self{rows,fixed})
 }
 pub fn expand(&self,q:&[f64])->Vec<f64>{self.rows.iter().map(|r|r.iter().map(|&(i,v)|q[i]*v).sum()).collect()}
 pub fn project_force(&self,f:&[f64])->Vec<f64>{let mut g=vec![0.0;self.rows.len()];for(i,r)in self.rows.iter().enumerate(){for &(j,v)in r{g[j]+=v*f[i];}}g}
 pub fn project_lower(&self,k:&[Triplet<usize,usize,f64>])->Vec<Triplet<usize,usize,f64>>{
  let mut out=Vec::new();let mut scatter=|i:usize,j:usize,v:f64|{for &(a,x)in &self.rows[i]{for &(b,y)in &self.rows[j]{if a>=b&&!self.fixed[a]&&!self.fixed[b]{out.push(Triplet::new(a,b,x*v*y));}}}};
  for t in k{scatter(t.row,t.col,t.val);if t.row!=t.col{scatter(t.col,t.row,t.val);}}
  out
 }
}
pub fn rigid_body_load(b:&PipeStressRigidBodySpec,nodes:&[[f64;3]],a:[f64;3])->([f64;3],[f64;3]){
 let f=a.map(|v|b.mass_kg*v);let r=[b.cog_m[0]-nodes[b.start_node][0],b.cog_m[1]-nodes[b.start_node][1],b.cog_m[2]-nodes[b.start_node][2]];(f,crate::frames::cross3(r,f))
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn rigid_kinematics_virtual_work_and_eccentric_mass(){
  let nodes=[[0.,0.,0.],[2.,1.,0.],[2.,1.,3.]];
  let l=PipeStressRigidBodySpec{id:"V1".into(),start_node:0,end_node:1,mass_kg:30.,cog_m:[1.,0.2,0.4],zero_thermal_strain_reviewed:true};
  let mut l2=l.clone();l2.id="F1".into();l2.start_node=1;l2.end_node=2;
  let p=RigidProjection::build(&nodes,&[l.clone(),l2.clone()],&[]).unwrap();let mut q=vec![0.;18];q[..6].copy_from_slice(&[0.001,0.002,0.003,0.004,0.005,0.006]);
  let u=p.expand(&q);let expected=[0.01,0.002,-0.003,0.004,0.005,0.006];for i in 0..6{assert!((u[12+i]-expected[i]).abs()<1e-14);}
  let mut f=vec![0.;18];f[12..].copy_from_slice(&[10.,-20.,30.,40.,50.,-60.]);let g=p.project_force(&f);assert_eq!(&g[..6],&[10.,-20.,30.,130.,20.,-110.]);
  let dot=|a:&[f64],b:&[f64]|a.iter().zip(b).map(|(x,y)|x*y).sum::<f64>();assert!((dot(&u,&f)-dot(&q,&g)).abs()<1e-14);
  let (ff,m)=rigid_body_load(&l,&nodes,[0.,-9.80665,0.]);assert!((ff[1]+294.1995).abs()<1e-10);assert!((m[0]-117.6798).abs()<1e-10);assert!((m[2]+294.1995).abs()<1e-10);
  assert!(RigidProjection::build(&nodes,&[l,l2],&[0,2]).is_err());
 }
}
