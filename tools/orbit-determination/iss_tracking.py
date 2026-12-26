"""Ground tracking of the space station made from NASA's published orbit file, plus the orbit two days later.

The app's code is not used here: frames come from Astropy and the orbit from NASA's own force model.
Needs astropy and scipy. The orbit file is replaced every few days, so a new run gives a new fixture:
https://nasa-public-data.s3.amazonaws.com/iss-coords/current/ISS_OEM/ISS.OEM_J2K_EPH.txt

Usage: python iss_tracking.py ISS.OEM_J2K_EPH.txt 120 48 observations.csv reference.json
(start and length in hours). NASA lists reboosts at the top of the file and prints the orbit every 2 s during one.
No tracking is made there, because the interpolation needs evenly spaced points.

Files with a reboost are in dated folders, such as iss-coords/2024-06-11/ISS_OEM/ (reboost 15 June 2024):
python iss_tracking.py ISS.OEM_J2K_EPH.txt 88 48 iss-reboost-tracking.csv iss-reboost-reference.json
"""
import json, sys, warnings
import numpy as np, astropy.units as u
from astropy.coordinates import GCRS, ITRS, TEME, CartesianDifferential as D, CartesianRepresentation as R, EarthLocation
from astropy.time import Time
from astropy.utils import iers
from scipy.interpolate import KroghInterpolator
warnings.filterwarnings('ignore'); iers.conf.auto_download = False; iers.conf.iers_degraded_accuracy = 'warn'
rows = [l.split() for l in open(sys.argv[1]) if l[:2] == '20' and len(l.split()) == 7]
T = Time([r[0] for r in rows], scale='utc'); X = np.array([[float(v) for v in r[1:]] for r in rows]); sec = (T - T[0]).sec
start, hours = float(sys.argv[2]) * 3600, float(sys.argv[3])
def at(t):
    i = min(max(np.searchsorted(sec, t) - 3, 0), len(sec) - 6); k = slice(i, i + 6); base = sec[i]
    nodes = np.repeat((sec[k] - base) / 240, 2); vals = np.empty((12, 3)); vals[0::2] = X[k, :3]; vals[1::2] = X[k, 3:] * 240
    f = KroghInterpolator(nodes, vals); s = (t - base) / 240
    return np.concatenate([f(s), f.derivative(s) / 240])
def steady(t):
    i = min(max(np.searchsorted(sec, t) - 3, 0), len(sec) - 6)
    return np.all(np.abs(np.diff(sec[i:i + 6]) - 240) < 1)
def frame(ts, target):
    y = np.array([at(t) for t in ts]).T; time = T[0] + np.array(ts) * u.s
    g = GCRS(R(y[:3] * u.km, differentials=D(y[3:] * u.km / u.s)), obstime=time).transform_to(target(obstime=time))
    return np.vstack([g.cartesian.xyz.to_value(u.km), g.velocity.d_xyz.to_value(u.km / u.s)]).T, time
ST = {'Houston': (29.56, -95.09, 0), 'Goldstone': (35.34, -116.87, 1000), 'Madrid': (40.43, -4.25, 830), 'Canberra': (-35.40, 148.98, 690), 'Santiago': (-33.15, -70.67, 730), 'Bengaluru': (13.034, 77.512, 840)}
ts = np.arange(start, start + hours * 3600 + 1, 180.); ts = np.array([t for t in ts if steady(t)]); ecef, time = frame(ts, ITRS); rng = np.random.default_rng(1); out = []
for n, (la, lo, h) in ST.items():
    p = EarthLocation.from_geodetic(lo, la, h); s = np.array([p.x.to_value(u.km), p.y.to_value(u.km), p.z.to_value(u.km)]); a, b = np.radians([la, lo])
    e, no, up = np.array([[-np.sin(b), np.cos(b), 0], [-np.sin(a) * np.cos(b), -np.sin(a) * np.sin(b), np.cos(a)], [np.cos(a) * np.cos(b), np.cos(a) * np.sin(b), np.sin(a)]])
    d = ecef[:, :3] - s; rho = np.linalg.norm(d, axis=1); el = np.degrees(np.arcsin(d @ up / rho)); az = np.degrees(np.arctan2(d @ e, d @ no)) % 360; rr = (d * ecef[:, 3:]).sum(1) / rho
    for i in np.where(el > 10)[0]: out.append((time[i].isot + 'Z', n, f'{rho[i]+rng.normal()*.02:.5f}', f'{az[i]+rng.normal()*.02/np.cos(np.radians(el[i])):.5f}', f'{el[i]+rng.normal()*.02:.5f}', f'{rr[i]+rng.normal()*5e-5:.8f}'))
out.sort(); open(sys.argv[4], 'w').write('timestamp,station,range_km,azimuth_deg,elevation_deg,range_rate_km_s\n' + '\n'.join(','.join(o) for o in out) + '\n')
check = start + hours * 3600 + np.array([0, 6, 12, 24]) * 3600; y, tt = frame(check, TEME)
json.dump({'stations': ST, 'states': [{'time': t.isot + 'Z', 'positionKm': list(v[:3].round(6)), 'velocityKmS': list(v[3:].round(9))} for t, v in zip(tt, y)]}, open(sys.argv[5], 'w'), indent=1)
print(len(out))
