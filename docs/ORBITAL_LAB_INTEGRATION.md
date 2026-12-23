# Orbital Lab integration into Aryaksha

## Purpose
Integrate the separately developed Orbital Lab engineering capabilities into the existing Aryaksha React application without replacing or reconfiguring the live Aryaksha web or Orekit services.

## First integrated slices

### Telemetry intelligence
- Browser-local CSV ingestion and explicit UTC timestamp validation.
- Duplicate and out-of-order timestamp diagnostics, median cadence and jitter.
- Per-channel missingness and configurable quality threshold warnings.
- Bounded linear interpolation utility with no edge extrapolation.
- Robust median/MAD anomaly screening and subsystem ranking.
- Operating-mode segmentation and SHA-256 source provenance.

### Advanced orbital dynamics
- Earth central gravity baseline and J2 acceleration.
- Exponential-atmosphere density approximation and co-rotating-atmosphere drag.
- Differential point-mass third-body acceleration for Sun and Moon.
- Cylindrical eclipse screening and solar radiation pressure.
- Adaptive RK4 step-doubling with a bounded step budget and configurable relative tolerance.
- Comparison against a two-body baseline and visible integrator diagnostics.
- Unit and browser acceptance tests.

### Subsystem fault diagnosis and isolation
- Learned relations between channels, fault signatures and smallest-explanation isolation across seven subsystems.
- Runs in the browser on a telemetry CSV or on built-in simulated faults. Contract, evidence and limits: [FAULT_DIAGNOSIS.md](FAULT_DIAGNOSIS.md).

### Orbit determination and estimation
- First orbit, batch least squares, extended Kalman filter and uncertainty prediction from ground tracking. See ORBIT_DETERMINATION.md.

## Explicit limitations
- Sun and Moon vectors in the initial UI are fixed illustrative vectors, not time-tagged ephemerides.
- Atmospheric density is exponential, not NRLMSISE-00 or JB2008.
- Eclipse is cylindrical; penumbra transition modelling is not implemented.
- No high-degree gravity, attitude-dependent area, manoeuvre estimation or independent authoritative ephemeris benchmark is included.
- Educational analysis only; not flight-certified or operational flight-dynamics software.

## Remaining integration work
The standalone Orbital Lab package also contains telemetry ingestion, constellation analysis, mission operations and model-evaluation workstreams. These remain separate until each receives an explicit API/UI contract, test fixtures, dependency/security review and preview acceptance.

## Release boundary
Changes are isolated on feature/orbital-lab-dynamics-2026. The existing main-branch production web and Orekit services are not modified by this branch. Merge and production deployment remain gated on CI, preview acceptance and serial-number verification.