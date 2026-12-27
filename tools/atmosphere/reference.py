"""Reference air densities used by the ATM checks in src/evaluation/benchmarks.ts.

Averages NRLMSISE-00 over the globe, all local times and four seasons at moderate solar
activity (F10.7 = 140, Ap = 10). Also prints quiet and very active Sun for comparison.

    pip install numpy pymsis
    python tools/atmosphere/reference.py
"""
import numpy as np
import pymsis

ALTITUDES = [200, 300, 400, 500, 600, 800]
SEASONS = ["2015-03-21T00:00", "2015-06-21T06:00", "2015-09-21T12:00", "2015-12-21T18:00"]
longitudes, latitudes = np.arange(-180, 180, 45.0), np.arange(-85, 86, 10.0)
weights = np.cos(np.radians(latitudes))
for label, f107, ap in (("quiet", 70, 4), ("moderate", 140, 10), ("very active", 250, 15)):
    mean = 0
    for season in SEASONS:
        out = pymsis.calculate(np.datetime64(season), longitudes, latitudes, ALTITUDES, f107, f107, [[ap] * 7], version=0)
        density = out[0, ..., pymsis.Variable.MASS_DENSITY]
        mean += (density * weights[None, :, None]).sum((0, 1)) / weights.sum() / len(longitudes) / len(SEASONS)
    print(f"{label:12}", " ".join(f"{h} km {rho:.2e}" for h, rho in zip(ALTITUDES, mean)))
