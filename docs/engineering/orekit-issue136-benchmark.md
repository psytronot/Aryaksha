# Orekit Issue 136 access benchmark — Task 31

**Disposition:** OREKIT REFERENCE REPRODUCED; CROSS-ENGINE PARITY NOT ACHIEVED.

## Pinned reference scenario

The regression reproduces the historical Orekit `ElevationDetectorTest.testIssue136` scenario with Orekit 13.1.9:

- Initial UTC epoch: 2004-01-01 23:30:00.
- Inertial frame: EME2000.
- Semi-major axis: 6,828,137.005 m.
- Eccentricity: 7.322641382145889e-10.
- Inclination: 1.6967079057368113 rad.
- RAAN: 0 rad.
- Argument of perigee: 1.658054062748353 rad.
- Mean anomaly: 0.0001223149429077902 rad.
- Propagator: Eckstein–Hechler with EGM96 Earth radius, μ and C20 only.
- Earth: WGS84 ellipsoid in ITRF using IERS 2010.
- Station: latitude 64°, longitude -147.5°, altitude 160 m.
- Elevation threshold: 5°.
- Event max-check: 120 s; convergence threshold: 10 s.
- Propagation duration: 40 Julian days.

## Pinned time and Earth-orientation data

Test resources include:
- 43 daily `finals2000A.all` rows, MJD 53004–53046, covering the benchmark and interpolation boundaries.
- USNO `tai-utc.dat` leap-second history.
- A minimal Orekit 13 literal-prefix `itrf-versions.conf` mapping for the pinned finals file.

The EOP rows are observed 2004 values from the IERS finals product, mirrored in the eSpace/EPFL Orekit-data repository. The fixture is deliberately narrow and only supports this regression interval; it is not a current operational EOP data package.

## Results

- Orekit reference: **314 rising events and 314 setting events** — passed in CI.
- The fixture now maps the Orekit constructor angles correctly: inclination 97.2142020652°, RAAN 94.9995°, argument of perigee 0°, mean anomaly 0.00700813°. The local epoch Cartesian state matches the Orekit EME2000 reference to sub-millimetre position and better than 1e-8 km/s velocity in the regression assertion.
- Aryaksha local mission-geometry path using first-order secular J2 and 60-second sample cadence: **307 access windows**.
- Residual: **7 fewer windows** than the Orekit reference over 40 days.
- State diagnostic after the matched initial epoch: at +600 s, local-vs-Orekit position residual is **6.541 km** and velocity residual **0.01283 km/s**; at +86,400 s, position residual is **1,371.887 km** and velocity residual **1.5350 km/s**. This shows the first-order secular-J2 local state diverges materially from Orekit's Eckstein–Hechler osculating state.
- Event-time diagnostic: **10 of 314** Orekit rise epochs have a nearest local rise within 60 seconds; median nearest-rise offset is **1,250.733 s** and maximum nearest-rise offset is **5,487.888 s**. The original larger discrepancy was partly caused by the reversed/rounded orbital-angle fixture; correcting it materially improved the result but did not achieve parity.

This is a measured mismatch, not a passing parity result. Do not claim the local mission-geometry model reproduces the Orekit benchmark yet.

## Likely contributors requiring isolation

The current local path still differs from the reference in several coupled ways:
- first-order secular J2 propagation rather than Orekit's Eckstein–Hechler implementation including its short-period terms;
- GMST/UTC-only ECI-to-Earth-fixed conversion rather than Orekit's IERS 2010 ITRF transform;
- spherical central-angle/elevation approximation rather than full WGS84 ellipsoid/topocentric geometry;
- different event detection/refinement implementation.

These are candidate causes, not yet proven attribution. The next implementation decision is explicit: either add a traceable Eckstein–Hechler/oscillating-state propagation path to the local engine, or route high-fidelity access analysis through an Orekit access endpoint while clearly retaining the local J2-secular path as a lower-fidelity estimate. The 1-day state residual is too large to treat as event-detector error. Earth-fixed frame conversion and topocentric geometry must then be validated separately.

Task 31 remains open until the local model's event sequence is reconciled to the reference or an explicit, accepted fidelity boundary is documented.
