# Orbital Lab integration into Aryaksha

## Purpose
Integrate the separately developed Orbital Lab engineering capabilities into the existing Aryaksha React application without replacing or reconfiguring the live Aryaksha web or Orekit services.

## First integrated slices

### Telemetry intelligence
- Browser-local CSV ingestion and explicit UTC timestamp validation.
- Duplicate and out-of-order timestamp diagnostics, median cadence and jitter.
- Per-channel missingness and configurable quality threshold warnings.
- Bounded linear interpolation utility with no edge extrapolation.
- Robust anomaly screening for unusual readings, sudden jumps, lasting shifts, slow drift and frozen values, and subsystem ranking (`src/telemetryDetector.ts`). Repeating cycles and levels a channel keeps returning to count as normal. Tested on made-up data and on real OPS-SAT telemetry: [TELEMETRY_DETECTOR.md](TELEMETRY_DETECTOR.md).
- Operating-mode segmentation and SHA-256 source provenance.

### Advanced orbital dynamics
- Earth central gravity baseline and J2 acceleration.
- Density from the standard published table (Vallado Table 8-4), checked against NRLMSISE-00 averages with `tools/atmosphere/reference.py`, and co-rotating-atmosphere drag.
- Density scaled to live space weather (`src/spaceWeather.ts`, which reads CelesTrak's daily file in the browser). Solar flux F10.7 and magnetic index Ap become one activity index, and a table fitted to NRLMSISE-00 gives the change at each altitude (`tools/atmosphere/activity.py`). On activity levels left out of the fit, the scaling was typically within 4% of NRLMSISE-00 and within 20% in 95 of 100 cases. Short runs use the latest measured day; mission budgets use medium activity unless the live 81-day average is higher, because a quiet Sun now does not last. Without the feed, pages use medium activity and say so. Orbit Determination always uses medium activity, because its tracking can be from any date and its drag estimate absorbs the difference.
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

### Fleet and constellation intelligence
- Constellation design and coverage, and reading real fleets from CelesTrak. See [FLEET_CONSTELLATION.md](FLEET_CONSTELLATION.md).

### Design search
- Tries many orbits, cameras, batteries, solar panels and radios, and shows the designs that pass the most checks with what each gives up. See [DESIGN_SEARCH.md](DESIGN_SEARCH.md).

### Mission operations and resource assessment
- Event-by-event plan of images, contacts, eclipses, battery, recorder and propellant. See [MISSION_OPERATIONS.md](MISSION_OPERATIONS.md).

### Model evaluation and engineering knowledge
- Each model checked against a reference answer (`src/evaluation/`), and one page per model with its equation, assumptions, limits and a worked example (`src/knowledge/`).
- NASA's EO-1 and TRMM satellites and the CubeSat MinXSS-1 rebuilt and compared with their published figures ([REAL_MISSION_COMPARISON.md](REAL_MISSION_COMPARISON.md), [SECOND_MISSION_TRMM.md](SECOND_MISSION_TRMM.md), [THIRD_MISSION_MINXSS.md](THIRD_MISSION_MINXSS.md)), and a review pack for an aerospace engineer ([ENGINEERING_REVIEW_PACK.md](ENGINEERING_REVIEW_PACK.md)).

## How the workspaces stay consistent
- `src/access.ts` finds target passes and ground contacts for Engineering Analysis, Verification and Operations & Resources, and holds the one list of reference stations.
- `src/orbit.ts` holds the Earth constants, the epoch and the rotation to Earth-fixed coordinates.
- `tests/crossModule.test.ts` fails if two workspaces give different answers to the same question. Add a case there when a new workspace repeats a calculation.
- Known differences, on purpose: Fleet & Constellation adds the J2 drift of the orbit plane, Operations & Resources lets the spacecraft tilt towards its target while Verification assumes the camera points straight down, and the power budget assumes the longest possible eclipse.

## Explicit limitations
- Sun and Moon vectors in the initial UI are fixed illustrative vectors, not time-tagged ephemerides.
- Atmospheric density is a global average that follows solar and magnetic activity, not a full NRLMSISE-00 or JB2008. It leaves out day and night, season and latitude.
- Eclipse is cylindrical; penumbra transition modelling is not implemented.
- No high-degree gravity, attitude-dependent area, manoeuvre estimation or independent authoritative ephemeris benchmark is included.
- Educational analysis only; not flight-certified or operational flight-dynamics software.

## Release boundary
Changes are isolated on feature/orbital-lab-dynamics-2026. The existing main-branch production web and Orekit services are not modified by this branch. Merge and production deployment remain gated on CI, preview acceptance and serial-number verification.
