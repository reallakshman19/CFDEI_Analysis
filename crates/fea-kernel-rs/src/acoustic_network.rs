use crate::fluid_1d::C64;
use crate::frames::norm3;
use crate::acoustic_linear::{solve_complex_dense, solve_complex_sparse_faer};
use rayon::prelude::*;
use std::f64::consts::PI;
pub use crate::acoustic_network_types::*;
pub use crate::acoustic_compressor::*;

/// Evaluates an arbitrary branched/looped 3D acoustic piping network via global complex nodal
/// admittance assembly Y(w)*P(w) = Q(w), computing API 618 limits and 3D unbalanced shaking forces.
pub fn solve_branched_acoustic_network(
    cfg: &AcousticNetworkConfig,
) -> Result<AcousticNetworkResult, String> {
    crate::acoustic_input_validation::validate_acoustic_input(cfg)?;
    let n_nodes = cfg.nodes.len();
    if n_nodes < 2 || cfg.pipes.is_empty() {
        return Err("Acoustic network requires >= 2 nodes and >= 1 pipe.".into());
    }
    if cfg.fluid_density_kg_m3 <= 0.0 || cfg.speed_of_sound_m_s <= 10.0 || cfg.line_pressure_pa <= 0.0 {
        return Err("Invalid gas density, speed of sound, or line pressure.".into());
    }
    if cfg.freq_max_hz <= cfg.freq_min_hz || cfg.freq_min_hz < 0.0 {
        return Err("Invalid frequency sweep range.".into());
    }

    let rho = cfg.fluid_density_kg_m3;
    let c = cfg.speed_of_sound_m_s;
    let nu = cfg.kinematic_viscosity_m2_s.unwrap_or(1.2e-5);
    let p_line = cfg.line_pressure_pa;
    let p_bar = (p_line / 1e5).max(1.0);

    // Precompute pipe lengths, unit direction vectors, and flow areas
    struct PipeGeom {
        i: usize,
        j: usize,
        len: f64,
        dir: [f64; 3],
        d_m: f64,
        area: f64,
        zc: f64,
        damp: f64,
    }
    let mut pipe_geoms = Vec::with_capacity(cfg.pipes.len());
    let mut max_id_mm = 50.0f64;

    for p in &cfg.pipes {
        if p.start_node >= n_nodes || p.end_node >= n_nodes {
            return Err(format!("Pipe {} references out-of-bounds node.", p.id));
        }
        let pa = cfg.nodes[p.start_node].position_m;
        let pb = cfg.nodes[p.end_node].position_m;
        let dv = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
        let geom_len = norm3(dv);
        let len = p.length_override_m.unwrap_or(geom_len);
        let dir = if geom_len > 1e-6 {
            [dv[0] / geom_len, dv[1] / geom_len, dv[2] / geom_len]
        } else {
            [1.0, 0.0, 0.0]
        };
        let d_m = p.inner_diameter_mm * 0.001;
        let area = 0.25 * PI * d_m * d_m;
        max_id_mm = max_id_mm.max(p.inner_diameter_mm);
        pipe_geoms.push(PipeGeom {
            i: p.start_node,
            j: p.end_node,
            len,
            dir,
            d_m,
            area,
            zc: (rho * c) / area,
            damp: p.damping_factor.unwrap_or(0.012),
        });
    }

    // Build frequency sweep grid + any explicit discrete compressor harmonic orders
    let steps = cfg.num_freq_steps;
    let mut freqs: Vec<f64> = (0..=steps)
        .map(|k| cfg.freq_min_hz + (cfg.freq_max_hz - cfg.freq_min_hz) * (k as f64 / steps as f64))
        .collect();
    for &fd in &cfg.discrete_freqs_hz {
        if fd >= cfg.freq_min_hz && fd <= cfg.freq_max_hz {
            freqs.push(fd);
        }
    }
    freqs.sort_by(|a, b| a.total_cmp(b));
    freqs.dedup_by(|a, b| (*a - *b).abs() < 1e-5);

    // Parallel frequency sweep across all network frequencies via Rayon
    let solved_freqs: Vec<_> = freqs
        .par_iter()
        .map(|&f| {
            let w = 2.0 * PI * f;
            let k_w = w / c;
            let mut y_map = std::collections::HashMap::<(usize, usize), C64>::with_capacity(pipe_geoms.len() * 4 + n_nodes);
            let mut add_y = |r: usize, c: usize, val: C64| {
                let e = y_map.entry((r, c)).or_insert_with(C64::default);
                *e = e.add(val);
            };
            let mut q_vec = vec![C64::default(); n_nodes];

            // 1. Assemble 2-port damped acoustic pipe admittances (sparse)
            for pg in &pipe_geoms {
                let alpha_visc = ((nu * w) / (2.0 * c * c)).sqrt() / pg.d_m;
                let alpha = pg.damp * k_w + alpha_visc;
                let gl = C64::new(alpha * pg.len, k_w * pg.len);
                let sh = gl.sinh();
                let ch = gl.cosh();
                let denom = C64::new(pg.zc, 0.0).mul(sh);
                let y_self = ch.div(denom);
                let y_mut = C64::new(-1.0, 0.0).div(denom);

                add_y(pg.i, pg.i, y_self);
                add_y(pg.j, pg.j, y_self);
                add_y(pg.i, pg.j, y_mut);
                add_y(pg.j, pg.i, y_mut);
            }

            // 2. Assemble orifice / restriction plate admittances
            for orif in &cfg.orifices {
                if orif.start_node >= n_nodes || orif.end_node >= n_nodes { continue; }
                let z_o = C64::new(orif.resistance_pa_s_m3, w * orif.inertance_kg_m4.unwrap_or(0.0));
                let y_o = C64::new(1.0, 0.0).div(z_o);
                let neg_yo = C64::new(-y_o.re, -y_o.im);
                let (i, j) = (orif.start_node, orif.end_node);
                add_y(i, i, y_o);
                add_y(j, j, y_o);
                add_y(i, j, neg_yo);
                add_y(j, i, neg_yo);
            }

            // 3. Assemble nodal shunts (volume bottles, closed dead legs) and boundary conditions
            let mut open_mask = vec![false; n_nodes];
            for (ni, node) in cfg.nodes.iter().enumerate() {
                if let Some(vol) = node.bottle_volume_m3 {
                    if vol > 0.0 {
                        add_y(ni, ni, C64::new(0.0, (w * vol) / (rho * c * c)));
                    }
                }
                if let Some([dl_len, dl_id_mm]) = node.dead_leg {
                    if dl_len>0.0&&dl_id_mm>0.0 {
                        let d_b = dl_id_mm * 0.001;
                        let a_b = 0.25 * PI * d_b * d_b;
                        let zc_b = (rho * c) / a_b;
                        let gl_b = C64::new(0.01 * k_w * dl_len, k_w * dl_len);
                        add_y(ni, ni, gl_b.tanh().div(C64::new(zc_b, 0.0)));
                    }
                }
                let bc = node.bc_kind.to_lowercase();
                if bc == "open" {
                    open_mask[ni] = true;
                } else if bc == "anechoic" {
                    let d_a = crate::acoustic_input_validation::termination_diameter_mm(cfg, ni) * 0.001;
                    let a_a = 0.25 * PI * d_a * d_a;
                    add_y(ni, ni, C64::new(a_a / (rho * c), 0.0));
                }
            }

            // 4. Assemble harmonic volume-velocity sources
            for src in &cfg.sources {
                if src.node_index < n_nodes {
                    q_vec[src.node_index] = q_vec[src.node_index].add(C64::new(src.q_re_m3_s, src.q_im_m3_s));
                }
            }

            // 5. Enforce Dirichlet P = 0 on open plenum/vessel nodes and solve via sparse 2N x 2N faer::sp_lu
            let original_y = y_map.clone();
            let original_q = q_vec.clone();
            y_map.retain(|&(r, c), _| !open_mask[r] && !open_mask[c]);
            for ni in 0..n_nodes {
                if open_mask[ni] {
                    y_map.insert((ni, ni), C64::new(1.0, 0.0));
                    q_vec[ni] = C64::default();
                }
            }

            let p_nodes = if n_nodes <= 12 {
                let mut y_dense = vec![C64::default(); n_nodes * n_nodes];
                for ((r, c), v) in y_map {
                    y_dense[r * n_nodes + c] = v;
                }
                solve_complex_dense(n_nodes, &y_dense, &q_vec)?
            } else {
                let entries: Vec<(usize, usize, C64)> = y_map.into_iter().map(|((r, c), v)| (r, c, v)).collect();
                solve_complex_sparse_faer(n_nodes, &entries, &q_vec)?
            };
            if p_nodes.iter().any(|p| !p.re.is_finite() || !p.im.is_finite()) { return Err("Non-finite acoustic solution.".into()); }
            let mut yp = vec![C64::default(); n_nodes];
            let mut scale = vec![0.0f64; n_nodes];
            for ((r, c), y) in original_y {
                let term = y.mul(p_nodes[c]);
                yp[r] = yp[r].add(term);
                scale[r] += term.abs();
            }
            let mut continuity_rel_error = 0.0f64;
            let mut source_power_w = 0.0;
            let mut absorbed_power_w = 0.0;
            for i in 0..n_nodes {
                let p = p_nodes[i];
                let q = original_q[i];
                if !open_mask[i] {
                    continuity_rel_error = continuity_rel_error.max(yp[i].sub(q).abs() / scale[i].max(q.abs()).max(1e-18));
                }
                source_power_w += 0.5 * (p.re*q.re + p.im*q.im);
                absorbed_power_w += 0.5 * (p.re*yp[i].re + p.im*yp[i].im);
            }
            if !continuity_rel_error.is_finite() || continuity_rel_error>1e-7 {return Err(format!("Acoustic continuity residual {:.3e} exceeds tolerance at {} Hz.",continuity_rel_error,f));}
            let node_pp_pa: Vec<f64> = p_nodes.iter().map(|p| 2.0 * p.abs()).collect();
            let max_pp = node_pp_pa.iter().copied().fold(0.0f64, f64::max);
            let max_pct = (max_pp / p_line) * 100.0;
            // API 618 Guideline 2 allowable peak-to-peak limit (%) capped at 7% Guideline 1 ceiling
            let api_lim = (400.0 / (p_bar * max_id_mm * f.max(1.0)).sqrt()).clamp(0.5, 7.0);

            // Compute exact 3D unbalanced shaking force amplitude on every pipe reach
            let mut reach_forces = Vec::with_capacity(pipe_geoms.len());
            let mut max_f = 0.0f64;
            for pg in &pipe_geoms {
                let dp_amp = p_nodes[pg.i].sub(p_nodes[pg.j]).abs();
                let f_mag = dp_amp * pg.area;
                max_f = max_f.max(f_mag);
                reach_forces.push((f_mag, [f_mag * pg.dir[0], f_mag * pg.dir[1], f_mag * pg.dir[2]]));
            }

            Ok::<_, String>((
                AcousticNetworkSweepPoint {
                    frequency_hz: f,
                    max_pulsation_pp_pa: max_pp,
                    max_pulsation_pct: max_pct,
                    api618_limit_pct: api_lim,
                    max_shaking_force_n: max_f,
                    node_pp_pa,
                    node_pressure_re_pa: p_nodes.iter().map(|p| p.re).collect(),
                    node_pressure_im_pa: p_nodes.iter().map(|p| p.im).collect(),
                    continuity_rel_error, source_power_w, absorbed_power_w,
                },
                reach_forces,
            ))
        })
        .collect::<Result<Vec<_>, _>>()?;

    let mut spectrum = Vec::with_capacity(solved_freqs.len());
    let mut node_peaks: Vec<AcousticNodePeakResult> = cfg
        .nodes
        .iter()
        .map(|n| AcousticNodePeakResult {
            node_id: n.id.clone(),
            peak_frequency_hz: cfg.freq_min_hz,
            peak_pulsation_pp_pa: 0.0,
            peak_pulsation_pct: 0.0,
            api618_limit_pct_at_peak: 7.0,
            passes_api618: true,
        })
        .collect();
    let mut reach_peaks: Vec<AcousticReachPeakForce> = cfg
        .pipes
        .iter()
        .map(|p| AcousticReachPeakForce {
            pipe_id: p.id.clone(),
            peak_frequency_hz: cfg.freq_min_hz,
            peak_force_n: 0.0,
            peak_force_vec_n: [0.0; 3],
        })
        .collect();

    let (mut peak_freq, mut peak_pp, mut peak_pct, mut peak_force) = (cfg.freq_min_hz, 0.0f64, 0.0f64, 0.0f64);
    let mut all_pass = true;

    for (pt, rfs) in solved_freqs {
        if pt.max_pulsation_pct > pt.api618_limit_pct {
            all_pass = false;
        }
        if pt.max_pulsation_pp_pa > peak_pp {
            peak_pp = pt.max_pulsation_pp_pa;
            peak_pct = pt.max_pulsation_pct;
            peak_freq = pt.frequency_hz;
        }
        if pt.max_shaking_force_n > peak_force {
            peak_force = pt.max_shaking_force_n;
        }
        for (ni, &pp_n) in pt.node_pp_pa.iter().enumerate() {
            let pct_n = (pp_n / p_line) * 100.0;
            if pp_n > node_peaks[ni].peak_pulsation_pp_pa {
                node_peaks[ni].peak_pulsation_pp_pa = pp_n;
                node_peaks[ni].peak_pulsation_pct = pct_n;
                node_peaks[ni].peak_frequency_hz = pt.frequency_hz;
                node_peaks[ni].api618_limit_pct_at_peak = pt.api618_limit_pct;
            }
            if pct_n > pt.api618_limit_pct {
                node_peaks[ni].passes_api618 = false;
            }
        }
        for (pi, (fm, fv)) in rfs.into_iter().enumerate() {
            if fm > reach_peaks[pi].peak_force_n {
                reach_peaks[pi].peak_force_n = fm;
                reach_peaks[pi].peak_force_vec_n = fv;
                reach_peaks[pi].peak_frequency_hz = pt.frequency_hz;
            }
        }
        spectrum.push(pt);
    }

    // Detect acoustic standing-wave resonance peaks across sweep
    let mut acoustic_modes_hz = Vec::new();
    for i in 1..spectrum.len().saturating_sub(1) {
        let prev = spectrum[i - 1].max_pulsation_pp_pa;
        let curr = spectrum[i].max_pulsation_pp_pa;
        let next = spectrum[i + 1].max_pulsation_pp_pa;
        if curr > prev && curr > next && curr > peak_pp * 0.12 {
            acoustic_modes_hz.push(spectrum[i].frequency_hz);
        }
    }

    Ok(AcousticNetworkResult {
        node_count: n_nodes,
        pipe_count: cfg.pipes.len(),
        peak_frequency_hz: peak_freq,
        peak_pulsation_pp_pa: peak_pp,
        peak_pulsation_pct: peak_pct,
        peak_shaking_force_n: peak_force,
        passes_api618: all_pass,
        acoustic_modes_hz,
        node_peaks,
        reach_peak_forces: reach_peaks,
        spectrum,
    })
}
