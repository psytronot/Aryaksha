# Task 27 — model defaults, clamps and provenance audit

**Audit date:** 2026-12-02  
**Scope:** Static source audit of the current quality-programme branch.  
**Disposition:** PARTIAL — inventory recorded; not every constant has an external source record and no hardware-specific values are certified.

## Decision rules

- **Input validation:** invalid user inputs must be rejected or returned as field-level diagnostics; they must not be made plausible by clamping.
- **Numerical protection:** bounds used only to protect inverse-trigonometric, square-root or round-off operations are allowed when documented and tested.
- **Model assumptions:** defaults may be used only when the result reports them explicitly and the user can override them where applicable.
- **Provenance:** physical constants, reference datasets and hardware properties require a named source, revision/date, units, uncertainty/tolerance and applicability domain.
- **No certification by placeholder:** synthetic fixtures and conceptual defaults are not hardware evidence.

## Source inventory

| Model / source | Default or fixed assumption | Clamp / fallback | Audit disposition |
|---|---|---|---|
| Preliminary orbit constructor — `src/engineering.ts` | Eccentricity defaults to 0.001; RAAN, argument of perigee and true anomaly initialise to zero | Constructor now rejects non-finite/non-positive altitude, inclination outside [0,180] deg, eccentricity outside [0,1) | Guard added; regression assertions in `tests/engineering-input-validation.test.ts`; CI verified in run 46833698481 before later geometry changes |
| Point access — `src/engineering.ts` | 48-hour analysis window; 30-second sample cadence; 0.1-second event tolerance | Event boundaries use bisection; interval endpoints are censored; hidden maxima use local golden-section search | Assumptions explicit; local-unimodality limitation remains; no global grazing-event guarantee |
| Footprint geometry — `src/engineering.ts` | Spherical Earth radius inherited from `src/orbit.ts` | Former altitude/FOV clamps removed; finite positive altitude and FOV in (0,180] deg now required. Remaining `min/max` operations bound round-off and geometric output | Constructor/input guard added; new tests await current CI result |
| Horizon geometry — `src/engineering.ts` | Same spherical Earth radius | Elevation mask now requires [0,90) deg; `min(1,...)` and output lower bound protect numerical geometry | New tests await current CI result |
| Finite-window revisit — `src/engineering.ts` | Metric is max observed consecutive start-to-start gap; no periodic wraparound | No-event and one-event cases return explicit non-measured states; no fabricated revisit value | Semantics documented and tested; mission-length sufficiency is user-specific |
| ADCS preliminary torque — `src/engineering.ts` | Approximation: 4 × Imax × pointing angle / settling time²; minimum allowed ground error is max(0.5 m, half payload resolution) | Optional actuator torque defaults to null / NOT_ASSESSED, not a guessed hardware rating | Model assumption disclosed; torque law and 0.5 m floor require programme-level acceptance; actuator rating and disturbance data absent |
| EPS — `src/engineering.ts` | Solar-array performance factor 0.72; circular orbit and zero-beta eclipse; average load applied through sunlight/eclipse; user duty cycles explicit | Unmet eclipse energy is max(0, -batteryEndWh), while negative batteryEndWh is retained as deficit | Explicitly disclosed, not a validated array/battery model; factor 0.72 has no traceable hardware provenance |
| Thermal — `src/engineering.ts` | Solar incidence 0.5; albedo 0.25 × view factor 0.25; Earth IR 237 W/m² × view factor 0.25; radiating area 1.35 × thermal area; cold multipliers 0.55/0.4/0.9/0.7; limits -40/+70 °C | Sensitivity-only emissivity perturbation is capped at 1; conductive heat is fixed to zero and explicitly marked unmodelled | Conceptual scenario only; limits and multipliers are not programme-approved or hardware-derived |
| Communications — `src/engineering.ts` | Receiver noise figure 3 dB; additional losses 2 dB; required C/N 10 dB; 24-hour contact horizon; 30-second cadence; 0.1-second event tolerance | Missing optional RF values fall back to disclosed defaults; negative values rejected | Defaults exposed in assumptions and user-overridable; station schedule, weather, antenna patterns and independent link benchmark absent |
| Regional coverage — `src/regionalCoverage.ts` | Grid spacing 0.1 deg; max 100,000 accepted samples; maximum candidate scan guard 8 × sample cap | `cos(latitude)` area weight floored at zero; spherical dot products clamped to [-1,1]; haversine radicands protected from round-off | Spherical equal-angle approximation; spacing and caps explicit; not ellipsoidal/geodesic GIS |
| Orbit propagation — `src/orbit.ts` | `MU=398600.4418 km³/s²`; Earth radius and eccentricity constants in source; fixed legacy simulation epoch 2026-01-01 UTC; sample step defaults 30 s | Kepler iteration uses a convergence threshold; LLA pole handling uses a small radial threshold | Physical constants and epoch are code-level fixed assumptions; add source/revision provenance before high-accuracy claims |
| SGP4 — `src/tracking.ts` | Sample step defaults 60 s; WGS-72 gravity constant `mu=398600.8 km³/s²` in the derived orbital summary | Propagation errors are returned as explicit failures; invalid mean motion rejected; angular momentum radicand protected with max(0,...) | TLE source identity/checksum retained; WGS-72 constants and operation mode must stay aligned to Vallado reference convention |
| Structural beam — `src/structural/beam.ts` | Sizing tolerance 1e-7 m; max bisection iterations 100 | Missing optional solver settings use documented defaults; no material default; provenance source/revision mandatory | Synthetic test material labelled test-only; user must supply traceable material allowables/datasheet |
| Mass properties / staging | Residual propellant defaults to zero when omitted; propulsion analysis floors propellant at zero | `Math.max(0, propellant)` and `residualPropellantKg ?? 0` can hide omitted/negative physical data if called outside central validation | Requires direct-call validation and explicit residual-propellant policy before this path is considered closed |

## Findings requiring follow-up

1. **Call-boundary validation:** central mission validation does not guarantee every exported calculator is always called through the central validator. Audit direct-call validation for propulsion, maneuver, mass properties, EPS, thermal, communications, regional coverage and structural functions.
2. **Provenance manifest:** create a versioned manifest for Earth constants, gravitational parameters, solar flux, Stefan–Boltzmann constant, speed of light, Boltzmann noise density, WGS-72 SGP4 constants, and all scenario multipliers. Record source, version/date, units, precision and intended model.
3. **Mission-specific parameters:** replace conceptual 0.72 EPS factor, thermal multipliers/limits, RF defaults and ADCS assumptions with approved programme values only when traceable documents are supplied.
4. **Event completeness:** local maximum probing is not a proof that every short/grazing event is found. A certified completeness claim needs a bounded derivative/curvature strategy or an independent high-rate reference campaign.
5. **Regional fidelity:** equal-angle latitude-weighted sampling is not an ellipsoidal area integral. Add a convergent grid study and an independent ellipsoidal reference before using it for requirements closure.

## Hardware evidence gate

Tasks 22–26 cannot be closed using synthetic test fixtures, generic internet values or guessed spacecraft characteristics. Required source documents and data fields are listed in `docs/engineering/hardware-validation-data-request.md`.

## Verification record

- Existing baseline CI run 46833698481 passed typecheck, unit tests, build, Orekit Maven tests, preview acceptance and Playwright before the latest geometry-guard changes.
- Geometry input regression tests and live-acceptance workflow changes were committed after that baseline. Their current CI status must be checked before declaring this audit verified.
- This document is an inventory and disposition register, not a claim that every follow-up finding is closed.

## Constant provenance register

| Code constant | Value | Traceable basis | Disposition |
|---|---:|---|---|
| `EARTH_RADIUS` | 6378.137 km | NGA [WGS 84 defining parameters](https://earth-info.nga.mil/?action=wgs84&dir=wgs84): semi-major axis 6,378,137 m | Value traceable; source/version link now recorded |
| `EARTH_E2` | 0.00669437999014 | Derived from NGA WGS 84 flattening (1/f=298.257223563); exact ellipsoid relationship (e^2=2f-f^2) | Verify derived value in a dedicated constant test |
| `MU` | 398600.4418 km³/s² | NGA WGS 84 geocentric gravitational constant (3.986004418\times10^{14}\,m^3/s^2) | Value traceable; ensure model uses the intended atmospheric mass convention |
| SGP4 WGS-72 `mu` | 398600.8 km³/s² | [CelesTrak AIAA 2006-6753 FAQ](https://celestrak.org/publications/AIAA/2006-6753/faq.php) identifies WGS-72 constants for Vallado reference operation | Must remain paired with WGS-72 J2/J3/J4 constants in satellite.js |
| `G0` | 9.80665 m/s² | Exact conventional standard acceleration of gravity; SI conventional value | Value traceable; not local gravity |
| `LIGHT_SPEED` | 299792458 m/s | NIST [2022 CODATA speed of light](https://physics.nist.gov/cuu/Constants/Value/c.html), exact | Value traceable |
| `SIGMA` | 5.670374419e-8 W m⁻² K⁻⁴ | NIST [2022 CODATA Stefan–Boltzmann constant](https://physics.nist.gov/cgi-bin/cuu/Value?sigma%7Csearch_for=stefan+boltzmann), exact | Value traceable |
| Boltzmann noise density | -174 dBm/Hz | Approximation derived near 290 K; not the Boltzmann constant itself | Label as 290 K reference approximation; document any temperature correction |
| `SOLAR_CONSTANT` | 1361 W/m² | Solar irradiance scenario value, not a timeless exact constant | Add selected TSI source, averaging interval, uncertainty and mission solar-distance treatment before hardware validation |

The source register distinguishes exact defining constants from conventional or scenario assumptions. A correct number without an applicability statement is not sufficient provenance.

## Direct-call validation corrections — 2026-12-02

- `propulsionAnalysis` no longer silently clamps negative propellant to zero. It now returns `valid: false`, a field-relevant error and non-finite result fields for invalid direct calls; valid zero propellant remains a supported zero-ΔV case.
- `maneuverDeltaV` now validates finite positive orbit altitudes and inclinations in [0,180] degrees and reports an invalid result rather than propagating invalid geometry.
- `stagingMassClosure` now requires `residualPropellantKg` to be explicitly supplied, including an explicit zero when no residual is assumed; the implicit `?? 0` fallback was removed.
- Regression tests were added in `tests/engineering-input-validation.test.ts` and `tests/staging-mass-closure.test.ts`. The implementation is committed; current CI run 46844186034 is pending at the time of this note.
- This closes those three direct-call/default paths only. Other exported model functions and every source-level fallback still require the same audit and regression treatment.

## Additional direct model-boundary corrections — 2026-12-02

- Keplerian state conversion now validates all six elements, positive semi-major axis, elliptic eccentricity [0,1), and inclination [0,180] degrees. Direct propagation rejects non-finite elapsed time. This protects `elementsToState`, `propagate`, `propagateState` and `orbitalSummary` through their shared calculation boundary.
- ECEF-to-geodetic conversion now validates the three-component finite input vector.
- Ground-track segmentation validates every point's finite latitude/longitude/altitude/epoch and geographic coordinate bounds before antimeridian interpolation.
- SGP4 orbital summary rejects invalid eccentricity and inclination and no longer clamps a negative angular-momentum radicand into a plausible zero.
- Regression tests were added in `tests/orbit-propagation.test.ts` and `tests/tracking-diagnostics.test.ts`. CI for these latest commits is pending.

- CI run [46844705003](https://github.com/psytronot/Aryaksha/actions/runs/46844705003) passed typecheck, the full unit suite and production build with these Keplerian, ECEF/LLA, ground-track and SGP4-summary guards. Orekit Maven and deployed preview acceptance also passed; browser and live integration jobs were still running at the checkpoint.

## Event-detection numerical policy

- `refineThresholdCrossing`: default 0.1 s event tolerance; maximum 80 bisection iterations; invalid/non-bracketing predicates reject.
- `detectHiddenThresholdWindows`: default 0.1 s event tolerance; maximum-peak bracket tolerance is `min(0.001 s, eventTolerance/10)`; peak margin tolerance is 1e-6 in the model's elevation/coverage-margin units; maximum 100 golden-section iterations.
- These are numerical convergence controls, not a proof that every event is detected. The three-sample local-maximum search can miss multiple extrema inside a coarse interval; no global completeness guarantee is claimed.
- `systemVerification` synthesizes a reference maneuver target altitude as `max(120 km, current altitude + 100 km)`. This is a demonstration scenario, not a mission requirement or an operator-entered maneuver target. The verification result now returns `maneuverScenario.targetAltitudeKm`, `targetInclinationDeg` and an explicit basis string so the synthetic target is not mistaken for a requirement.

- CI run [46844930251](https://github.com/psytronot/Aryaksha/actions/runs/46844930251) passed TypeScript typecheck and 150 unit tests across 21 files, including the explicit system-verification maneuver scenario test; production build and Orekit Maven tests also passed. Preview/browser/live jobs were still pending at the checkpoint.

- Hidden-event detection now subdivides all-negative sample intervals into four cells before local-maximum probing. The four-way sub-cadence strategy is documented in `docs/engineering/point-access-and-revisit-contract.md`; it improves detection resolution but is not a completeness proof.

- UI boundary: invalid orbit elements previously threw during React rendering after strict model validation. The workspace now keeps the invalid entered values visible, uses a labelled safe display orbit only for non-verification rendering, and forces verification checks to FAIL/N/A until the input is corrected. Playwright regression is pending CI run 46846133556.

- CI run [46846133556](https://github.com/psytronot/Aryaksha/actions/runs/46846133556) passed the full Playwright browser suite and live deployed UI acceptance after the invalid-orbit render guard was added. Invalid inclination remains visible and Verification correctly reports FAIL rather than crashing.
