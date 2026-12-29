use crate::shell_mitc4::{solve_shell_static,ShellStaticConfig,ShellSupport,ShellNodalLoad};
fn plate()->ShellStaticConfig{
    ShellStaticConfig{node_coords:vec![0.,0.,0.,1.,0.,0.,1.,0.2,0.,0.,0.2,0.],quad_conn:vec![0,1,2,3],thickness_m:0.01,elem_thickness_m:None,youngs_modulus_pa:200e9,poissons_ratio:0.3,density_kg_m3:7850.,supports:vec![ShellSupport{node_index:0,fixed_dofs:[true;6]},ShellSupport{node_index:3,fixed_dofs:[true;6]}],uniform_pressure_pa:-1000.,gravity_m_s2:None,nodal_loads:vec![]}
}
#[test]
fn shell_signed_pressure_force_and_moment_recover_original_rhs(){
    let out=solve_shell_static(&plate()).unwrap();let a=out.audit;
    assert!((a.total_applied_force_n[2]+200.).abs()<1e-8);
    assert!((a.total_reaction_force_n[2]-200.).abs()<1e-5);
    assert!((a.total_applied_moment_nm[1]-100.).abs()<1e-8);
    assert!((a.total_reaction_moment_nm[1]+100.).abs()<1e-5);
    assert!(a.force_balance_rel_error<1e-8);
    assert!(a.moment_balance_rel_error<1e-8);
    assert!(out.nodal_disp_f32[5]<0.);
}
#[test]
fn shell_fixed_node_load_not_removed_from_equilibrium_receipt(){
    let mut cfg=plate();cfg.uniform_pressure_pa=0.;cfg.nodal_loads=vec![ShellNodalLoad{node_index:0,load_6dof:[0.,0.,-50.,0.,0.,0.]},ShellNodalLoad{node_index:1,load_6dof:[0.,0.,-100.,0.,0.,0.]}];
    let a=solve_shell_static(&cfg).unwrap().audit;
    assert!((a.total_applied_force_n[2]+150.).abs()<1e-8);
    assert!((a.total_reaction_force_n[2]-150.).abs()<1e-5);
    assert!((a.total_reaction_moment_nm[1]+100.).abs()<1e-5);
}
