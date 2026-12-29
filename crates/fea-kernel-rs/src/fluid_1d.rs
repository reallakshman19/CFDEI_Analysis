use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

/// Lightweight complex number for zero-dependency acoustic transfer matrices.
#[derive(Debug, Clone, Copy, Default)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}

impl C64 {
    #[inline]
    pub const fn new(re: f64, im: f64) -> Self {
        Self { re, im }
    }
    #[inline]
    pub fn abs(self) -> f64 {
        self.re.hypot(self.im)
    }
    #[inline]
    pub fn add(self, o: Self) -> Self {
        Self::new(self.re + o.re, self.im + o.im)
    }
    #[inline]
    pub fn sub(self, o: Self) -> Self {
        Self::new(self.re - o.re, self.im - o.im)
    }
    #[inline]
    pub fn mul(self, o: Self) -> Self {
        Self::new(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
    #[inline]
    pub fn div(self, o: Self) -> Self {
        let d = (o.re * o.re + o.im * o.im).max(1e-30);
        Self::new((self.re * o.re + self.im * o.im) / d, (self.im * o.re - self.re * o.im) / d)
    }
    #[inline]
    pub fn cosh(self) -> Self {
        Self::new(self.re.cosh() * self.im.cos(), self.re.sinh() * self.im.sin())
    }
    #[inline]
    pub fn sinh(self) -> Self {
        Self::new(self.re.sinh() * self.im.cos(), self.re.cosh() * self.im.sin())
    }
    #[inline]
    pub fn tanh(self) -> Self {
        self.sinh().div(self.cosh())
    }
}

/// 2x2 complex acoustic transfer matrix mapping [P_in, Q_in]^T -> [P_out, Q_out]^T.
#[derive(Debug, Clone, Copy)]
struct Tm2 {
    a: C64,
    b: C64,
    c: C64,
    d: C64,
}

impl Tm2 {
    fn identity() -> Self {
        Self {
            a: C64::new(1.0, 0.0),
            b: C64::new(0.0, 0.0),
            c: C64::new(0.0, 0.0),
            d: C64::new(1.0, 0.0),
        }
    }
    fn mul(self, o: Self) -> Self {
        Self {
            a: self.a.mul(o.a).add(self.b.mul(o.c)),
            b: self.a.mul(o.b).add(self.b.mul(o.d)),
            c: self.c.mul(o.a).add(self.d.mul(o.c)),
            d: self.c.mul(o.b).add(self.d.mul(o.d)),
        }
    }
    fn apply(self, p: C64, q: C64) -> (C64, C64) {
        (self.a.mul(p).add(self.b.mul(q)), self.c.mul(p).add(self.d.mul(q)))
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AcousticElement {
    /// Straight pipe reach of length L (m) and internal diameter (mm)
    Pipe {
        length_m: f64,
        inner_diameter_mm: f64,
        /// Optional acoustic damping ratio per wavelength (default 0.015)
        damping_factor: Option<f64>,
    },
    /// Resistive orifice plate (pressure drop Delta_P_bar / linear acoustic resistance Pa*s/m^3)
    Orifice {
        resistance_pa_s_m3: f64,
    },
    /// Closed side-branch dead leg acting as shunt acoustic admittance Y = (1/Zc_b) * tanh(gamma * L_b)
    ClosedSideBranch {
        length_m: f64,
        inner_diameter_mm: f64,
    },
    /// Pulsation dampener / snubber volume V (m^3) acting as lumped acoustic compliance Y = i*w*V/(rho*c^2)
    VolumeBottle {
        volume_m3: f64,
    },
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum OutletAcousticBc {
    /// Open vessel / infinite plenum (P_out = 0)
    Open,
    /// Closed dead-end valve (Q_out = 0)
    Closed,
    /// Non-reflecting anechoic termination (P_out = Z_c * Q_out)
    Anechoic,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AcousticTmmConfig {
    pub fluid_density_kg_m3: f64,
    pub speed_of_sound_m_s: f64,
    pub line_pressure_pa: f64,
    /// Inlet reciprocating/centrifugal harmonic volume-velocity amplitude Q_0 (m^3/s, 0-peak)
    pub source_flow_amplitude_m3_s: f64,
    pub outlet_bc: OutletAcousticBc,
    pub elements: Vec<AcousticElement>,
    pub freq_min_hz: f64,
    pub freq_max_hz: f64,
    pub num_freq_steps: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct AcousticFreqPoint {
    pub frequency_hz: f64,
    /// Peak-to-peak acoustic pressure pulsation (Pa) at inlet / max along system
    pub max_pulsation_pp_pa: f64,
    pub max_pulsation_pct_line: f64,
    /// API 618 Guideline 1 / 2 allowable peak-to-peak limit (% of line pressure)
    pub api618_limit_pct: f64,
    /// Maximum unbalanced acoustic shaking force across any pipe reach (N, 0-peak)
    pub max_shaking_force_n: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AcousticTmmResult {
    pub spectrum: Vec<AcousticFreqPoint>,
    pub acoustic_modes_hz: Vec<f64>,
    pub peak_frequency_hz: f64,
    pub peak_pulsation_pp_pa: f64,
    pub peak_pulsation_pct: f64,
    pub peak_shaking_force_n: f64,
    pub passes_api618: bool,
}

fn element_matrix(
    el: &AcousticElement,
    rho: f64,
    c: f64,
    omega: f64,
) -> (Tm2, f64) {
    match el {
        AcousticElement::Pipe {
            length_m,
            inner_diameter_mm,
            damping_factor,
        } => {
            let d = (inner_diameter_mm * 0.001).max(0.005);
            let area = 0.25 * PI * d * d;
            let zc = (rho * c) / area;
            let k = omega / c;
            let alpha = damping_factor.unwrap_or(0.015).max(1e-4) * k;
            let gl = C64::new(alpha * *length_m, k * *length_m);
            let ch = gl.cosh();
            let sh = gl.sinh();
            let tm = Tm2 {
                a: ch,
                b: C64::new(-zc, 0.0).mul(sh),
                c: C64::new(-1.0 / zc, 0.0).mul(sh),
                d: ch,
            };
            (tm, area)
        }
        AcousticElement::Orifice { resistance_pa_s_m3 } => (
            Tm2 {
                a: C64::new(1.0, 0.0),
                b: C64::new(-resistance_pa_s_m3.max(0.0), 0.0),
                c: C64::new(0.0, 0.0),
                d: C64::new(1.0, 0.0),
            },
            0.0,
        ),
        AcousticElement::ClosedSideBranch {
            length_m,
            inner_diameter_mm,
        } => {
            let d = (inner_diameter_mm * 0.001).max(0.005);
            let area = 0.25 * PI * d * d;
            let zc = (rho * c) / area;
            let k = omega / c;
            let gl = C64::new(0.012 * k * *length_m, k * *length_m);
            // Shunt admittance into closed stub: Q_out = Q_in - Y * P_in
            let y = gl.tanh().div(C64::new(zc, 0.0));
            (
                Tm2 {
                    a: C64::new(1.0, 0.0),
                    b: C64::new(0.0, 0.0),
                    c: C64::new(-y.re, -y.im),
                    d: C64::new(1.0, 0.0),
                },
                0.0,
            )
        }
        AcousticElement::VolumeBottle { volume_m3 } => {
            let y_im = (omega * volume_m3.max(1e-6)) / (rho * c * c);
            (
                Tm2 {
                    a: C64::new(1.0, 0.0),
                    b: C64::new(0.0, 0.0),
                    c: C64::new(0.0, -y_im),
                    d: C64::new(1.0, 0.0),
                },
                0.0,
            )
        }
    }
}

/// Solves 1D frequency-domain acoustic pulsation via Transfer Matrix Method (API 618 / BPF / HFAE).
pub fn solve_acoustic_pulsation_tmm(cfg: &AcousticTmmConfig) -> Result<AcousticTmmResult, String> {
    if cfg.elements.is_empty() {
        return Err("Acoustic TMM requires at least one piping element.".into());
    }
    if cfg.fluid_density_kg_m3 <= 0.0 || cfg.speed_of_sound_m_s <= 10.0 || cfg.line_pressure_pa <= 0.0 {
        return Err("Invalid acoustic fluid density, speed of sound, or line pressure.".into());
    }
    if cfg.freq_max_hz <= cfg.freq_min_hz || cfg.freq_min_hz < 0.0 {
        return Err("Invalid frequency sweep bounds for acoustic TMM.".into());
    }

    let rho = cfg.fluid_density_kg_m3;
    let c = cfg.speed_of_sound_m_s;
    let q0 = C64::new(cfg.source_flow_amplitude_m3_s, 0.0);

    // Reference diameter (mm) from first pipe element for API 618 Guideline 2 limit curve
    let ref_id_mm = cfg
        .elements
        .iter()
        .find_map(|e| match e {
            AcousticElement::Pipe { inner_diameter_mm, .. } => Some(*inner_diameter_mm),
            _ => None,
        })
        .unwrap_or(150.0);
    let last_area = cfg
        .elements
        .iter()
        .rev()
        .find_map(|e| match e {
            AcousticElement::Pipe { inner_diameter_mm, .. } => {
                let d = inner_diameter_mm * 0.001;
                Some(0.25 * PI * d * d)
            }
            _ => None,
        })
        .unwrap_or(0.02);
    let z_anechoic = (rho * c) / last_area.max(1e-6);
    let p_bar = (cfg.line_pressure_pa / 1e5).max(1.0);

    let steps = cfg.num_freq_steps.clamp(20, 2000);
    let mut spectrum = Vec::with_capacity(steps + 1);
    let mut peak_pp = 0.0f64;
    let mut peak_pct = 0.0f64;
    let mut peak_freq = cfg.freq_min_hz;
    let mut peak_force = 0.0f64;
    let mut all_pass = true;

    for i in 0..=steps {
        let f = cfg.freq_min_hz + (cfg.freq_max_hz - cfg.freq_min_hz) * (i as f64 / steps as f64);
        let omega = 2.0 * PI * f.max(0.05);

        let mut mats = Vec::with_capacity(cfg.elements.len());
        let mut total = Tm2::identity();
        for el in &cfg.elements {
            let (tm, area) = element_matrix(el, rho, c, omega);
            mats.push((tm, area));
            total = tm.mul(total);
        }

        // Solve for inlet complex pressure P_0 from outlet BC:
        // P_out = A*P_0 + B*Q_0, Q_out = C*P_0 + D*Q_0
        let p0 = match cfg.outlet_bc {
            OutletAcousticBc::Open => {
                // P_out = 0 => P_0 = -(B / A) * Q_0
                C64::new(0.0, 0.0).sub(total.b.mul(q0)).div(total.a)
            }
            OutletAcousticBc::Closed => {
                // Q_out = 0 => P_0 = -(D / C) * Q_0
                C64::new(0.0, 0.0).sub(total.d.mul(q0)).div(total.c)
            }
            OutletAcousticBc::Anechoic => {
                // P_out = Z_c * Q_out => (A - Z_c*C)*P_0 = (Z_c*D - B)*Q_0
                let z = C64::new(z_anechoic, 0.0);
                let num = z.mul(total.d).sub(total.b).mul(q0);
                let den = total.a.sub(z.mul(total.c));
                num.div(den)
            }
        };

        // March along network to find max pulsation amplitude and max unbalanced shaking force
        let mut cur_p = p0;
        let mut cur_q = q0;
        let mut max_p_amp = cur_p.abs();
        let mut max_f_shake = 0.0f64;

        for (tm, area) in &mats {
            let (next_p, next_q) = tm.apply(cur_p, cur_q);
            max_p_amp = max_p_amp.max(next_p.abs());
            if *area > 0.0 {
                let f_unbal = cur_p.sub(next_p).abs() * *area;
                max_f_shake = max_f_shake.max(f_unbal);
            }
            cur_p = next_p;
            cur_q = next_q;
        }

        let pp_pa = 2.0 * max_p_amp;
        let pp_pct = (pp_pa / cfg.line_pressure_pa) * 100.0;
        // API 618 simplified Guideline 2 allowable p-p limit (%) capped at 7% (Guideline 1 ceiling)
        let api_limit = (400.0 / (p_bar * ref_id_mm * f.max(1.0)).sqrt()).clamp(0.5, 7.0);
        if pp_pct > api_limit {
            all_pass = false;
        }
        if pp_pa > peak_pp {
            peak_pp = pp_pa;
            peak_pct = pp_pct;
            peak_freq = f;
        }
        if max_f_shake > peak_force {
            peak_force = max_f_shake;
        }

        spectrum.push(AcousticFreqPoint {
            frequency_hz: f,
            max_pulsation_pp_pa: pp_pa,
            max_pulsation_pct_line: pp_pct,
            api618_limit_pct: api_limit,
            max_shaking_force_n: max_f_shake,
        });
    }

    // Detect local resonance peaks in spectrum
    let mut acoustic_modes_hz = Vec::new();
    for i in 1..spectrum.len().saturating_sub(1) {
        let prev = spectrum[i - 1].max_pulsation_pp_pa;
        let curr = spectrum[i].max_pulsation_pp_pa;
        let next = spectrum[i + 1].max_pulsation_pp_pa;
        if curr > prev && curr > next && curr > peak_pp * 0.15 {
            acoustic_modes_hz.push(spectrum[i].frequency_hz);
        }
    }

    Ok(AcousticTmmResult {
        spectrum,
        acoustic_modes_hz,
        peak_frequency_hz: peak_freq,
        peak_pulsation_pp_pa: peak_pp,
        peak_pulsation_pct: peak_pct,
        peak_shaking_force_n: peak_force,
        passes_api618: all_pass,
    })
}

// ==============================================================================
// 1D LIQUID WATER HAMMER — METHOD OF CHARACTERISTICS (MOC)
// ==============================================================================
pub use crate::water_hammer_moc::*;
