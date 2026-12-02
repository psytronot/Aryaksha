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
- Aryaksha local mission-geometry path using the first-order secular J2 option and 60-second sample cadence: **304 access windows**.
- Residual: **10 fewer windows** than the Orekit reference over 40 days.
- Event-time diagnostic: only **1 of 314** Orekit rise epochs has a nearest local rise within 60 seconds; median nearest-rise offset is **6,917.395 s** and maximum nearest-rise offset is **19,928.114 s**. This shows the mismatch is not a simple count-only or small event-refinement residual.

This is a measured mismatch, not a passing parity result. Do not claim the local mission-geometry model reproduces the Orekit benchmark yet.

## Likely contributors requiring isolation

The current local path still differs from the reference in several coupled ways:
- first-order secular J2 propagation rather than Orekit's Eckstein–Hechler implementation including its short-period terms;
- GMST/UTC-only ECI-to-Earth-fixed conversion rather than Orekit's IERS 2010 ITRF transform;
- spherical central-angle/elevation approximation rather than full WGS84 ellipsoid/topocentric geometry;
- different event detection/refinement implementation.

These are candidate causes, not yet proven attribution. The next comparison must capture all rise/set epochs from both engines, align the event sequences, and first compare the initial Cartesian state and orbital period before isolating propagation, frame and geometry residuals independently. The present nearest-rise diagnostic shows the local sequence is substantially phase-shifted, so adjusting event-count expectations or loosening event tolerances would conceal the underlying problem.

Task 31 remains open until the local model's event sequence is reconciled to the reference or an explicit, accepted fidelity boundary is documented.
