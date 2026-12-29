use crate::acoustic_network_types::{AcousticNetworkConfig, AcousticHarmonicSource};
use crate::acoustic_network::solve_branched_acoustic_network;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

// ==============================================================================
// MULTI-THROW RECIPROCATING COMPRESSOR CYLINDER FLOW HARMONIC SYNTHESIZER
// ==============================================================================

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CompressorCylinderConfig {
    pub rpm: f64,
    pub bore_mm: f64,
    pub stroke_mm: f64,
    pub rod_diameter_mm: f64,
    pub conrod_length_mm: f64,
    pub double_acting: bool,
    /// Clearance fraction c_cl (e.g. 0.12 = 12% clearance volume)
    pub clearance_fraction: f64,
    /// Pressure ratio P_discharge / P_suction
    pub pressure_ratio: f64,
    /// Polytropic exponent k (default 1.3)
    pub gamma: f64,
    /// Crank phase angles (degrees) for each parallel throw feeding the header (e.g. [0, 180] or [0, 120, 240])
    pub throw_phases_deg: Vec<f64>,
    pub max_harmonic_order: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct CompressorHarmonicOrder {
    pub order: usize,
    pub frequency_hz: f64,
    pub q_re_m3_s: f64,
    pub q_im_m3_s: f64,
    pub amplitude_m3_s: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct CompressorHarmonicOutput {
    pub fundamental_hz: f64,
    pub mean_discharge_flow_m3_s: f64,
    pub volumetric_efficiency: f64,
    pub harmonics: Vec<CompressorHarmonicOrder>,
}

/// Computes exact Fourier complex volume-velocity harmonics Q_n (n = 1..max_order) of a
/// multi-throw single- or double-acting reciprocating compressor discharging into a header
/// using exact slider-crank kinematics and polytropic valve-open crank angles.
pub fn synthesize_compressor_harmonics(
    cfg: &CompressorCylinderConfig,
) -> Result<CompressorHarmonicOutput, String> {
    if cfg.rpm <= 1.0 || cfg.bore_mm <= 5.0 || cfg.stroke_mm <= 5.0 || cfg.throw_phases_deg.is_empty() {
        return Err("Invalid reciprocating compressor cylinder parameters.".into());
    }
    let f1 = cfg.rpm / 60.0;
    let omega = 2.0 * PI * f1;
    let r_crank = (cfg.stroke_mm * 0.001) * 0.5;
    let l_rod = (cfg.conrod_length_mm * 0.001).max(r_crank * 2.2);
    let lam_cr = r_crank / l_rod;

    let d_b = cfg.bore_mm * 0.001;
    let d_r = (cfg.rod_diameter_mm * 0.001).min(d_b * 0.8);
    let a_he = 0.25 * PI * d_b * d_b;
    let a_ce = 0.25 * PI * (d_b * d_b - d_r * d_r);

    let k_poly = cfg.gamma.clamp(1.05, 1.67);
    let pr = cfg.pressure_ratio.max(1.05);
    let c_cl = cfg.clearance_fraction.clamp(0.02, 0.45);
    // Exact polytropic volumetric efficiency: eta_v = 1 - c_cl * (PR^(1/k) - 1)
    let eta_v = (1.0 - c_cl * (pr.powf(1.0 / k_poly) - 1.0)).clamp(0.15, 0.99);

    // Discharge valve opens during compression stroke when normalized piston position crosses x_open
    // For compression from BDC (theta=0, x=0) to TDC (theta=pi, x=1):
    // V(x) = V_s * (1 + c_cl - x); V_open / V_bdc = PR^(-1/k) => x_open = (1 + c_cl) * (1 - PR^(-1/k))
    let x_open_disc = ((1.0 + c_cl) * (1.0 - pr.powf(-1.0 / k_poly))).clamp(0.05, 0.95);

    let n_samp = 720usize;
    let mut q_total_t = vec![0.0f64; n_samp];

    for &phase_deg in &cfg.throw_phases_deg {
        let ph = phase_deg.to_radians();
        for s in 0..n_samp {
            let th = (2.0 * PI * (s as f64) / (n_samp as f64)) + ph;
            // Exact slider-crank position from BDC (0 at theta=0, 1 at theta=pi) and velocity dx/dtheta
            let st = th.sin();
            let ct = th.cos();
            let rad = (1.0 - lam_cr * lam_cr * st * st).max(1e-6).sqrt();
            // Position normalized to [0, 1]: x = 0.5*(1 - cos(th)) + (1 - rad)/(2*lam_cr)
            let x_he = (0.5 * (1.0 - ct) + (1.0 - rad) / (2.0 * lam_cr)).clamp(0.0, 1.0);
            let v_piston = r_crank * omega * (st + (lam_cr * st * ct) / rad); // >0 on HE compression (0..pi)

            // Head-End discharge (v_piston > 0 and x_he >= x_open_disc)
            if v_piston > 0.0 && x_he >= x_open_disc {
                q_total_t[s] += a_he * v_piston;
            }
            // Crank-End discharge (180 deg opposite stroke: v_piston < 0 and (1 - x_he) >= x_open_disc)
            if cfg.double_acting && v_piston < 0.0 && (1.0 - x_he) >= x_open_disc {
                q_total_t[s] += a_ce * (-v_piston);
            }
        }
    }

    let mean_q = q_total_t.iter().sum::<f64>() / (n_samp as f64);
    let max_ord = cfg.max_harmonic_order.clamp(1, 16);
    let mut harmonics = Vec::with_capacity(max_ord);

    for ord in 1..=max_ord {
        let mut re = 0.0;
        let mut im = 0.0;
        for s in 0..n_samp {
            let ang = (2.0 * PI * (ord as f64) * (s as f64)) / (n_samp as f64);
            re += q_total_t[s] * ang.cos();
            im -= q_total_t[s] * ang.sin();
        }
        let scale = 2.0 / (n_samp as f64);
        re *= scale;
        im *= scale;
        harmonics.push(CompressorHarmonicOrder {
            order: ord,
            frequency_hz: f1 * (ord as f64),
            q_re_m3_s: re,
            q_im_m3_s: im,
            amplitude_m3_s: re.hypot(im),
        });
    }

    Ok(CompressorHarmonicOutput {
        fundamental_hz: f1,
        mean_discharge_flow_m3_s: mean_q,
        volumetric_efficiency: eta_v,
        harmonics,
    })
}


// ==============================================================================
// API 618 DESIGN APPROACH 3 — VARIABLE-SPEED RPM ACOUSTIC SWEEP
// ==============================================================================

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Api618SpeedSweepConfig {
    pub network: AcousticNetworkConfig,
    pub compressor: CompressorCylinderConfig,
    /// Node index where compressor discharge cylinders inject flow harmonics
    pub injection_node_index: usize,
    pub rpm_min: f64,
    pub rpm_max: f64,
    pub num_rpm_steps: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct Api618RpmPoint {
    pub rpm: f64,
    pub fundamental_hz: f64,
    pub governing_order: usize,
    pub governing_freq_hz: f64,
    pub rss_pulsation_pct: f64,
    pub max_order_pulsation_pct: f64,
    pub api618_limit_pct: f64,
    pub max_shaking_force_n: f64,
    pub passes_api618: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Api618SpeedSweepResult {
    pub worst_rpm: f64,
    pub worst_order: usize,
    pub worst_pulsation_pct: f64,
    pub worst_shaking_force_n: f64,
    pub passes_all_speeds: bool,
    pub critical_rpms: Vec<f64>,
    pub sweep: Vec<Api618RpmPoint>,
}

/// Evaluates API 618 Design Approach 3 across a variable-speed compressor RPM envelope,
/// coupling exact multi-throw cylinder harmonics Q_n(RPM) into the sparse 3D acoustic network.
pub fn solve_api618_speed_sweep(cfg: &Api618SpeedSweepConfig) -> Result<Api618SpeedSweepResult, String> {
    if !cfg.rpm_min.is_finite() || !cfg.rpm_max.is_finite() || cfg.rpm_max <= cfg.rpm_min || cfg.rpm_min <= 10.0 {
        return Err("API 618 speed sweep requires 10 < rpm_min < rpm_max.".into());
    }
    if !(5..=120).contains(&cfg.num_rpm_steps) || cfg.injection_node_index >= cfg.network.nodes.len() || cfg.network.nodes[cfg.injection_node_index].bc_kind == "open" { return Err("Invalid RPM intervals or injection node.".into()); }
    let mut preflight = cfg.network.clone();
    preflight.sources = vec![AcousticHarmonicSource { node_index: cfg.injection_node_index, q_re_m3_s: 0.0, q_im_m3_s: 0.0 }];
    crate::acoustic_input_validation::validate_acoustic_input(&preflight)?;
    let steps = cfg.num_rpm_steps;
    let rpms: Vec<f64> = (0..=steps)
        .map(|i| cfg.rpm_min + (cfg.rpm_max - cfg.rpm_min) * (i as f64 / steps as f64))
        .collect();

    let sweep: Vec<Api618RpmPoint> = rpms
        .par_iter()
        .map(|&rpm| {
            let mut c_cfg = cfg.compressor.clone();
            c_cfg.rpm = rpm;
            let comp = synthesize_compressor_harmonics(&c_cfg)?;

            let mut rss_sq = 0.0f64;
            let mut max_ord_pct = 0.0f64;
            let mut gov_ord = 1usize;
            let mut gov_freq = comp.fundamental_hz;
            let mut gov_limit = 7.0f64;
            let mut max_force = 0.0f64;
            let mut passes_rpm = true;

            for h in &comp.harmonics {
                if h.amplitude_m3_s < 1e-6 {
                    continue;
                }
                let mut net = cfg.network.clone();
                net.sources = vec![AcousticHarmonicSource {
                    node_index: cfg.injection_node_index,
                    q_re_m3_s: h.q_re_m3_s,
                    q_im_m3_s: h.q_im_m3_s,
                }];
                net.freq_min_hz = (h.frequency_hz - 0.01).max(0.1);
                net.freq_max_hz = h.frequency_hz + 0.01;
                net.num_freq_steps = 1;
                net.discrete_freqs_hz = vec![h.frequency_hz];

                // Evaluate at the exact single harmonic frequency
                let res = solve_branched_acoustic_network(&net)?;
                let pt = res
                    .spectrum
                    .iter()
                    .min_by(|a, b| (a.frequency_hz - h.frequency_hz).abs().total_cmp(&(b.frequency_hz - h.frequency_hz).abs()))
                    .ok_or("Empty harmonic solve")?;

                rss_sq += pt.max_pulsation_pct * pt.max_pulsation_pct;
                max_force = max_force.max(pt.max_shaking_force_n);
                if pt.max_pulsation_pct > pt.api618_limit_pct {
                    passes_rpm = false;
                }
                if pt.max_pulsation_pct > max_ord_pct {
                    max_ord_pct = pt.max_pulsation_pct;
                    gov_ord = h.order;
                    gov_freq = h.frequency_hz;
                    gov_limit = pt.api618_limit_pct;
                }
            }

            let rss_pct = rss_sq.sqrt();
            if rss_pct > 7.0 {
                passes_rpm = false;
            }
            Ok::<_, String>(Api618RpmPoint {
                rpm,
                fundamental_hz: comp.fundamental_hz,
                governing_order: gov_ord,
                governing_freq_hz: gov_freq,
                rss_pulsation_pct: rss_pct,
                max_order_pulsation_pct: max_ord_pct,
                api618_limit_pct: gov_limit,
                max_shaking_force_n: max_force,
                passes_api618: passes_rpm,
            })
        })
        .collect::<Result<Vec<_>, _>>()?;

    let mut worst_rpm = sweep[0].rpm;
    let mut worst_ord = sweep[0].governing_order;
    let mut worst_pct = 0.0f64;
    let mut worst_force = 0.0f64;
    let mut passes_all = true;
    let mut critical_rpms = Vec::new();

    for pt in &sweep {
        if !pt.passes_api618 {
            passes_all = false;
            critical_rpms.push(pt.rpm);
        }
        if pt.max_order_pulsation_pct > worst_pct {
            worst_pct = pt.max_order_pulsation_pct;
            worst_rpm = pt.rpm;
            worst_ord = pt.governing_order;
        }
        worst_force = worst_force.max(pt.max_shaking_force_n);
    }

    Ok(Api618SpeedSweepResult {
        worst_rpm,
        worst_order: worst_ord,
        worst_pulsation_pct: worst_pct,
        worst_shaking_force_n: worst_force,
        passes_all_speeds: passes_all,
        critical_rpms,
        sweep,
    })
}
