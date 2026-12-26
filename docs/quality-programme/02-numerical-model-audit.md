# Task 02 — Numerical model, units, frames and time-convention audit

**Programme:** Aryaksha 45-task quality programme  
**Branch:** `work/aryaksha-quality-programme-2026`  
**Baseline:** branch source inspected after Task 01  
**Status:** PARTIAL — high-impact orbit, SGP4 and preliminary subsystem equations reviewed; planetary/day-night/visualisation modules and full UI data-flow tracing remain to be audited.  
**Purpose:** Identify model semantics, hidden assumptions, unit/frame/time ambiguity and places where outputs must not be presented as verified engineering predictions.

## 1. Executive findings

| ID | Severity | Finding | Evidence | Required disposition |
|---|---|---|---|---|
| NUM-001 | Medium | Classical orbit element/state equations use km, seconds, radians internally and degrees at the API boundary, but the `Elements` type carries no unit or reference-frame metadata. | `src/orbit.ts:8-16,20-44` | Task 13: define typed unit/frame/epoch contract and validate conversions. |
| NUM-002 | High | Classical two-body orbit propagation and Orekit numerical propagation share the same nominal Earth constants but do not share an explicit common epoch/state/frame interface. | `src/orbit.ts:1-4,75-86,142-150`; `OrbitAnalysisController.java` | Tasks 04–05: compare through explicit state and epoch contracts. |
| NUM-003 | High | ECI-to-ECEF conversion uses a GMST polynomial evaluated from JavaScript UTC time; UT1 is not supplied and polar motion/EOP are not applied. The output is therefore an approximate Earth-fixed transform, not a high-accuracy ITRF transform. | `src/orbit.ts:109-121` | Task 13: name approximation and time scale; add reference cases before changing. |
| NUM-004 | High | The classical visual ground-track sampler hardcodes `2026-01-01T00:00:00Z` as its epoch, independently of any mission/TLE/analysis epoch. | `src/orbit.ts:4,142-150` | Task 04/13: require caller-supplied epoch and frame semantics; no implicit epoch. |
| NUM-005 | High | TLE/SGP4 propagation and classical Kepler propagation use different model conventions. TLE propagation delegates to satellite.js; the summary uses `no_kozai`, WGS-72-like μ = 398600.8 km³/s², while the classical orbit uses μ = 398600.4418 km³/s². These must not be mixed as if they were one element set. | `src/tracking.ts:12-50,128-147`; `src/orbit.ts:1,75-81` | Tasks 08/13: explicitly distinguish TLE mean elements, SGP4/TEME output, and classical osculating elements. |
| NUM-006 | High | SGP4 position/velocity are returned without a frame label in the application object; geodetic conversion uses satellite.js `gstime`. Downstream consumers can mistake the vector for generic ECI/EME2000. | `src/tracking.ts:37-52` | Tasks 08/13: attach frame and units to state payloads; prohibit direct EME2000 comparison without transformation. |
| NUM-007 | High | Mission access/revisit is a coarse 48-hour sampled estimate: 30-second steps, no event-time interpolation, and a wraparound gap is computed from the finite window as if the first/last pass sequence were periodic. | `src/engineering.ts:29-45` | Task 03/21: compare against independent access cases; replace periodic wrap assumption or label finite-window bound. |
| NUM-008 | High | Target selection is a string-to-hardcoded-coordinate lookup; “India” resolves to one fixed reference coordinate, not a user-specified region or polygon. | `src/engineering.ts:27-32` | Task 16–18: use explicit geodetic coordinates/area geometry; reject ambiguous targets. |
| NUM-009 | High | ADCS torque uses a simplified `4 I θ / t²` estimate and a fixed assumed actuator torque of 0.002 N·m. It omits actuator selection, wheel momentum, disturbance torque, control law and inertia-axis coupling. | `src/engineering.ts:55-65` | Keep as illustrative sizing estimate only; define assumptions and never imply hardware feasibility. |
| NUM-010 | High | EPS model uses a simplified eclipse fraction and fixed panel derating (0.72), fixed transmitter duty (0.1), and average load. It does not model orbit beta angle, seasonal geometry, panel pointing, eclipse geometry, degradation profile or battery charge/discharge dynamics. | `src/engineering.ts:67-80` | Mark preliminary estimate; add explicit scenario inputs and independent references before engineering use. |
| NUM-011 | High | Thermal model uses fixed absorbed-flux fractions, fixed Earth IR/albedo factors, assumed radiating-area multiplier (1.35), and user-set hot/cold multipliers; it is not a geometry-resolved thermal balance. | `src/engineering.ts:82-97` | Mark conceptual estimate; require environmental/attitude/optical-property assumptions and independent thermal cases. |
| NUM-012 | High | Communications model calculates a simplified free-space link budget but estimates contact duration and contacts/day using capped heuristic formulas; station coordinates are reduced to a station name and do not enter pass geometry. | `src/engineering.ts:99-116` | Separate link budget from access/capacity model; derive passes from orbit and station coordinates. |
| NUM-013 | Medium | GSD calculation is the nadir pinhole approximation `H × detector pitch / focal length`; no off-nadir projection, terrain height, optical distortion, MTF or sampling criterion is represented. | `src/engineering.ts:125-126` | Label nadir geometric GSD; add explicit conditions and requirements trace. |
| NUM-014 | Medium | Hohmann transfer plus plane-change estimate assumes circular initial/final orbits and a plane change at the final-orbit velocity; arbitrary eccentricity and manoeuvre phasing are not modelled. | `src/engineering.ts:51-53` | Label assumptions and validate against independent cases in Task 03. |
| NUM-015 | Medium | Propulsion calculation is the ideal rocket equation for one burn and a single effective Isp; no finite-burn gravity/steering losses, residuals, feed-system effects or staging are represented. | `src/engineering.ts:47-50` | Keep as ideal delta-v baseline; staging/mass closure handled separately in Task 09. |
| NUM-016 | Medium | Mission orbit validation permits eccentricity but does not explicitly check periapsis above the reference Earth radius in `systemVerification`; a later geometry/propagation path may still produce a mathematically defined but Earth-intersecting orbit. | `src/engineering.ts:120-124`; compare Orekit validation | Task 09/12/16: centralize physical orbit validation. |
| NUM-017 | Medium | `sampleSgp4` catches and suppresses individual propagation errors, returning a shorter path without surfacing skipped-sample count or failure reasons. | `src/tracking.ts:55-70` | Task 08: return structured sample diagnostics and partial-result status. |
| NUM-018 | Medium | Input guards clamp several invalid values to plausible minima/maxima in subsystem models (e.g. area, frequency, bandwidth, efficiency factors), which can conceal invalid user inputs rather than reject them. | `src/engineering.ts:47-49,55-65,67-97,100-116` | Task 13/27: separate validation from model evaluation; do not silently clamp engineering inputs. |

## 2. Constants and units

### Classical orbit model

- `MU = 398600.4418` in `src/orbit.ts` is used as km³/s².
- `EARTH_RADIUS = 6378.137` is used as km.
- `EARTH_E2 = 0.00669437999014` is dimensionless.
- Position is computed in km; velocity in km/s; time input `dt` is seconds.
- Angles in `Elements` are degrees and converted to radians internally.
- Specific orbital energy is km²/s²; specific angular momentum is km²/s.

The Orekit controller uses WGS-84 Earth μ in SI units and converts output vectors back to km and km/s. The numerical value is consistent with the classical model's `398600.4418 km³/s²` after unit conversion; the main issue is not a proven constant mismatch but missing shared metadata and an explicit cross-engine comparison.

### SGP4/TLE model

- `satellite.js` parses and propagates TLE records.
- TLE elements are model-specific mean elements, not interchangeable with arbitrary osculating Keplerian elements.
- `sgp4Summary` uses `no_kozai` and `mu = 398600.8`; do not replace this constant with the classical model's μ without reviewing the SGP4 gravity-constant convention.
- Application state currently exposes bare numeric arrays. The frame and unit labels need to travel with those arrays.

### Engineering subsystem units

| Quantity | Source convention |
|---|---|
| Altitude / range / orbit radius | km |
| Velocity / Δv | m/s in subsystem outputs; km/s in orbit state |
| Mass | kg |
| Thrust | N |
| Specific impulse | s |
| Torque | N·m |
| Inertia | kg·m² (implied by torque formula; not encoded in type) |
| Power / energy | W / Wh |
| Thermal temperature | °C |
| Area | m² |
| Frequency / bandwidth | MHz in inputs, Hz internally |
| Link budget | dB, dBm |
| Data volume | GB, GB/day |
| Ground coordinates | degrees |

The TypeScript interfaces do not encode these units in field names consistently (e.g. `inertiaX`, `frequencyMHz` versus `deltaVms`). This is a schema/design risk, not proof that every supplied value is currently entered incorrectly.

## 3. Frame and epoch audit

| Path | Current convention visible in source | Ambiguity / risk |
|---|---|---|
| Classical elements | Perifocal-to-inertial rotation; frame not named | No epoch or frame in `Elements` |
| Classical ground track | GMST-style rotation from JS Date; fixed UTC simulation epoch | Approximate UT1/GMST assumptions; no EOP/polar motion |
| Orekit orbit analysis | EME2000; J2000 epoch; TAI-labelled output | Contract must preserve TAI and avoid UTC conversion |
| TLE/SGP4 | satellite.js propagation and `gstime` geodetic conversion | TEME convention not surfaced in returned state |
| Ground coordinates | Latitude/longitude degrees | Datum/ellipsoid and target precision not part of target object |

Do not transform between these products by relabelling the frame. A frame conversion and compatible epoch/time-scale treatment are required.

## 4. Existing validation coverage and gaps

- Classical orbit tests cover elapsed-time progression, short-interval radius stability and return after one period. They do not yet compare position/velocity against independent truth vectors.
- Orekit tests check a representative 550 km orbit, state finiteness, approximate periapsis radius/speed, epoch string, frame label and seven-day input bounds. The reference values are embedded in the test and are not yet traceable to an independently recorded external reference source.
- API schema tests validate request/response structure, but structural validity does not prove numerical accuracy.
- No independent end-to-end cross-check between classical Kepler, Orekit two-body and SGP4/TLE workflows is present in the reviewed test files.
- Subsystem calculations have no dedicated tests visible in the reviewed test set for access/revisit, EPS, thermal, ADCS, communications, propulsion or GSD error budgets.

## 5. Required actions before scientific sign-off

1. Freeze model identity and conventions per calculation: force model, gravity constants, frame, epoch/time scale, units, integrator and assumptions.
2. Create independent reference vectors/cases before changing equations (Task 03).
3. Validate classical element/state conversion and round trips (Task 04).
4. Compare Orekit two-body output with analytical Kepler references and independently sourced vectors (Task 05).
5. Keep SGP4/TLE in its own model contract, including TLE epoch, gravity model and TEME frame (Task 08).
6. Split conceptual subsystem estimators from engineering verification pass/fail claims; disclose assumptions and uncertainty (Tasks 12–14).
7. Add strict input validation instead of silently clamping invalid engineering inputs.
8. Require an explicit epoch for ground-track calculations; do not infer one from a global constant.
9. Preserve all findings as open until tests or design changes close them; no claim of flight readiness or certification.

## 6. Task 02 disposition

**PARTIAL — not closed.** The source audit found high-impact model-semantic and fidelity risks and documented the evidence above. The audit still needs a complete pass over `src/solarSystem.ts`, `src/daynight.ts`, `src/earth3dMath.ts`, `src/earth3dGeometry.ts`, `src/earthVisuals.ts`, and all UI call sites that label or combine these results. Task 03 should not be used to paper over unreviewed assumptions; it can begin by defining independent reference cases for the orbit core while this audit is completed.
