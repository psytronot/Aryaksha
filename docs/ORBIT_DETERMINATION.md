# Orbit determination and estimation

The Orbit Determination workspace estimates a satellite's position and velocity from ground tracking and reports how uncertain the answer is.

## Scope

| Part | Method | Code in `src/orbitDetermination/` |
|---|---|---|
| Observations | Range, azimuth, elevation and range rate, from a CSV or simulated with a known answer | `observations.ts`, `simulate.ts` |
| First orbit | Gibbs or Herrick-Gibbs from three position fixes; several triples are tried | `initialOrbit.ts` |
| Best fit | Weighted least squares with Levenberg-Marquardt damping, then setting outliers aside | `batch.ts` |
| Sequential | Extended Kalman filter with process noise | `filter.ts` |
| Trust | Covariance, reduced chi-square test, residuals, prediction 6 and 24 hours ahead | `estimate.ts` |

It reuses the force models and integrator of Advanced Orbital Dynamics (`src/orbitalLabDynamics.ts`): central gravity, J2 and exponential-atmosphere drag. It runs in the browser because the Orekit service has no estimation endpoint and its live deployment was not reliable when this was written.

## Tracking file

```csv
timestamp,station,range_km,azimuth_deg,elevation_deg,range_rate_km_s
2026-12-23T01:23:00Z,Santiago,1502.31,187.2,14.8,-5.91
```

Timestamps are UTC. Leave a value empty when it was not measured. Station names must match the station list. Limits: 2,000 observations and 72 hours. Without a pass that has range, azimuth and elevation together, enter a starting position and velocity.

## How it was checked

- Gibbs and Herrick-Gibbs against Vallado's examples 7-3 and 7-4.
- The batch fit against a separate SciPy solution that shares no code with the app. Position agrees within 0.2 m, velocity within 0.2 mm/s and uncertainties within 1%. Regenerate it with `python tools/orbit-determination/reference.py`.
- Reported uncertainty against actual error over 20 noise samples.
- Observations of an orbit propagated by SGP4, a different orbit model.

## Limits

- Frame: TEME by Earth rotation only, with UTC taken as UT1. No polar motion.
- No light-time, refraction, clock-error or station-bias model, and no manoeuvres.
- Drag properties are entered, not estimated.
- The filter can lose the orbit when tracking is sparse. The workspace says so when it turns away more than a fifth of the values.
- Educational use only.
