# Independent Orekit point-access reference case

**Status:** One nominal point-access rise/set scenario is compared against an independent Orekit 12.2 `ElevationDetector` test. This is a bounded benchmark, not broad access/revisit validation.

## Reference source

Orekit's Apache-2.0 test source: [ElevationDetectorTest.java — testIssue110](https://github.com/treeform/orekit/blob/master/src/test/java/org/orekit/propagation/events/ElevationDetectorTest.java).

The test uses a two-body Keplerian propagator, a WGS-84 Earth ellipsoid, a ground station at 35° N / 149.8° E, a 5° elevation mask, and a 30-minute interval from J2000. The independent Orekit event times are:

- Rise: 478.945 s after the analysis epoch.
- Set: 665.721 s after the analysis epoch.

## Aryaksha comparison

The automated test reproduces the same circular orbit and station scenario using the Aryaksha classical two-body model and requires both event times to agree within 10 seconds.

The tolerance is intentionally wider than Orekit's 1 ms event solver because Aryaksha currently uses a GMST/UTC approximation and spherical central-angle elevation geometry rather than Orekit's full WGS-84 ellipsoid/topocentric frame. The difference is evidence of the model boundary, not a hidden calibration.

## Scope

This single case validates a nominal LEO point-station access geometry path. It does not validate SGP4, eccentric/high-altitude regimes, polar/grazing events, area coverage, long-term revisit statistics, atmospheric refraction, station schedules or certification-grade accuracy. Additional independent scenarios and boundary cases are required before Task 21 can be closed.

## Extended independent event-count reference — Orekit testIssue136

The same upstream Orekit `ElevationDetectorTest.java` contains a longer 40-day event-count scenario (`testIssue136`), which is useful as an independent revisit/access regression target:

- Initial epoch: 2004-01-01 23:30:00 UTC.
- Initial EME2000 orbit: (a=6,828,137.005\,m), (e=7.322641382145889\times10^{-10}), (i=1.6967079057368113\,rad), (Omega=0), (omega=1.658054062748353\,rad), (M=0.0001223149429077902\,rad).
- Ground station: latitude 64° N, longitude 147.5° W, altitude 160 m.
- Earth: WGS84 ellipsoid; ITRF using IERS 2010 conventions.
- Elevation threshold: 5°.
- Propagation: 40 days with an Eckstein–Hechler Earth gravity model.
- Orekit reference result: 314 increasing (rise) events and 314 decreasing (set) events.

Source: [Orekit ElevationDetectorTest.java — testIssue136](https://github.com/treeform/orekit/blob/master/src/test/java/org/orekit/propagation/events/ElevationDetectorTest.java).

**Status:** REFERENCE CASE IDENTIFIED; Aryaksha reproduction not yet implemented. It is not a pass/fail result for the current spherical GMST-only access model. A valid comparison must document the differences in force model, terrestrial frame/EOP, ellipsoid/topocentric geometry and event detector settings before setting tolerances.
