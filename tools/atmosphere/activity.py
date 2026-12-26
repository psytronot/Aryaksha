"""Table of how air density changes with solar and geomagnetic activity, used by src/orbitalLabDynamics.ts.

Averages NRLMSISE-00 over the globe, all local times and four seasons, as reference.py does, and stores the
natural logarithm of density relative to moderate activity (F10.7 = 140, Ap = 10). Flux and magnetic activity
are first folded into one number, the activity index: the steady F10.7 at Ap 10 that gives the same density.
Prints the fitted index, the table, and the error against activity levels that were not used in the fit.

    pip install numpy scipy pymsis
    python tools/atmosphere/activity.py
"""
import numpy as np
import pymsis
from scipy.optimize import least_squares

ALTITUDES = np.array([120, 150, 200, 300, 400, 500, 600, 700, 800, 900, 1000.0])
INDEX = np.array([60, 80, 100, 120, 140, 170, 200, 250, 300.0])
SEASONS = ["2015-03-21T00:00", "2015-06-21T06:00", "2015-09-21T12:00", "2015-12-21T18:00"]
longitudes, latitudes = np.arange(-180, 180, 45.0), np.arange(-85, 86, 10.0)
weights = np.cos(np.radians(latitudes))


def log_density(f107, average, ap, altitudes=ALTITUDES):
    mean = 0
    for season in SEASONS:
        out = pymsis.calculate(np.datetime64(season), longitudes, latitudes, altitudes, f107, average, [[ap] * 7], version=0)
        density = out[0, ..., pymsis.Variable.MASS_DENSITY]
        mean = mean + (density * weights[None, :, None]).sum((0, 1)) / weights.sum() / len(longitudes) / len(SEASONS)
    return np.log(mean)


moderate = log_density(140, 140, 10)
table = np.array([log_density(x, x, 10) - moderate for x in INDEX])


def index(f107, average, ap, p):
    """p: weight of the day's flux, then the size, saturation and slope of the Ap term, which is zero at Ap 10."""
    storm = lambda a: p[1] * (1 - np.exp(-a / p[2])) + p[3] * a
    return average + p[0] * (f107 - average) + storm(ap) - storm(10)


def model(f107, average, ap, p):
    x = np.clip(index(f107, average, ap, p), INDEX[0], INDEX[-1])
    return np.array([np.interp(x, INDEX, column) for column in table.T])


def cases(seed, count):
    random = np.random.default_rng(seed)
    average = random.uniform(70, 220, count)
    f107 = np.maximum(65, average + random.uniform(-40, 60, count))
    ap = 2 * np.exp(random.uniform(0, np.log(100), count))
    return [(f, a, g) for f, a, g in zip(f107, average, ap)]


def errors(p, sample):
    return np.array([model(*case, p) + moderate - log_density(*case) for case in sample])


training = cases(1, 60)
truth = np.array([log_density(*case) for case in training])
fit = least_squares(lambda p: np.ravel([model(*case, p) + moderate - t for case, t in zip(training, truth)]), [0.4, 20, 15, 0.2])
print("index:", np.round(fit.x, 4))
p = np.round(fit.x, 3)
print("altitudes:", ALTITUDES.astype(int).tolist())
for x, row in zip(INDEX, table):
    print(int(x), np.round(row, 3).tolist())
check = np.exp(np.abs(errors(p, cases(2, 60)))) - 1
print("held-out error by altitude, typical:", np.round(np.median(check, 0), 2))
print("held-out error by altitude, 95 of 100 below:", np.round(np.quantile(check, 0.95, axis=0), 2))
print("held-out examples (F10.7, 81-day F10.7, Ap, density at 400 and 550 km):")
for case in [(80, 75, 4), (95.6, 105.5, 13), (92, 105.6, 40), (230, 180, 12), (150, 160, 150)]:
    print(case, [f"{v:.3e}" for v in np.exp(log_density(*case, np.array([400, 550.0])))])
