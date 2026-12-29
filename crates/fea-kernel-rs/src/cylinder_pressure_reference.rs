//! Smooth cylinder, plane-strain membrane pressure control. Not a tee, weld or AIV qualification.
use crate::shell_mitc4::{solve_shell_static, ShellStaticConfig, ShellSupport, ShellNodalLoad};
use std::{f64::consts::PI, fs::{create_dir_all, File}, io::Write};
#[test]
#[ignore = "requires independent CalculiX S4 replay"]
fn export_cylinder_pressure_same_mesh_reference() {
    let root = std::env::var("CA_TEE_CCX_OUTPUT").unwrap();
    let (r, t, length, e, nu) = (0.25, 0.005, 0.5, 200e9, 0.3);
    let nz = 4;
    for (nc, pressure) in [(24, 100000.), (48, 100000.), (96, 100000.), (48, -100000.)] {
        let dir = std::path::Path::new(&root).join(format!("cylinder_{nc}_{}", if pressure > 0. {"positive"} else {"negative"}));
        create_dir_all(&dir).unwrap();
        let mut nodes = Vec::new(); let mut conn = Vec::new(); let mut supports = Vec::new();
        let mut forces = vec![[0.; 6]; nc*(nz+1)];
        for j in 0..=nz {
            for i in 0..nc {
                let a = 2.*PI*i as f64/nc as f64;
                let id = j*nc+i;
                nodes.extend([r*a.cos(), r*a.sin(), length*j as f64/nz as f64]);
                // Axial displacement constrained everywhere: plane strain. Remove the
                // three remaining in-plane rigid modes with tangential zero conditions.
                supports.push(ShellSupport{node_index:id,fixed_dofs:[
                    j==0 && i==nc/4, j==0 && (i==0 || i==nc/2), true, false,false,false
                ]});
                if j<nz {
                    let k = j*nc+(i+1)%nc;
                    let q = [id,k,k+nc,id+nc];
                    conn.extend(q.map(|n|n as u32));
                    // Exact integration of constant pressure on the planar four-node face.
                    let center = a + PI/nc as f64;
                    let face = 2.*r*(PI/nc as f64).sin()*length/nz as f64;
                    for n in q { forces[n][0] += pressure*face*center.cos()/4.; forces[n][1] += pressure*face*center.sin()/4.; }
                }
            }
        }
        let loads:Vec<_>=forces.iter().enumerate().map(|(node_index,&load_6dof)|ShellNodalLoad{node_index,load_6dof}).collect();
        let res=solve_shell_static(&ShellStaticConfig{node_coords:nodes.clone(),quad_conn:conn.clone(),thickness_m:t,elem_thickness_m:None,youngs_modulus_pa:e,poissons_ratio:nu,density_kg_m3:7850.,supports:supports.clone(),uniform_pressure_pa:0.,gravity_m_s2:None,nodal_loads:loads}).unwrap();
        let mut n=File::create(dir.join("nodes.csv")).unwrap();writeln!(n,"id,x,y,z").unwrap();
        let mut d=File::create(dir.join("native.csv")).unwrap();writeln!(d,"id,ux,uy,uz,membrane_vm_pa").unwrap();
        for (i,p) in nodes.chunks_exact(3).enumerate() {
            writeln!(n,"{},{:.15e},{:.15e},{:.15e}",i+1,p[0],p[1],p[2]).unwrap();
            let u=&res.full_disp_f64[i*6..i*6+3];
            writeln!(d,"{},{:.15e},{:.15e},{:.15e},{:.15e}",i+1,u[0],u[1],u[2],res.nodal_membrane_vm_f32[i]).unwrap();
        }
        let mut q=File::create(dir.join("elements.csv")).unwrap();writeln!(q,"id,n1,n2,n3,n4").unwrap();
        for (i,a) in conn.chunks_exact(4).enumerate(){writeln!(q,"{},{},{},{},{}",i+1,a[0]+1,a[1]+1,a[2]+1,a[3]+1).unwrap();}
        let mut b=File::create(dir.join("constraints.csv")).unwrap();writeln!(b,"node,dof").unwrap();
        for s in supports {for (i,f) in s.fixed_dofs.iter().enumerate(){if *f {writeln!(b,"{},{}",s.node_index+1,i+1).unwrap();}}}
        let mut f=File::create(dir.join("loads.csv")).unwrap();writeln!(f,"node,dof,value").unwrap();
        for (i,v) in forces.iter().enumerate(){for k in 0..2 {writeln!(f,"{},{},{:.15e}",i+1,k+1,v[k]).unwrap();}}
        assert!(res.max_disp_m.is_finite() && res.max_disp_m>0.);
    }
}
