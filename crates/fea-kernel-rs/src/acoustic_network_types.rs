use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AcousticNetNode {
    pub id: String,
    pub position_m: [f64; 3],
    /// Boundary condition: "internal" | "open" (P=0) | "closed" (Q=0) | "anechoic" (P=Zc*Q)
    pub bc_kind: String,
    /// Reference pipe ID (mm) for anechoic termination impedance Zc = rho*c/A
    #[serde(default)]
    pub anechoic_id_mm: Option<f64>,
    /// Optional lumped volume bottle / snubber / scrubber volume (m^3) attached at this node
    #[serde(default)]
    pub bottle_volume_m3: Option<f64>,
    /// Optional closed side-branch dead-leg shunt at this node: (length_m, inner_diameter_mm)
    #[serde(default)]
    pub dead_leg: Option<[f64; 2]>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AcousticNetPipe {
    pub id: String,
    pub start_node: usize,
    pub end_node: usize,
    pub inner_diameter_mm: f64,
    /// Optional length override (m); defaults to Euclidean 3D distance between start and end nodes
    #[serde(default)]
    pub length_override_m: Option<f64>,
    /// Acoustic damping ratio per radian (default 0.012; includes viscous wall attenuation)
    #[serde(default)]
    pub damping_factor: Option<f64>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AcousticNetOrifice {
    pub id: String,
    pub start_node: usize,
    pub end_node: usize,
    /// Linearized acoustic resistance R_o = 2*dP_0 / Q_mean (Pa*s/m^3)
    pub resistance_pa_s_m3: f64,
    /// Optional acoustic inertance L_o = rho * t_eff / A_orifice (kg/m^4)
    #[serde(default)]
    pub inertance_kg_m4: Option<f64>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AcousticHarmonicSource {
    pub node_index: usize,
    /// Complex volume velocity amplitude [Q_re, Q_im] (m^3/s, 0-peak).
    /// When `harmonic_order` is Some(n), active specifically at n * rpm/60; when None, broadband sweep source.
    pub q_re_m3_s: f64,
    pub q_im_m3_s: f64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AcousticNetworkConfig {
    pub fluid_density_kg_m3: f64,
    pub speed_of_sound_m_s: f64,
    /// Optional kinematic viscosity nu (m^2/s) for Stokes wall boundary-layer attenuation
    #[serde(default)]
    pub kinematic_viscosity_m2_s: Option<f64>,
    pub line_pressure_pa: f64,
    pub nodes: Vec<AcousticNetNode>,
    pub pipes: Vec<AcousticNetPipe>,
    #[serde(default)]
    pub orifices: Vec<AcousticNetOrifice>,
    pub sources: Vec<AcousticHarmonicSource>,
    pub freq_min_hz: f64,
    pub freq_max_hz: f64,
    pub num_freq_steps: usize,
    /// Optional explicit discrete frequencies (e.g. compressor orders 1x..10x RPM) injected into sweep
    #[serde(default)]
    pub discrete_freqs_hz: Vec<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AcousticReachPeakForce {
    pub pipe_id: String,
    pub peak_frequency_hz: f64,
    pub peak_force_n: f64,
    /// 3D force amplitude vector at peak_frequency_hz [Fx, Fy, Fz] (N, 0-peak)
    pub peak_force_vec_n: [f64; 3],
}

#[derive(Debug, Clone, Serialize)]
pub struct AcousticNodePeakResult {
    pub node_id: String,
    pub peak_frequency_hz: f64,
    pub peak_pulsation_pp_pa: f64,
    pub peak_pulsation_pct: f64,
    pub api618_limit_pct_at_peak: f64,
    pub passes_api618: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct AcousticNetworkSweepPoint {
    pub frequency_hz: f64,
    pub max_pulsation_pp_pa: f64,
    pub max_pulsation_pct: f64,
    pub api618_limit_pct: f64,
    pub max_shaking_force_n: f64,
    /// Peak-to-peak pressure (Pa) at every node for full spatial standing-wave inspection
    pub node_pp_pa: Vec<f64>,
    pub node_pressure_re_pa: Vec<f64>,
    pub node_pressure_im_pa: Vec<f64>,
    pub continuity_rel_error: f64,
    pub source_power_w: f64,
    pub absorbed_power_w: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AcousticNetworkResult {
    pub node_count: usize,
    pub pipe_count: usize,
    pub peak_frequency_hz: f64,
    pub peak_pulsation_pp_pa: f64,
    pub peak_pulsation_pct: f64,
    pub peak_shaking_force_n: f64,
    pub passes_api618: bool,
    pub acoustic_modes_hz: Vec<f64>,
    pub node_peaks: Vec<AcousticNodePeakResult>,
    pub reach_peak_forces: Vec<AcousticReachPeakForce>,
    pub spectrum: Vec<AcousticNetworkSweepPoint>,
}
