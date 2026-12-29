use crate::frames::{cross3,norm3};
use serde::Serialize;

#[derive(Debug,Clone,Serialize)]
pub struct ShellEquilibriumAudit {
    pub total_applied_force_n:[f64;3],
    pub total_reaction_force_n:[f64;3],
    pub force_balance_rel_error:f64,
    pub total_applied_moment_nm:[f64;3],
    pub total_reaction_moment_nm:[f64;3],
    pub moment_balance_rel_error:f64,
}

/// Compute K_e u_e - F at the original six global DOFs; constrained rotations
/// contribute direct support moments in addition to r cross F. Never infer
/// reactions from a constrained matrix with the original loads eliminated.
pub fn audit_shell_equilibrium(coords:&[f64],conn:&[u32],elems:&[([[f64;24];24],[[f64;24];24],f64,[f64;3])],u:&[f64],applied:&[f64],fixed:&[bool])->ShellEquilibriumAudit {
    let mut internal=vec![0.0;u.len()];
    for (q,(k,_,_,_)) in elems.iter().enumerate(){
        let mut ids=[0usize;24];
        for a in 0..4 { for d in 0..6 {ids[a*6+d]=conn[q*4+a] as usize*6+d;} }
        for a in 0..24 { let mut v=0.0; for b in 0..24 {v+=k[a][b]*u[ids[b]];} internal[ids[a]]+=v; }
    }
    let mut af=[0.0;3];let mut rf=[0.0;3];let mut am=[0.0;3];let mut rm=[0.0;3];
    let mut fs:f64=0.0;let mut ms:f64=0.0;let mut fr:f64=0.0;let mut mr:f64=0.0;
    for n in 0..coords.len()/3 {
        let b=n*6;let p=[coords[n*3],coords[n*3+1],coords[n*3+2]];
        let mut f=[0.0;3];let mut r=[0.0;3];let mut fm=[0.0;3];let mut rr=[0.0;3];
        for d in 0..3 {f[d]=applied[b+d];fm[d]=applied[b+3+d];r[d]=if fixed[b+d]{internal[b+d]-applied[b+d]}else{0.0};rr[d]=if fixed[b+3+d]{internal[b+3+d]-applied[b+3+d]}else{0.0};}
        let a_cross=cross3(p,f);let r_cross=cross3(p,r);
        fs+=norm3(f);fr+=norm3(r);ms+=norm3(fm)+norm3(a_cross);mr+=norm3(rr)+norm3(r_cross);
        for d in 0..3{af[d]+=f[d];rf[d]+=r[d];am[d]+=a_cross[d]+fm[d];rm[d]+=r_cross[d]+rr[d];}
    }
    let err_f=norm3([af[0]+rf[0],af[1]+rf[1],af[2]+rf[2]]);let err_m=norm3([am[0]+rm[0],am[1]+rm[1],am[2]+rm[2]]);
    ShellEquilibriumAudit{total_applied_force_n:af,total_reaction_force_n:rf,force_balance_rel_error:err_f/fs.max(fr).max(1e-12),total_applied_moment_nm:am,total_reaction_moment_nm:rm,moment_balance_rel_error:err_m/ms.max(mr).max(1e-12)}
}
