"""Independent orbit fit used to check src/orbitDetermination.

Shares no code with the app: its own sidereal time, station model, J2 equations of motion (DOP853)
and least-squares solver (SciPy). Writes the expected state and uncertainties for the unit test.

    pip install numpy scipy
    python tools/orbit-determination/reference.py
"""
import csv
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from scipy.integrate import solve_ivp
from scipy.optimize import least_squares

FIXTURES = Path(__file__).resolve().parents[2] / "tests" / "fixtures"
MU, RE, J2, OMEGA = 398600.4418, 6378.137, 1.08262668e-3, 7.2921150e-5
STATIONS = {"Bengaluru": (13.034, 77.512, 0.840), "Svalbard": (78.230, 15.390, 0.450), "Santiago": (-33.150, -70.670, 0.730)}
SIGMA = {"range": 0.020, "angle": np.radians(0.02), "rate": 0.05e-3}


def sidereal_angle(when):
    """IAU 1982 mean sidereal time, taking UTC as UT1."""
    jd = when.timestamp() / 86400 + 2440587.5
    t = (jd - 2451545.0) / 36525
    seconds = 67310.54841 + (876600 * 3600 + 8640184.812866) * t + 0.093104 * t**2 - 6.2e-6 * t**3
    return np.radians((seconds % 86400) / 240)


def motion(_, y):
    x, v = y[:3], y[3:]
    r = np.linalg.norm(x)
    up = np.array([0, 0, 1.0])
    # Gradient of the J2 potential, written with the pole vector.
    s = x[2] / r
    j2 = 1.5 * J2 * MU * RE**2 / r**4 * ((5 * s**2 - 1) * x / r - 2 * s * up)
    return np.concatenate([v, -MU * x / r**3 + j2])


rows = list(csv.DictReader((FIXTURES / "orbit-determination-observations.csv").open()))
times = [datetime.strptime(r["timestamp"], "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc) for r in rows]
epoch = times[0]
seconds = np.array([(t - epoch).total_seconds() for t in times])
angle0 = sidereal_angle(epoch)
measured = np.array([[float(r[k]) for k in ("range_km", "azimuth_deg", "elevation_deg", "range_rate_km_s")] for r in rows])


def site(name, t):
    lat, lon, alt = STATIONS[name]
    lat, theta = np.radians(lat), angle0 + OMEGA * t + np.radians(lon)
    b2 = 1 - 0.00669437999014
    n = RE / np.sqrt(np.cos(lat) ** 2 + b2 * np.sin(lat) ** 2)
    pos = np.array([(n + alt) * np.cos(lat) * np.cos(theta), (n + alt) * np.cos(lat) * np.sin(theta), (n * b2 + alt) * np.sin(lat)])
    up = np.array([np.cos(lat) * np.cos(theta), np.cos(lat) * np.sin(theta), np.sin(lat)])
    east = np.array([-np.sin(theta), np.cos(theta), 0])
    return pos, np.cross([0, 0, OMEGA], pos), east, np.cross(up, east), up


def residuals(y):
    unique, index = np.unique(seconds, return_inverse=True)
    path = solve_ivp(motion, (0, unique[-1]), y, method="DOP853", t_eval=unique, rtol=1e-12, atol=1e-11).y.T
    out = []
    for row, t, state, z in zip(rows, seconds, path[index], measured):
        pos, vel, east, north, up = site(row["station"], t)
        d = state[:3] - pos
        rho = np.linalg.norm(d)
        el = np.arcsin(d @ up / rho)
        az = np.arctan2(d @ east, d @ north)
        daz = (np.radians(z[1]) - az + np.pi) % (2 * np.pi) - np.pi
        out += [(z[0] - rho) / SIGMA["range"], daz * np.cos(el) / SIGMA["angle"], (np.radians(z[2]) - el) / SIGMA["angle"],
                (z[3] - d @ (state[3:] - vel) / rho) / SIGMA["rate"]]
    return np.array(out)


def first_guess():
    """Two position fixes a minute apart, enough for the solver to converge from."""
    fixes = []
    for i in (0, 1):
        pos, _, east, north, up = site(rows[i]["station"], seconds[i])
        rho, az, el = measured[i, 0], *np.radians(measured[i, 1:3])
        fixes.append(pos + rho * (np.cos(el) * np.sin(az) * east + np.cos(el) * np.cos(az) * north + np.sin(el) * up))
    dt = seconds[1] - seconds[0]
    gravity = -MU * fixes[0] / np.linalg.norm(fixes[0]) ** 3
    return np.concatenate([fixes[0], (fixes[1] - fixes[0]) / dt - gravity * dt / 2])


scale = np.array([1, 1, 1, 1e-3, 1e-3, 1e-3])
guess = first_guess()
all_rows, all_seconds, all_measured = rows, seconds, measured
for limit in (900, 3600, 7200, 1e9):  # Lengthen the arc step by step.
    keep = all_seconds <= limit
    if keep.sum() < 3:
        continue
    rows, seconds, measured = [r for r, k in zip(all_rows, keep) if k], all_seconds[keep], all_measured[keep]
    fit = least_squares(residuals, guess, jac="3-point", x_scale=scale, xtol=1e-14, ftol=1e-14, gtol=1e-14)
    guess = fit.x

covariance = np.linalg.inv(fit.jac.T @ fit.jac)
result = {
    "epoch": rows[0]["timestamp"],
    "positionKm": fit.x[:3].tolist(), "velocityKmS": fit.x[3:].tolist(),
    "sigmas": np.sqrt(np.diag(covariance)).tolist(),
    "reducedChiSquare": float(2 * fit.cost / (len(fit.fun) - 6)),
}
(FIXTURES / "orbit-determination-reference.json").write_text(json.dumps(result, indent=2) + "\n")
print(json.dumps(result, indent=2), len(rows), "observations")
