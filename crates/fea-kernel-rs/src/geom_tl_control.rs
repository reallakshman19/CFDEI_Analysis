//! Bounded element-level St Venant–Kirchhoff TL candidate adapted from supplied P3.2.
//! The global Newton/buckling solver is deliberately not enabled.
use crate::elements::ElasticConstants;
use crate::stress::von_mises_from_tensor;
use crate::types::ElementType;
const ALPHA_GP: f64 = 0.5854101966249685;
const BETA_GP: f64 = 0.1381966011250105;
const TET_GAUSS_4: [[f64; 4]; 4] = [
    [BETA_GP, BETA_GP, BETA_GP, 1.0 / 24.0],
    [ALPHA_GP, BETA_GP, BETA_GP, 1.0 / 24.0],
    [BETA_GP, ALPHA_GP, BETA_GP, 1.0 / 24.0],
    [BETA_GP, BETA_GP, ALPHA_GP, 1.0 / 24.0],
];

struct TlElemCache {
    gp_count: usize,
    n_nodes: usize,
    _volume_m3: f64,
    dnx: Vec<f64>,
    dny: Vec<f64>,
    dnz: Vec<f64>,
    weights: Vec<f64>,
}

#[inline]
fn eval_tet10_derivs(xi: f64, eta: f64, zeta: f64) -> ([f64; 10], [f64; 10], [f64; 10]) {
    let l0 = 1.0 - xi - eta - zeta;
    let (l1, l2, l3) = (xi, eta, zeta);
    let d0 = -(4.0 * l0 - 1.0);
    let d_xi = [d0, 4.0 * l1 - 1.0, 0.0, 0.0, 4.0 * (l0 - l1), 4.0 * l2, -4.0 * l2, -4.0 * l3, 0.0, 4.0 * l3];
    let d_eta = [d0, 0.0, 4.0 * l2 - 1.0, 0.0, -4.0 * l1, 4.0 * l1, 4.0 * (l0 - l2), -4.0 * l3, 4.0 * l3, 0.0];
    let d_zeta = [d0, 0.0, 0.0, 4.0 * l3 - 1.0, -4.0 * l1, 0.0, -4.0 * l2, 4.0 * (l0 - l3), 4.0 * l2, 4.0 * l1];
    (d_xi, d_eta, d_zeta)
}

#[inline]
fn invert_3x3(j: &[f64; 9]) -> ([f64; 9], f64) {
    let (a, b, c, d, e, f, g, h, i) = (j[0], j[1], j[2], j[3], j[4], j[5], j[6], j[7], j[8]);
    let c00 = e * i - f * h;
    let c01 = -(d * i - f * g);
    let c02 = d * h - e * g;
    let det = a * c00 + b * c01 + c * c02;
    if det.abs() < 1e-24 {
        return ([0.0; 9], 0.0);
    }
    let id = 1.0 / det;
    (
        [
            c00 * id, -(b * i - c * h) * id, (b * f - c * e) * id,
            c01 * id, (a * i - c * g) * id, -(a * f - c * d) * id,
            c02 * id, -(a * h - b * g) * id, (a * e - b * d) * id,
        ],
        det,
    )
}

fn build_tl_cache(node_coords: &[f64], nodes: &[u32], elem_type: ElementType) -> Result<TlElemCache, String> {
    match elem_type {
        ElementType::Tet4 => {
            let mut x = [0.0; 4]; let mut y = [0.0; 4]; let mut z = [0.0; 4];
            for a in 0..4 {
                let i = nodes[a] as usize * 3;
                x[a] = node_coords[i]; y[a] = node_coords[i + 1]; z[a] = node_coords[i + 2];
            }
            let j = [
                x[1] - x[0], x[2] - x[0], x[3] - x[0],
                y[1] - y[0], y[2] - y[0], y[3] - y[0],
                z[1] - z[0], z[2] - z[0], z[3] - z[0],
            ];
            let (inv, det) = invert_3x3(&j);
            if det <= 1e-24 { return Err(format!("Inverted Tet4 element (detJ={det:.3e}).")); }
            let d_xi = [-1.0, 1.0, 0.0, 0.0];
            let d_eta = [-1.0, 0.0, 1.0, 0.0];
            let d_zeta = [-1.0, 0.0, 0.0, 1.0];
            let mut dnx = vec![0.0; 4]; let mut dny = vec![0.0; 4]; let mut dnz = vec![0.0; 4];
            for a in 0..4 {
                dnx[a] = inv[0] * d_xi[a] + inv[3] * d_eta[a] + inv[6] * d_zeta[a];
                dny[a] = inv[1] * d_xi[a] + inv[4] * d_eta[a] + inv[7] * d_zeta[a];
                dnz[a] = inv[2] * d_xi[a] + inv[5] * d_eta[a] + inv[8] * d_zeta[a];
            }
            let vol = det / 6.0;
            Ok(TlElemCache { gp_count: 1, n_nodes: 4, _volume_m3: vol, dnx, dny, dnz, weights: vec![vol] })
        }
        ElementType::Tet10 => {
            let mut x = [0.0; 10]; let mut y = [0.0; 10]; let mut z = [0.0; 10];
            for a in 0..10 {
                let i = nodes[a] as usize * 3;
                x[a] = node_coords[i]; y[a] = node_coords[i + 1]; z[a] = node_coords[i + 2];
            }
            let mut dnx = vec![0.0; 40]; let mut dny = vec![0.0; 40]; let mut dnz = vec![0.0; 40];
            let mut weights = Vec::with_capacity(4);
            let mut vol = 0.0;
            for (gp, &[xi, eta, zeta, w_ref]) in TET_GAUSS_4.iter().enumerate() {
                let (d_xi, d_eta, d_zeta) = eval_tet10_derivs(xi, eta, zeta);
                let mut j = [0.0; 9];
                for a in 0..10 {
                    j[0] += d_xi[a] * x[a]; j[1] += d_eta[a] * x[a]; j[2] += d_zeta[a] * x[a];
                    j[3] += d_xi[a] * y[a]; j[4] += d_eta[a] * y[a]; j[5] += d_zeta[a] * y[a];
                    j[6] += d_xi[a] * z[a]; j[7] += d_eta[a] * z[a]; j[8] += d_zeta[a] * z[a];
                }
                let (inv, det) = invert_3x3(&j);
                if det <= 1e-24 { return Err(format!("Inverted Tet10 at GP {gp}.")); }
                let w = w_ref * det;
                vol += w;
                weights.push(w);
                let off = gp * 10;
                for a in 0..10 {
                    dnx[off + a] = inv[0] * d_xi[a] + inv[3] * d_eta[a] + inv[6] * d_zeta[a];
                    dny[off + a] = inv[1] * d_xi[a] + inv[4] * d_eta[a] + inv[7] * d_zeta[a];
                    dnz[off + a] = inv[2] * d_xi[a] + inv[5] * d_eta[a] + inv[8] * d_zeta[a];
                }
            }
            Ok(TlElemCache { gp_count: 4, n_nodes: 10, _volume_m3: vol, dnx, dny, dnz, weights })
        }
    }
}

/// Evaluates exact Total-Lagrangian Green-Lagrange internal force vector f_int and
/// exact symmetric tangent stiffness K_T = K_mat + K_geo for a single Tet4/Tet10 element.
fn eval_tl_element(
    cache: &TlElemCache,
    nodes: &[u32],
    u_global: &[f64],
    ec: &ElasticConstants,
) -> Result<(Vec<f64>, Vec<f64>, f64, f64),String> {
    let n_nodes = cache.n_nodes;
    let dim = n_nodes * 3;
    let mut kt = vec![0.0f64; dim * dim];
    let mut f_int = vec![0.0f64; dim];
    let mut max_vm = 0.0f64;
    let mut energy=0.0;

    let c_mat = [
        [ec.c11, ec.c12, ec.c12, 0.0, 0.0, 0.0],
        [ec.c12, ec.c11, ec.c12, 0.0, 0.0, 0.0],
        [ec.c12, ec.c12, ec.c11, 0.0, 0.0, 0.0],
        [0.0, 0.0, 0.0, ec.mu, 0.0, 0.0],
        [0.0, 0.0, 0.0, 0.0, ec.mu, 0.0],
        [0.0, 0.0, 0.0, 0.0, 0.0, ec.mu],
    ];

    for gp in 0..cache.gp_count {
        let off = gp * n_nodes;
        let w = cache.weights[gp];

        // Deformation gradient F[i][J] = delta_iJ + sum_a u_{a,i} * dN_a/dX_J
        let mut f_def = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
        for a in 0..n_nodes {
            let ni = nodes[a] as usize * 3;
            let (ux, uy, uz) = (u_global[ni], u_global[ni + 1], u_global[ni + 2]);
            let (gx, gy, gz) = (cache.dnx[off + a], cache.dny[off + a], cache.dnz[off + a]);
            f_def[0][0] += ux * gx; f_def[0][1] += ux * gy; f_def[0][2] += ux * gz;
            f_def[1][0] += uy * gx; f_def[1][1] += uy * gy; f_def[1][2] += uy * gz;
            f_def[2][0] += uz * gx; f_def[2][1] += uz * gy; f_def[2][2] += uz * gz;
        }

        let f=f_def;
        let det_f=f[0][0]*(f[1][1]*f[2][2]-f[1][2]*f[2][1])-f[0][1]*(f[1][0]*f[2][2]-f[1][2]*f[2][0])+f[0][2]*(f[1][0]*f[2][1]-f[1][1]*f[2][0]);
        if !det_f.is_finite()||det_f<=0.0{return Err("Inverted deformed element (detF <= 0).".into());}
        // Green-Lagrange strain E = 0.5 * (F^T * F - I) in engineering Voigt [Exx, Eyy, Ezz, 2Exy, 2Eyz, 2Ezx]
        let ft_f = |r: usize, c: usize| -> f64 {
            f_def[0][r] * f_def[0][c] + f_def[1][r] * f_def[1][c] + f_def[2][r] * f_def[2][c]
        };
        let e_v = [
            0.5 * (ft_f(0, 0) - 1.0),
            0.5 * (ft_f(1, 1) - 1.0),
            0.5 * (ft_f(2, 2) - 1.0),
            ft_f(0, 1),
            ft_f(1, 2),
            ft_f(2, 0),
        ];

        // Second Piola-Kirchhoff stress S = C : E
        let tr_e = e_v[0] + e_v[1] + e_v[2];
        let s_v = [
            ec.c12 * tr_e + 2.0 * ec.mu * e_v[0],
            ec.c12 * tr_e + 2.0 * ec.mu * e_v[1],
            ec.c12 * tr_e + 2.0 * ec.mu * e_v[2],
            ec.mu * e_v[3],
            ec.mu * e_v[4],
            ec.mu * e_v[5],
        ];
        max_vm = max_vm.max(von_mises_from_tensor(s_v));
        energy+=0.5*w*e_v.iter().zip(s_v).map(|(e,s)|e*s).sum::<f64>();

        // Build B_L columns (6 x dim)
        let mut bl = vec![[0.0f64; 6]; dim];
        for a in 0..n_nodes {
            let (gx, gy, gz) = (cache.dnx[off + a], cache.dny[off + a], cache.dnz[off + a]);
            for i in 0..3 {
                let col = a * 3 + i;
                bl[col] = [
                    f_def[i][0] * gx,
                    f_def[i][1] * gy,
                    f_def[i][2] * gz,
                    f_def[i][0] * gy + f_def[i][1] * gx,
                    f_def[i][1] * gz + f_def[i][2] * gy,
                    f_def[i][2] * gx + f_def[i][0] * gz,
                ];
            }
        }

        // f_int += w * B_L^T * S
        for col in 0..dim {
            let mut dot = 0.0;
            for k in 0..6 { dot += bl[col][k] * s_v[k]; }
            f_int[col] += w * dot;
        }

        // K_mat += w * B_L^T * C * B_L
        let mut c_bl = vec![[0.0f64; 6]; dim];
        for col in 0..dim {
            for r in 0..6 {
                let mut sum = 0.0;
                for k in 0..6 { sum += c_mat[r][k] * bl[col][k]; }
                c_bl[col][r] = sum;
            }
        }
        for i in 0..dim {
            for j in i..dim {
                let mut v = 0.0;
                for k in 0..6 { v += bl[i][k] * c_bl[j][k]; }
                let val = w * v;
                kt[i * dim + j] += val;
                if i != j { kt[j * dim + i] += val; }
            }
        }

        // K_geo += w * (grad_0 N_a^T * S * grad_0 N_b) * I_3
        let s33 = [
            [s_v[0], s_v[3], s_v[5]],
            [s_v[3], s_v[1], s_v[4]],
            [s_v[5], s_v[4], s_v[2]],
        ];
        for a in 0..n_nodes {
            let ga = [cache.dnx[off + a], cache.dny[off + a], cache.dnz[off + a]];
            let s_ga = [
                s33[0][0] * ga[0] + s33[0][1] * ga[1] + s33[0][2] * ga[2],
                s33[1][0] * ga[0] + s33[1][1] * ga[1] + s33[1][2] * ga[2],
                s33[2][0] * ga[0] + s33[2][1] * ga[1] + s33[2][2] * ga[2],
            ];
            for b in a..n_nodes {
                let gb = [cache.dnx[off + b], cache.dny[off + b], cache.dnz[off + b]];
                let g_ab = w * (gb[0] * s_ga[0] + gb[1] * s_ga[1] + gb[2] * s_ga[2]);
                for d in 0..3 {
                    let r = a * 3 + d;
                    let c = b * 3 + d;
                    kt[r * dim + c] += g_ab;
                    if a != b { kt[c * dim + r] += g_ab; }
                }
            }
        }
    }

    if !energy.is_finite()||!f_int.iter().chain(&kt).all(|v|v.is_finite()){return Err("Nonfinite TL response.".into());}
    Ok((f_int, kt, max_vm,energy))
}


/// Explicit isolated candidate. Stress is second Piola–Kirchhoff, not Cauchy or code stress.
/// Tet10 uses the stated four-point integration; non-affine problem accuracy is not yet qualified.
pub fn evaluate_tl_control(node_coords:&[f64],element_type:ElementType,displacements:&[f64],ec:&ElasticConstants)->Result<(Vec<f64>,Vec<f64>,f64,f64),String>{
 let n=match element_type{ElementType::Tet4=>4,ElementType::Tet10=>10};
 if node_coords.len()!=3*n||displacements.len()!=3*n||!node_coords.iter().chain(displacements).all(|x|x.is_finite()){return Err("Invalid TL control geometry/displacements.".into());}
 if ![ec.c11,ec.c12,ec.mu].iter().all(|x|x.is_finite())||ec.mu<=0.0||ec.c12+2.0*ec.mu/3.0<=0.0||(ec.c11-ec.c12-2.0*ec.mu).abs()>1e-12*ec.c11.abs().max(1.0){return Err("Invalid elastic constants.".into());}
 let ids:Vec<u32>=(0..n as u32).collect();
 let cache=build_tl_cache(node_coords,&ids,element_type)?;
 eval_tl_element(&cache,&ids,displacements,ec)
}
#[cfg(test)]
#[path="geom_tl_control_tests.rs"]
mod tests;
