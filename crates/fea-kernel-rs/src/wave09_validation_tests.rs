use crate::post::linearize_stress_along_line;
use crate::types::ElementType;
#[test]
fn exact_curved_tet10_affine_physical_stress_and_outside_guard(){
    // Move one midside outward; x displacement of the physical face is -0.10 at
    // its midpoint. A physical affine stress field must reproduce exactly.
    let coords=[0.,0.,0.,1.,0.,0.,0.,1.,0.,0.,0.,1.,0.5,0.,0.,0.5,0.5,0.,-0.1,0.5,0.,0.,0.,0.5,0.,0.5,0.5,0.5,0.,0.5];
    let conn=[0,1,2,3,4,5,6,7,8,9];
    let mut stress=[0f32;60];
    for i in 0..10{stress[i*6]=(40e6+1.0e8*coords[3*i]) as f32;}
    let a=[-0.05,0.4,0.05];let b=[0.3,0.4,0.05];
    let r=linearize_stress_along_line(&coords,&conn,ElementType::Tet10,&stress,a,b,41).unwrap();
    assert!((r.membrane_tensor_pa[0]-52.5e6).abs()<10.);
    assert!((r.bending_tensor_pa[0]-17.5e6).abs()<10.);
    assert!(linearize_stress_along_line(&coords,&conn,ElementType::Tet10,&stress,[-0.3,0.4,0.05],b,41).is_err());
}

#[test]
fn shoe_directional_reaction_not_vector_norm_or_gross_friction(){
    use crate::contact_mpc::{run_pipe_shoe_liftoff_submodel,PipeShoeContactConfig};
    let r=run_pipe_shoe_liftoff_submodel(&PipeShoeContactConfig{shoe_length_m:0.3,shoe_width_m:0.2,shoe_height_m:0.08,friction_mu:0.3,vertical_load_n:-100000.,lateral_load_n:15000.,pipe_lateral_stiffness_n_m:1e5}).unwrap();
    assert!(r.converged);
    assert!((r.friction_resultant_kn[0]+15.).abs()<0.01);
    assert!((r.friction_reaction_kn-15.).abs()<0.01);
    assert!((r.friction_resultant_magnitude_kn-r.friction_resultant_kn.iter().map(|v|v*v).sum::<f64>().sqrt()).abs()<1e-8);
    assert!(r.gross_nodal_friction_kn>=r.friction_resultant_magnitude_kn);
}
