# Orbit determination and estimation

The Orbit Determination workspace estimates a satellite's position and velocity from ground tracking and reports how uncertain the answer is.

## Scope

| Part | Method | Code in `src/orbitDetermination/` |
|---|---|---|
| Observations | Range, azimuth, elevation and range rate, from a CSV or simulated with a known answer | `observations.ts`, `simulate.ts` |
| First orbit | Gibbs or Herrick-Gibbs from three position fixes; several triples are tried | `initialOrbit.ts` |
| Best fit | Weighted least squares with Levenberg-Marquardt damping, then setting outliers aside | `batch.ts` |
| Also estimated, if asked | A constant bias per station and measurement type, the drag coefficient, a steady push in one inertial direction, and the size of each manoeuvre | `unknowns.ts` |
| Manoeuvres | Instant changes of velocity at times you enter | `burns.ts` |
| Unplanned manoeuvre, if asked | Finds when one engine burn nobody entered happened, and how large it was | `burnSearch.ts` |
| Signal effects | Two-way travel time, refraction and delay in the lower air. On by default, and used by the simulator too | `observations.ts` |
| Sequential | Extended Kalman filter with process noise | `filter.ts` |
| Trust | Covariance, reduced chi-square test, residuals, prediction 6 and 24 hours ahead | `estimate.ts` |

It reuses the force models and integrator of Advanced Orbital Dynamics (`src/orbitalLabDynamics.ts`): central gravity, J2, drag in average air and a steady push. It runs in the browser because the Orekit service has no estimation endpoint and its live deployment was not reliable when this was written.

## Estimating biases, drag and a push

- Every extra value starts at zero with a wide starting uncertainty: 100 km, 5° and 1 km/s for biases, a factor of 10 at 2σ for drag, and 100 µm/s² for the push. A value the data cannot show therefore does not break the fit. The page says "Not determined" when tracking has not at least halved that uncertainty.
- The fit starts with one pass and grows. Short stretches hold the extra values close to zero, and each stretch is solved at its own first observation.
- Drag is estimated as the logarithm of the coefficient, so it stays positive. It also absorbs any error in air density, area and mass, so it is a scale factor for this model and not a property of the satellite.
- Predictions carry the uncertainty of drag and push forward. They do not allow for density changing later.
- The Kalman filter uses the values found by the full fit. Its uncertainty does not include theirs.

## Manoeuvres

- Enter one per line: UTC time, then the speed change in m/s away from Earth, along the motion and across the orbit. The time alone is enough when the size is estimated. At most five, each up to 500 m/s.
- The directions follow the motion just before the manoeuvre.
- Each is an instant change of velocity. For a long burn, enter the middle of it.
- The size is estimated only when there is tracking on both sides. Otherwise the entered size is used and the page says so. A manoeuvre after the last observation counts in the predictions.
- The time you enter is not adjusted. When a manoeuvre is missing, the page says that the orbit does not explain the data and suggests the search below.

## Finding an unplanned manoeuvre

Turn on "An unplanned manoeuvre, if there is one". The search looks for one manoeuvre besides those you entered.

1. When one orbit nearly fits, only a small burn can be hidden. Its effect is then proportional to its size, so the search works out from the finished fit how much a burn at each moment would help.
2. Otherwise the tracking is split between passes. The orbit before and the orbit after are fitted separately, and they cross where the engine fired: same place, different velocity.
3. The best moments start a fit of all the tracking with the size and the time of the burn estimated together with the orbit.
4. The burn is then moved earlier and later until the fit suffers. This gives the time range, at about 3σ. It is often wider on one side.

What the page can say:

- **Found.** The burn is in the results. Other times that fit almost as well are listed, often half an orbit away.
- **Possible, with a poor fit.** A burn helps a lot but the tracking still does not match.
- **Possible, but small.** Forces that this model leaves out could look the same, so the results do not include it. For tracking files the limit is about 1 m/s in low orbit and 0.3 m/s in geostationary orbit. It is our own estimate, from a kilometre of unmodelled gravity and the pull of the Sun and Moon. A burn must also help clearly more than a second burn would.
- **A steady push fits as well.** Drag or a leak is more likely than a burn.
- **None found**, or fewer than three passes.

## Tracking file

```csv
timestamp,station,range_km,azimuth_deg,elevation_deg,range_rate_km_s
2026-12-23T01:23:00Z,Santiago,1502.31,187.2,14.8,-5.91
```

Timestamps are UTC. Leave a value empty when it was not measured. Station names must match the station list. Limits: 2,000 observations and 72 hours. Without a pass that has range, azimuth and elevation together, enter a starting position and velocity.

## How it was checked

- Gibbs and Herrick-Gibbs against Vallado's examples 7-3 and 7-4.
- The batch fit against a separate SciPy solution that shares no code with the app. Position agrees within 0.2 m, velocity within 0.2 mm/s and uncertainties within 1%. Regenerate it with `python tools/orbit-determination/reference.py`.
- Reported uncertainty against actual error over 20 noise samples, and estimated biases and drag against the simulated truth.
- Observations of an orbit propagated by SGP4, a different orbit model.
- Real tracking of the W3B satellite: 521 records from five stations over 16 hours, while it was leaking propellant. Without biases the reduced chi-square is about 14,000. With biases and a push it is 0.36. Range biases agree with Orekit within 200 m, azimuth biases within 0.005°, elevation biases within 0.025° and the leak within 10%.
- NASA's published orbit of the space station, with tracking calculated from it: 48 hours of tracking, then a prediction 24 hours ahead. Without drag the prediction was about 10 km off. With drag estimated it was about 1 km off, and the coefficient was 1.38, where NASA uses 1.40. Two other days gave 1.21 and 1.24.
- Manoeuvres: a Hohmann transfer reaches the planned orbit, and going back in time undoes them. In three simulated setups with 20 noise samples each, actual errors in size were 0.7 to 1.2 times the reported uncertainty. In 24 random setups, 23 gave a result consistent with the truth or said that the manoeuvre was poorly known or not estimated. The other had only two passes before the manoeuvre, settled on a wrong orbit and was reported as a poor fit.
- A real space-station reboost on 15 June 2024, from NASA's orbit file: 22 minutes long and listed as 2.0 m/s. Given only its time, the estimate was 2.05 m/s along the motion. The measurements are calculated from NASA's orbit. The next day was still predicted 16 km off, because one day of tracking after the reboost does not separate it well from drag.

- Unplanned manoeuvres: 30 simulated burns of 0.05 to 10 m/s at random times and in random directions, in 12 hours of tracking from three stations with three bad ranges. All 30 were noticed. In 29 the true time was inside the reported range, and in the other it was between two listed alternatives. Two of the 30 were marked uncertain. None of 50 runs without a burn reported one, and a weak steady push was named as a push.
- The same space-station reboost without its time: found at 04:24 as 2.05 m/s along the motion, where NASA lists 2.0 m/s from 04:10 to 04:32. Two days of NASA's orbit without a reboost first gave a false burn of 0.6 m/s, caused by gravity beyond J2. That is why the limit for small burns exists, and it now reports it as too small to tell. The W3B leak is reported the same way or as a steady push.

Sources of the real data are in `tests/fixtures/README.md`.

## Limits

- Frame: TEME by Earth rotation only, with UTC taken as UT1. No polar motion.
- No ionosphere, no weather data, and no clock drift.
- No Sun or Moon gravity, sunlight pressure or gravity beyond J2. For a low orbit this leaves errors of about a kilometre.
- Drag needs a long or low arc. One day of space-station tracking was not enough to show it.
- A manoeuvre needs about two good passes on each side to be sized well.
- The search finds one manoeuvre at a time and treats it as instant. It takes a few seconds for half a day of tracking and a few minutes for two days.
- With only two or three short passes and bad ranges among them, biases and drag can hide each other. The page then warns about the fit or reports a large uncertainty.
- The filter can lose the orbit when tracking is sparse. The workspace says so when it turns away more than a fifth of the values.
- Educational use only.
