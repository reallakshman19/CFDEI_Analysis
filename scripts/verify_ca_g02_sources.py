"""Reconstruct only the quantities present in the independent 4TU CC BY 4.0 data.
Usage: python verify_ca_g02_sources.py CONSOLIDATED.mat SERIES.mat README.txt OUT.json
No inferred pressure time series, no fitted pressure units, and no clipping measurements.
"""
from pathlib import Path
import hashlib
import json
import math
import sys
import numpy as np
from scipy.io import loadmat

EXPECTED = [
    ("consolidated_data.mat", "501ac916c38194f01648bb2b84875878"),
    ("time_series_sigma_0_47.mat", "10bdc8fb1de801862fa7288a0772763c"),
    ("readme_BSW.txt", "7910a40fd7b27b69e533f2a46e81f4fc")
]


def hash_source(path, original_name, expected_md5):
    md5, sha = hashlib.md5(), hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            md5.update(chunk)
            sha.update(chunk)
    if md5.hexdigest() != expected_md5:
        raise ValueError(f"{original_name}: checksum mismatch; do not score")
    return {"name": original_name, "bytes": Path(path).stat().st_size,
            "md5": md5.hexdigest(), "sha256": sha.hexdigest()}


def main():
    source, series, readme, out = sys.argv[1:]
    manifest = [hash_source(path, *identity) for path, identity in
                zip([source, series, readme], EXPECTED)]
    tab = loadmat(source)["consolidated_data"]
    if tab.shape != (6, 9) or not np.all(np.isfinite(tab)):
        raise ValueError("Independent summary table layout changed")
    rows = []
    # Eq. 3.1 in source publication, derived from 1D mass/momentum with vapor
    # density neglected. 998 kg/m3 is an explicitly adopted water approximation,
    # not a per-run fitted physical input. Eq. 3.7 text p2 10.38 kPa validates
    # magnitude/Pa interpretation of source raw 10400, notwithstanding README kPa.
    # Rounded values/estimated liquid density make this an analytical reconstruction.
    rho = 998.
    for ut, sigma, alpha1, alpha2, raw_dp, front_ratio, raw_pc, c, ma in tab:
        speed = ut * front_ratio
        reconstructed = rho * speed**2 * (1-alpha1)*(alpha1-alpha2)/(1-alpha2)
        independent_speed = math.sqrt(raw_dp/rho*(1-alpha2)/((1-alpha1)*(alpha1-alpha2)))
        rows.append({
            "sigma_mat": sigma,
            "sigma_readme": .47 if sigma == .46 else sigma,
            "held_out": bool(sigma == .78),
            "pre_front_void_fraction": alpha1,
            "post_front_void_fraction": alpha2,
            "raw_pressure_rise_number": raw_dp,
            "pressure_rise_pa_interpreted": raw_dp,
            "raw_cavity_pressure_number": raw_pc,
            "measured_front_speed_ms_from_ratio": speed,
            "estimated_sound_speed_ms": c,
            "reported_mach": ma,
            "RH_reconstruction_pressure_pa": reconstructed,
            "RH_pressure_signed_error_pct": 100*(reconstructed/raw_dp-1),
            "RH_speed_ms_from_pressure": independent_speed,
            "RH_speed_signed_error_pct": 100*(independent_speed/speed-1)
        })
    d = loadmat(series)
    x, y, a = (d[k] for k in ("XbyD", "YbyD", "alpfa"))
    x, y = x.ravel(), y.ravel()
    if a.shape != (491, 908, 69) or not np.all(np.isfinite(a)):
        raise ValueError("Raw independent projected field missing/invalid")
    # Optional geometry-masked projection statistic, not a matched CFD comparison.
    # 8-degree half-angle, 16.67 mm throat; x/D in [0,4.5], inner 0.012D margin.
    radius = .5+x*np.tan(np.deg2rad(8))
    valid = (x[None, :] >= 0) & (x[None, :] <= 4.5) & (abs(y[:, None]) < radius-.012)
    chord = np.where(valid, 2*np.sqrt(np.maximum(0, radius[None, :]**2-y[:, None]**2)), 0)
    projected = np.einsum("ij,ijk->k", chord, a)/chord.sum()
    av = a[valid, :]
    drops = -np.diff(projected)
    data = {
        "source": "Gawandalkar & Poelma 2024",
        "source_doi": "10.4121/1975408c-b7ef-4119-8aac-0d3ea2abff8f.v1",
        "article_doi": "10.1017/jfm.2024.435",
        "licence": "CC BY 4.0",
        "manifest": manifest,
        "status": "HOLD_EXPERIMENTAL_PRESSURE_TIME_SERIES_AND_MATCHED_3D_CFD",
        "pressure_basis": "README labels delP kPa but raw 10400 conflicts with paper p2 10.38 kPa for sigma .47; raw interpreted as Pa; retained both. Not collapse pressure peak dp.",
        "sigma_discrepancy": "first consolidated MAT value .46; README and labelled cycle .47. Not silently equated.",
        "reference_method": "Rankine–Hugoniot relation with rounded phase-averaged source inputs; rho_l=998 kg/m3 assumed; not an independent full CFD solve or pressure waveform.",
        "source_rows": rows,
        "raw_series": {
            "shape_y_x_t": list(a.shape), "sampling_hz": 3600,
            "first_last_sample_span_s": (a.shape[2]-1)/3600,
            "x_by_d_limits": [float(x[0]), float(x[-1])],
            "y_by_d_limits": [float(y[0]), float(y[-1])],
            "raw_min_max": [float(a.min()), float(a.max())],
            "projected_field": "spanwise line-averaged alpha, not local 3D alpha",
            "geometry_mask": "diverging x/D [0,4.5], radius/D=.5+x/D*tan(8deg), inside margin .012D, chord weighted; illustrative raw masked statistic without clipping",
            "mask_pixels": int(valid.sum()),
            "mask_values": int(av.size),
            "mask_below_zero": int(np.count_nonzero(av < 0)),
            "mask_above_one": int(np.count_nonzero(av > 1)),
            "mask_min_max": [float(av.min()), float(av.max())],
            "weighted_projection_mean_min_max": [float(projected.min()), float(projected.max())],
            "largest_single_sample_projected_drop": float(drops.max()),
            "largest_drop_from_frame": int(drops.argmax()),
            "samples": [{"time_s": k/3600, "raw_chord_weighted_projection": float(v)}
                        for k, v in enumerate(projected)]
        },
        "holds": ["Raw synchronized 100 kHz experimental pressure probes not included in deposited data.",
                  "Raw projected field has values outside [0,1] including interior mask; preserve rather than clipping; validate source uncertainty before quantitative matching.",
                  "No integrated wall traction experimentally measured by the published local-pressure probes.",
                  "No matched compressible 3D venturi geometry run from this control. No claim of resolved acoustic pressure peak, signed resultant or erosion."]
    }
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).write_text(json.dumps(data, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    main()
