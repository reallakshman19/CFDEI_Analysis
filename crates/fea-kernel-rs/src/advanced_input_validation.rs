use crate::contact_mpc::{BoltedFlangeSubmodelConfig, ContactMpcSolveConfig, PipeShoeContactConfig};
use crate::plasticity::{J2HardeningModel, PlasticitySolveConfig, ThickCylinderLimitConfig};
use crate::tee_shell_mesh::TeeShellMeshConfig;
fn finite(xs: &[f64]) -> bool { xs.iter().all(|x| x.is_finite()) }
fn positive(xs: &[f64]) -> bool { xs.iter().all(|x| x.is_finite() && *x > 0.0) }
fn nonnegative(xs: &[f64]) -> bool { xs.iter().all(|x| x.is_finite() && *x >= 0.0) }
fn indices(xs: &[u32], n: usize) -> bool {
    !xs.is_empty() && xs.iter().all(|&i| (i as usize) < n)
        && xs.iter().collect::<std::collections::HashSet<_>>().len() == xs.len()
}
fn direction(xs: &[f64; 3]) -> bool { finite(xs) && xs.iter().map(|x| x*x).sum::<f64>() > 1e-20 }
pub fn contact(c: &ContactMpcSolveConfig, n: usize) -> Result<(), String> {
    for z in &c.contact_zones {
        if !indices(&z.node_indices,n) || !finite(&z.plane_origin) || !direction(&z.plane_normal)
            || !nonnegative(&[z.friction_mu])
            || z.gasket_stiffness_n_m3.is_some_and(|k| !positive(&[k]))
            || z.nodal_areas_m2.as_ref().is_some_and(|a| a.len()!=z.node_indices.len() || !positive(a)) {
            return Err(format!("Invalid contact zone {}",z.id));
        }
    }
    for b in &c.bolts {
        if !indices(&b.top_washer_nodes,n) || b.bottom_washer_nodes.as_ref().is_some_and(|a| !indices(a,n) || a.iter().any(|v| b.top_washer_nodes.contains(v)))
            || !direction(&b.axis_dir) || !positive(&[b.preload_force_n,b.bolt_stiffness_n_m]) {
            return Err(format!("Invalid bolt {}",b.id));
        }
    }
    for m in &c.tied_mpcs {
        if !indices(&m.slave_solid_nodes,n) || !finite(&m.master_point) || !finite(&m.master_load_6dof) {
            return Err(format!("Invalid MPC {}",m.id));
        }
    }
    Ok(())
}
pub fn flange(c: &BoltedFlangeSubmodelConfig) -> Result<(), String> {
    if !positive(&[c.inner_radius_m,c.outer_radius_m,c.gasket_outer_radius_m,c.bolt_circle_radius_m,c.flange_thickness_m,c.bolt_preload_n,c.bolt_stiffness_n_m,c.gasket_stiffness_n_m3])
        || !(c.inner_radius_m < c.gasket_outer_radius_m && c.gasket_outer_radius_m < c.bolt_circle_radius_m && c.bolt_circle_radius_m < c.outer_radius_m)
        || !(4..=36).contains(&c.num_bolts) || !nonnegative(&[c.internal_pressure_pa,c.min_gasket_seating_mpa]) || !finite(&[c.external_axial_tension_n]) {
        return Err("Invalid flange radii, bolt/gasket parameters, or operating loads.".into());
    }
    Ok(())
}
pub fn shoe(c: &PipeShoeContactConfig) -> Result<(), String> {
    if !positive(&[c.shoe_length_m,c.shoe_width_m,c.shoe_height_m,c.pipe_lateral_stiffness_n_m]) || !nonnegative(&[c.friction_mu]) || !finite(&[c.vertical_load_n,c.lateral_load_n]) {
        return Err("Invalid shoe dimensions, friction, stiffness or applied load.".into());
    }
    Ok(())
}
fn hardening(h: J2HardeningModel,e:f64,sy:f64) -> bool {
    match h {
        J2HardeningModel::PerfectlyPlastic => true,
        J2HardeningModel::LinearIsotropic{tangent_modulus_pa:t} => nonnegative(&[t]) && t < e,
        J2HardeningModel::VoceSaturation{linear_h_pa:h,saturation_stress_pa:s,exponent_delta:d} => nonnegative(&[h]) && positive(&[s,d]) && s>=sy,
    }
}
pub fn plasticity(c:&PlasticitySolveConfig,sy:f64)->Result<(),String> {
    if !positive(&[sy,c.target_load_factor]) || !(1..=1000).contains(&c.num_load_steps)
        || c.asme_required_margin.is_some_and(|m| !positive(&[m])) || !hardening(c.hardening,c.material.youngs_modulus_pa,sy) {
        return Err("Invalid plasticity load steps, target, yield or hardening parameters.".into());
    }
    Ok(())
}
pub fn cylinder(c:&ThickCylinderLimitConfig)->Result<(),String> {
    if !positive(&[c.inner_radius_m,c.outer_radius_m,c.youngs_modulus_pa,c.yield_strength_pa,c.design_pressure_pa,c.target_load_factor])
        || !c.poissons_ratio.is_finite() || c.poissons_ratio<=-1.0 || c.poissons_ratio>=0.5
        || c.radial_divisions.is_some_and(|r| !(2..=12).contains(&r)) || !(1..=1000).contains(&c.num_load_steps)
        || c.asme_required_margin.is_some_and(|m| !positive(&[m])) || !hardening(c.hardening,c.youngs_modulus_pa,c.yield_strength_pa) {
        return Err("Invalid cylinder geometry, material, pressure, mesh or loading control.".into());
    }
    Ok(())
}
pub fn tee(c:&TeeShellMeshConfig)->Result<(),String>{
    if !positive(&[c.header_od_mm,c.header_wall_mm,c.header_length_m,c.branch_od_mm,c.branch_wall_mm,c.branch_length_m])
        || !nonnegative(&[c.pad_thickness_mm.unwrap_or(0.0),c.pad_outer_radius_mm.unwrap_or(0.0)])
        || (c.pad_thickness_mm.unwrap_or(0.0)>0.0 && c.pad_outer_radius_mm.unwrap_or(0.0)<=0.5*(c.branch_od_mm-c.branch_wall_mm))
        || c.n_circ.is_some_and(|n| !(16..=64).contains(&n) || n%8!=0)
        || c.n_rings.is_some_and(|n| !(4..=16).contains(&n)) || c.n_back.is_some_and(|n| !(4..=24).contains(&n))
        || c.n_end.is_some_and(|n| !(2..=16).contains(&n)) || c.n_branch.is_some_and(|n| !(4..=16).contains(&n)){
        return Err("Invalid tee geometry, pad or explicit O-grid divisions.".into());
    }
    Ok(())
}
