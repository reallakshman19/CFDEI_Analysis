use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct WaterHammerMocConfig {
    pub pipe_length_m: f64,
    pub inner_diameter_mm: f64,
    pub wall_thickness_mm: f64,
    pub pipe_youngs_modulus_pa: f64,
    pub fluid_density_kg_m3: f64,
    /// Liquid bulk modulus K (Pa, e.g. 2.15e9 for water, 1.3e9 for crude oil)
    pub fluid_bulk_modulus_pa: f64,
    /// Optional explicit wave speed override (m/s); otherwise computed via Korteweg equation
    pub wave_speed_override_m_s: Option<f64>,
    /// Darcy-Weisbach friction factor f (e.g. 0.018)
    pub darcy_friction: f64,
    /// Upstream reservoir static gauge pressure (Pa), atmospheric reference 101325 Pa
    pub reservoir_pressure_pa: f64,
    /// Initial steady flow velocity v_0 (m/s)
    pub initial_velocity_m_s: f64,
    /// Downstream valve closure duration t_c (s); rapid slam when t_c < 2*L/a
    pub valve_closure_time_s: f64,
    /// Total simulation duration (s)
    pub simulation_time_s: f64,
    /// Number of spatial MOC reaches (e.g. 20..80)
    pub num_reaches: usize,
    /// Absolute fluid vapor pressure (Pa); converted to gauge at the atmospheric reference
    pub vapor_pressure_pa: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct WaterHammerTimePoint {
    pub time_s: f64,
    pub valve_pressure_pa: f64,
    pub midpoint_pressure_pa: f64,
    pub valve_velocity_m_s: f64,
    /// Net axial unbalanced thrust force along the pipeline reach (N)
    pub unbalanced_thrust_n: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct WaterHammerMocResult {
    pub wave_speed_m_s: f64,
    pub critical_time_2l_a_s: f64,
    pub joukowsky_surge_pa: f64,
    pub peak_pressure_pa: f64,
    pub min_pressure_pa: f64,
    pub peak_thrust_n: f64,
    pub cavitation_occurred: bool,
    pub dt_s: f64,
    pub pressure_datum: String,
    pub vapor_floor_gauge_pa: f64,
    pub requested_duration_s:f64,
    pub actual_duration_s:f64,
    pub history: Vec<WaterHammerTimePoint>,
}

/// Solves 1D liquid surge / water hammer via exact Courant-1 Method of Characteristics (MOC).
pub fn solve_water_hammer_moc(cfg: &WaterHammerMocConfig) -> Result<WaterHammerMocResult, String> {
    let positive=|x:f64|x.is_finite()&&x>0.;
    let nonnegative=|x:f64|x.is_finite()&&x>=0.;
    let atm=101325.;
    let vap=cfg.vapor_pressure_pa.unwrap_or(2339.);
    if ![cfg.pipe_length_m,cfg.inner_diameter_mm,cfg.wall_thickness_mm,cfg.pipe_youngs_modulus_pa,cfg.fluid_density_kg_m3,cfg.fluid_bulk_modulus_pa,cfg.simulation_time_s,vap].iter().all(|x|positive(*x))||!nonnegative(cfg.initial_velocity_m_s)||!nonnegative(cfg.valve_closure_time_s)||!nonnegative(cfg.darcy_friction)||cfg.wave_speed_override_m_s.is_some_and(|v|!positive(v))||!cfg.reservoir_pressure_pa.is_finite()||cfg.reservoir_pressure_pa+atm<=vap||!(8..=200).contains(&cfg.num_reaches){
        return Err("Invalid water hammer geometry, fluid, gauge reservoir pressure, initial forward flow, closure, time or grid.".into());
    }

    let d = cfg.inner_diameter_mm * 0.001;
    let t = cfg.wall_thickness_mm * 0.001;
    let area = 0.25 * PI * d * d;
    let rho = cfg.fluid_density_kg_m3;
    let g = 9.80665;

    // Korteweg wave speed accounting for elastic pipe wall distensibility (psi ~ 0.91 for anchored steel)
    let wave_speed = cfg.wave_speed_override_m_s.unwrap_or_else(|| {
        let denom = 1.0 + (cfg.fluid_bulk_modulus_pa / cfg.pipe_youngs_modulus_pa) * (d / t) * 0.91;
        (cfg.fluid_bulk_modulus_pa / (rho * denom)).sqrt()
    });

    let n_reaches = cfg.num_reaches;
    let dx = cfg.pipe_length_m / n_reaches as f64;
    let dt = dx / wave_speed;
    let n_steps = (cfg.simulation_time_s/dt).ceil() as usize;
    if !dt.is_finite()||dt<=0.||n_steps==0||n_steps>4000{return Err("Water hammer requested duration exceeds bounded uniform-time grid; adjust reaches or duration.".into());}

    let b_imp = wave_speed / (g * area);
    let r_fric = (cfg.darcy_friction * dx) / (2.0 * g * d * area * area);

    let h_res = cfg.reservoir_pressure_pa / (rho * g);
    let h_vap = (vap-atm)/(rho*g);
    let q0 = cfg.initial_velocity_m_s * area;

    // Initialize steady-state hydraulic grade line H_i = H_res - i * R * Q0 * |Q0|
    let mut h = vec![0.0f64; n_reaches + 1];
    let mut q = vec![q0; n_reaches + 1];
    for i in 0..=n_reaches {
        h[i] = h_res - i as f64 * r_fric * q0 * q0.abs();
        if h[i]<=h_vap{return Err("Initial pressure is at/below vapor pressure; single-phase initial state not established.".into());}
    }

    let h_valve_0 = h[n_reaches];
    if q0>1e-12 && h_valve_0<=0.{return Err("Forward initial flow is incompatible with atmospheric outlet pressure.".into());}
    let h_down_atm = 0.0f64;
    let cv_0 = if q0.abs() > 1e-12 && h_valve_0 > h_down_atm {
        (q0 * q0) / (h_valve_0 - h_down_atm)
    } else {
        0.0
    };

    let mut h_next = vec![0.0f64; n_reaches + 1];
    let mut q_next = vec![0.0f64; n_reaches + 1];
    let mid_idx = n_reaches / 2;

    let mut history = Vec::with_capacity(n_steps + 1);
    let mut peak_p = cfg.reservoir_pressure_pa;
    let mut min_p = cfg.reservoir_pressure_pa;
    let mut peak_thrust = 0.0f64;
    let mut cavitation = false;

    let stride_out = 1; // full uniform history, bounded above

    for step in 0..=n_steps {
        let time_s = step as f64 * dt;
        let p_valve = h[n_reaches] * rho * g;
        let p_mid = h[mid_idx] * rho * g;
        let p_inlet = h[0] * rho * g;
        let thrust = (p_valve - p_inlet) * area;

        for &hi in &h {let p=hi*rho*g;peak_p=peak_p.max(p);min_p=min_p.min(p);}
        if thrust.abs() > peak_thrust { peak_thrust = thrust.abs(); }

        if step % stride_out == 0 || step == n_steps {
            history.push(WaterHammerTimePoint {
                time_s,
                valve_pressure_pa: p_valve,
                midpoint_pressure_pa: p_mid,
                valve_velocity_m_s: q[n_reaches] / area,
                unbalanced_thrust_n: thrust,
            });
        }

        if step == n_steps {
            break;
        }

        // Upstream reservoir BC (i = 0): H_0 = H_res, C- from node 1
        let cm_0 = h[1] - b_imp * q[1] + r_fric * q[1] * q[1].abs();
        h_next[0] = h_res;
        q_next[0] = (h_res - cm_0) / b_imp;

        // Interior nodes (1 .. n_reaches - 1)
        for i in 1..n_reaches {
            let cp = h[i - 1] + b_imp * q[i - 1] - r_fric * q[i - 1] * q[i - 1].abs();
            let cm = h[i + 1] - b_imp * q[i + 1] + r_fric * q[i + 1] * q[i + 1].abs();
            let mut hi = 0.5 * (cp + cm);
            if hi <= h_vap {
                hi = h_vap;
                cavitation = true;
            }
            h_next[i] = hi;
            q_next[i] = (cp - cm) / (2.0 * b_imp);
        }

        // Downstream valve BC (i = n_reaches): C+ from node n-1 + valve opening tau(t+dt)
        let t_next = (step + 1) as f64 * dt;
        let tau = if cfg.valve_closure_time_s <= 1e-9 {
            0.0
        } else {
            (1.0 - t_next / cfg.valve_closure_time_s).clamp(0.0, 1.0)
        };
        let cp_v = h[n_reaches - 1] + b_imp * q[n_reaches - 1]
            - r_fric * q[n_reaches - 1] * q[n_reaches - 1].abs();

        if tau <= 1e-9 || cv_0 <= 1e-18 {
            q_next[n_reaches] = 0.0;
            let mut hv = cp_v;
            if hv <= h_vap {
                hv = h_vap;
                cavitation = true;
            }
            h_next[n_reaches] = hv;
        } else {
            // Solve Q^2 + (tau^2 * cv_0 * B)*Q - tau^2 * cv_0 * (Cp - H_down) = 0
            let cv = tau * tau * cv_0;
            let coeff_b = cv * b_imp;
            let rhs_h = (cp_v - h_down_atm).max(0.0);
            let qv = 0.5 * (-coeff_b + (coeff_b * coeff_b + 4.0 * cv * rhs_h).sqrt());
            let mut hv = cp_v - b_imp * qv;
            if hv <= h_vap {
                hv = h_vap;
                cavitation = true;
            }
            q_next[n_reaches] = qv;
            h_next[n_reaches] = hv;
        }

        std::mem::swap(&mut h, &mut h_next);
        std::mem::swap(&mut q, &mut q_next);
    }

    Ok(WaterHammerMocResult {
        wave_speed_m_s: wave_speed,
        critical_time_2l_a_s: 2.0 * cfg.pipe_length_m / wave_speed,
        joukowsky_surge_pa: rho * wave_speed * cfg.initial_velocity_m_s.abs(),
        peak_pressure_pa: peak_p,
        min_pressure_pa: min_p,
        peak_thrust_n: peak_thrust,
        cavitation_occurred: cavitation,
        dt_s: dt,
        pressure_datum:"gauge at 101325 Pa absolute atmosphere".into(),vapor_floor_gauge_pa:vap-atm,requested_duration_s:cfg.simulation_time_s,actual_duration_s:dt*n_steps as f64,
        history,
    })
}
