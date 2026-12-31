// Geometry-only independent falsifiers; not stress, fatigue or dynamics qualification.
use super::*;
use std::collections::{HashMap, HashSet};

fn cfg(ratio:f64,n:usize)->TeeShellMeshConfig{
    TeeShellMeshConfig {header_od_mm:508.0,header_wall_mm:9.53,header_length_m:1.8,
      branch_od_mm:(508.0-9.53)*ratio+8.18,branch_wall_mm:8.18,branch_length_m:0.6,
      pad_thickness_mm:Some(0.0),pad_outer_radius_mm:Some(165.0),n_circ:Some(n),
      n_rings:Some(6),n_back:Some(8),n_end:Some(4),n_branch:Some(6)}
}
fn cross(a:[f64;3],b:[f64;3])->[f64;3]{[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]}
fn dot(a:[f64;3],b:[f64;3])->f64{a.iter().zip(b.iter()).map(|(x,y)|x*y).sum()}
fn independent_audit(m:&TeeShellMesh)->(usize,f64){
    let n=m.node_coords.len()/3;let mut edges:HashMap<(u32,u32),(usize,i32)>=HashMap::new();
    let mut min_area=f64::INFINITY;
    for q in m.quad_conn.chunks_exact(4){
        assert_eq!(q.iter().collect::<HashSet<_>>().len(),4);
        for i in 0..4{let a=q[i];let b=q[(i+1)%4];assert!((a as usize)<n);let e=edges.entry((a.min(b),a.max(b))).or_insert((0,0));e.0+=1;e.1+=if a<b{1}else{-1};}
        let mut normals=Vec::new();
        for xi in [-1.0_f64/3.0_f64.sqrt(),1.0_f64/3.0_f64.sqrt()]{
          for eta in [-1.0_f64/3.0_f64.sqrt(),1.0_f64/3.0_f64.sqrt()]{
            let du=[-(1.0-eta),1.0-eta,1.0+eta,-(1.0+eta)];
            let dv=[-(1.0-xi),-(1.0+xi),1.0+xi,1.0-xi];
            let mut u=[0.0;3];let mut v=[0.0;3];
            for i in 0..4{for j in 0..3{let p=m.node_coords[3*q[i] as usize+j];u[j]+=p*du[i]*0.25;v[j]+=p*dv[i]*0.25;}}
            let normal=cross(u,v);let area=dot(normal,normal).sqrt();assert!(area.is_finite()&&area>1e-12);min_area=min_area.min(area);normals.push(normal);
          }
        }
        for a in &normals{for b in &normals{assert!(dot(*a,*b)>0.0,"within-quad area-vector reversal");}}
    }
    assert!(edges.values().all(|&(n,s)|n==1||n==2&&s==0),"nonmanifold or misoriented internal edge");
    // Only the three pipe ends may be open; no mid-junction holes.
    let mut bd:HashMap<u32,Vec<u32>>=HashMap::new();
    for (&(a,b),&(count,_)) in &edges{if count==1{bd.entry(a).or_default().push(b);bd.entry(b).or_default().push(a);}}
    assert!(bd.values().all(|v|v.len()==2));
    let mut visited=HashSet::new();let mut loops=0;
    for &first in bd.keys(){if visited.insert(first){loops+=1;let mut stack=vec![first];while let Some(v)=stack.pop(){for &u in &bd[&v]{if visited.insert(u){stack.push(u);}}}}}
    assert_eq!(loops,3);
    (bd.len(),min_area)
}

#[test]
fn exact_equal_and_near_equal_tee_geometry_falsifiers(){
    for ratio in [0.5,0.88,0.99,1.0] {for nc in [24,48,64]{
        let c=cfg(ratio,nc);let m=generate_extended_pipe_tee_mesh(&c).unwrap();
        let (boundary_nodes,min_area)=independent_audit(&m);
        assert_eq!(m.weld_toe_ring.len(),nc);
        for &i in &m.weld_toe_ring{
            let p=&m.node_coords[3*i..3*i+3];
            assert!((p[0].hypot(p[2])-m.branch_mean_radius_m).abs()<1e-10);
            assert!((p[1].hypot(p[2])-m.header_mean_radius_m).abs()<1e-10);
        }
        println!("CA-B07 native geometry ratio={ratio} nc={nc} nodes={} quads={} boundary_nodes={boundary_nodes} min_gauss_area={min_area:e}",m.node_coords.len()/3,m.quad_conn.len()/4);
        if ratio==0.5{let legacy=generate_conformal_pipe_tee_mesh(&c).unwrap();assert_eq!(legacy.node_coords,m.node_coords);assert_eq!(legacy.quad_conn,m.quad_conn);}
    }}
    assert!(generate_conformal_pipe_tee_mesh(&cfg(1.0,24)).is_err());
    assert!(generate_extended_pipe_tee_mesh(&cfg(1.01,24)).is_err());
}
