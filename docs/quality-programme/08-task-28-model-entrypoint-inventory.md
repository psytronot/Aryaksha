# Task 28 — exported model and entry-point inventory

**Audit date:** 2026-12-02  
**Branch:** `work/aryaksha-quality-programme-2026`  
**Disposition:** CLOSED — software-level Task 28 audit and regression programme verified on branch-head source commit `050ea5a380d53c460f40069369e987026698663b` (2026-12-02).  
**Scope reviewed:** `src/engineering.ts`, `src/orbit.ts`, `src/tracking.ts`, `src/regionalCoverage.ts`, `src/structural/beam.ts`, `src/stateContract.ts`, `src/MissionAnalysisView.tsx`, `src/SatelliteTrackingView.tsx`, `src/App.tsx`, and `package.json`.

## 1. Public calculation surface

| Module | Exported calculation / contract surface | Defaults and assumptions requiring disposition |
|---|---|---|
| `src/engineering.ts` | `orbitFromAltitude`, `nadirGroundSampleDistanceM`, `footprintCentralAngleDeg`, `horizonCentralAngleDeg`, `refineThresholdCrossing`, `detectHiddenThresholdWindows`, `summarizeRevisit`, `missionGeometry`, `stagingMassClosure`, `aggregateMassProperties`, `propulsionAnalysis`, `maneuverDeltaV`, `adcsAnalysis`, `powerAnalysis`, `thermalAnalysis`, `communicationsAnalysis`, `validateEngineeringInputs`, `systemVerification`, `formatNumber`, `regionalMissionCoverage` | Orbit eccentricity defaults to 0.001; event refinement defaults to 0.1 s; hidden-event peak tolerance is derived from event tolerance and capped at 0.001 s; point access uses a 48 h window and 30 s sample cadence; EPS uses a conceptual 0.72 array factor; ADCS uses an approximate torque law and a 0.5 m / half-GSD ground-error floor; thermal uses conceptual environmental/view factors and illustrative -40/+70 °C limits; communications contains default RF assumptions and a 24 h analysis horizon. These are educational assumptions, not hardware-derived values. |
| `src/orbit.ts` | `elementsToState`, `propagate`, `propagateState`, `propagateStateAtEpoch`, `orbitalSummary`, `eciToEcef`, `ecefToEci`, `ecefToLla`, `stateToLla`, `sampleOrbitAtEpoch`, `sampleOrbit` | `MU=398600.4418 km³/s²`, `EARTH_RADIUS=6378.137 km`, `EARTH_E2=0.00669437999014`, fixed legacy epoch `2026-01-01T00:00:00Z`, sample cadence 30 s. Keplerian two-body model; ECI/ECEF currently GMST-based rather than EOP-corrected. |
| `src/tracking.ts` | `parseTle`, `propagateSgp4`, `sampleSgp4Detailed`, `sampleSgp4`, `generateContinuousGroundTrack`, `sgp4Summary` | Sampling cadence defaults to 60 s. Missing TLE name becomes `TLE Satellite` (display fallback only). Sampling clamps final step to duration and records per-epoch propagation failures in detailed output. SGP4 convention must remain paired with WGS-72 constants in satellite.js. |
| `src/regionalCoverage.ts` | `validateWgs84Polygon`, `sampleWgs84PolygonArea`, `calculateRegionalCoveragePercent` | Grid spacing defaults to 0.1°; hard cap 100,000 accepted samples and candidate scan guard 8× that cap. Area weighting uses cos(latitude); spherical containment and spherical footprint distance. Numerical clamps protect dot products and haversine round-off. Not an ellipsoidal geodesic area solution. |
| `src/structural/beam.ts` | `analyzeRectangularCantilever`, `optimizeRectangularCantilever` | Solver tolerance defaults to 1e-7 m and iteration cap to 100. Material provenance is required; no production material allowables are embedded. Synthetic test materials are not engineering evidence. |
| `src/stateContract.ts` | `validateStateVector`, `assertCompatibleStateVectors` | Explicit frame/time-scale/model contract. This is a validation boundary rather than a propagator. Supported model-frame mappings must be reviewed when adding models. |
| `src/time.ts` | `formatIstTime`, `formatIstDateTime` | Presentation-only Asia/Kolkata formatting; not an engineering epoch conversion. |
| `src/ScientificCalculator.tsx` | Local expression parser and UI | Empty token stream fallback to an empty token list; parser errors are presented as user errors. Preview parsing now returns a structured error rather than setting state inside `useMemo`; memory-add failures are surfaced instead of swallowed. **CI PENDING.** |

## 2. User-visible entry points and defaults

| Entry point | Observed behaviour | Disposition |
|---|---|---|
| `src/App.tsx` mission/payload/spacecraft state | Loads a complete illustrative mission, payload, spacecraft and orbit preset (AgriWatch-01; 550 km, 97.6°). | **INTENTIONAL DEMONSTRATION BASELINE**. Must remain labelled as an example scenario, not a selected customer spacecraft or approved mission. |
| `src/App.tsx` invalid-orbit rendering | Uses a safe 550 km / 97.6° display orbit for derived visualization while retaining invalid entered orbit and forcing verification failures. | **INTENTIONAL UI SAFETY FALLBACK**. It must never flow into a passing verification result or overwrite user input. Existing browser regression is the evidence gate. |
| `src/App.tsx` spacecraft bus dimensions | Width/height/depth handlers now preserve `Number(value)` without a 0.01 m minimum clamp; verification is expected to reject invalid values. | **FIX IMPLEMENTED — VERIFIED ON `050ea5a`**. Browser regression checks that zero remains visible and engineering verification fails. |
| `src/App.tsx` optional RF fields | UI renders `receiverNoiseFigureDb ?? 3`, `additionalLinkLossesDb ?? 2`, `requiredCnrDb ?? 10`; default spacecraft state also explicitly sets 3, 2 and 10. | **DOCUMENTED CONCEPTUAL DEFAULTS — HARDWARE UNVERIFIED**. Keep explicit and user-overridable; expose assumption/provenance with result. |
| `src/MissionAnalysisView.tsx` | Initial altitude and eccentricity no longer get silently clamped; the mount path passes original orbit inputs instead of the safe visualization fallback. API error JSON parse failure still falls back to an empty object while preserving HTTP failure handling. | **FIX IMPLEMENTED — CI PENDING**. Browser regression checks that imported eccentricity 1.2 remains visible and analysis reports the valid-domain error. |
| `src/SatelliteTrackingView.tsx` | Missing selected catalogue objects no longer silently select the first catalogue entry; the view shows an unavailable-selection state. Selected TLE parsing and current look-angle failures now retain and display error messages. Isolated failures in the optional visual ground-track sampler are omitted from that visualization; elevation is clamped to [0,90] for a radial display coordinate. | **PARTIALLY CORRECTED — VERIFIED ON `050ea5a`**. Visual radial clamp is presentation-only. Isolated sample omission is limited to a non-authoritative visual path; the selected-object and current-look-angle errors are surfaced. |
| `src/engineering.ts` direct exported APIs | Several models validate their own inputs; central `validateEngineeringInputs` is not a substitute for direct-call guards. | **DIRECT-CALL COVERAGE ADDED — FINAL CI PENDING**. The model-specific tests and guards listed in Section 5 now cover the previously identified public calculation boundaries. Remaining limitations are stated in the model contracts. |

## 3. Clamp, fallback and exception findings

| Location / expression | Classification | Required action |
|---|---|---|
| `App.tsx` bus width/height/depth handlers | Input preservation fix | Implemented by preserving the entered numeric value; browser regression added. Awaiting latest CI. |
| `MissionAnalysisView.tsx` initial altitude | Input preservation fix | Clamp removed; original imported value is passed through. Browser regression added; awaiting latest CI. |
| `MissionAnalysisView.tsx` initial eccentricity | Input preservation fix | Clamp removed; original imported value is passed through. Browser regression added; awaiting latest CI. |
| `tracking.ts` `name || 'TLE Satellite'` | Display fallback | Acceptable only as a display label; retain source TLE identity separately. |
| `tracking.ts` detailed sampler catch | Per-sample failure capture | Acceptable because the detailed result records a failure row; verify wrapper behaviour does not discard these diagnostics. |
| `regionalCoverage.ts` dot-product / haversine clamps | Floating-point protection | Retain with numerical rationale and edge-case tests; not input coercion. |
| `engineering.ts` ADCS `Math.max(Ix,Iy,Iz)`, ground-error floor, thermal emissivity sensitivity cap | Model rule / sensitivity bound | Document model meaning and applicability; not to be confused with input validation. |
| `engineering.ts` EPS `Math.max(0,-batteryEndWh)` | Derived deficit metric | Retain only because negative battery energy remains separately reported and makes pass false. |
| `structural/beam.ts` optional solver defaults | Numerical solver defaults | Retain if included in result metadata or contract; test convergence sensitivity and upper iteration behaviour. |
| `ScientificCalculator.tsx` preview and M+ error handling | Error visibility fix | Structured preview errors and visible memory-add errors implemented; awaiting latest CI. |
| `SatelliteTrackingView.tsx` catch-return-null paths | Potential diagnostic loss | Trace each path to UI; distinguish optional unavailable data from invalid input or service failure. |

## 4. Physical constants and model provenance

The current Task 27 register records traceable bases for WGS 84 radius/eccentricity, geocentric gravitational parameter, WGS-72 SGP4 convention, standard gravity, speed of light and Stefan–Boltzmann constant. Remaining provenance work includes:

- `SOLAR_CONSTANT=1361 W/m²`: identify the selected total solar irradiance source, averaging interval, uncertainty and treatment of Sun–spacecraft distance.
- `BOLTZMANN_DBM_HZ=-174 dBm/Hz`: label as an approximate thermal-noise density near 290 K, not as the Boltzmann constant; add temperature correction if the model claims it.
- Thermal 237 W/m² Earth IR, albedo/view factors, radiating-area ratio and scenario multipliers: conceptual values only until a mission thermal environment and geometry are specified.
- EPS 0.72 performance factor: conceptual aggregate derating only; do not treat as a solar-array datasheet value.
- ADCS torque coefficient and pointing floor: preliminary model assumptions, not actuator/control-system verification.
- Communications noise figure, losses and required C/N: illustrative RF assumptions unless tied to selected modem/radio and link requirement.
- Default mission/payload/spacecraft dimensions and ratings: educational reference scenario only, not a physical hardware baseline.

## 5. Direct-call validation checklist

The following public functions need explicit invalid-input coverage (or a documented reason why a particular argument is intentionally optional):

- [x] `missionGeometry` — direct tests cover invalid orbit elements, invalid epoch, target coordinate bounds, FOV and elevation-mask domain.
- [x] `stagingMassClosure` — tests cover explicit residual propellant, stage-by-stage closure, impossible stage data and aggregate mass overflow.
- [x] `aggregateMassProperties` — tests cover malformed tuple shapes, finite coordinates, positive-semidefinite inertia, and centre-of-mass / inertia overflow.
- [x] `propulsionAnalysis` — tests cover invalid propellant and overflow of combined wet mass / derived outputs; zero-thrust and zero-propellant remain explicit supported edge cases.
- [x] `maneuverDeltaV` — tests cover invalid altitude/inclination and eccentricity outside the documented near-circular approximation; output finiteness is guarded.
- [x] `adcsAnalysis` — tests cover inertia, settling time, missing actuator rating, user-supplied unverified rating and derived torque overflow.
- [x] `powerAnalysis` — tests cover invalid battery, energy deficit without clamping and non-finite load arithmetic; the 0.72 array factor remains an explicitly conceptual assumption.
- [x] `thermalAnalysis` — tests cover emissivity/absorptivity domain and derived hot-case overflow; environmental factors and temperature limits remain conceptual.
- [x] `communicationsAnalysis` — tests cover explicit station geometry, invalid station latitude, invalid epoch and Orekit rise/set reference comparison; RF defaults remain explicit assumptions.
- [x] `regionalMissionCoverage` — tests cover threshold, duration, invalid epoch, sample cadence, polygon topology and sampled coverage.
- [x] `sampleOrbitAtEpoch` / deprecated `sampleOrbit` wrapper — tests cover invalid epoch/duration/cadence, non-aligned endpoint, zero duration and 100,000-sample resource cap.
- [x] `sampleSgp4Detailed` / points-only `sampleSgp4` wrapper — tests cover explicit failure aggregation, invalid cadence, zero duration and 100,000-sample resource cap.
- [x] `optimizeRectangularCantilever` — tests cover sizing bounds, optimal/infeasible cases, immediate lower-bound feasibility, derived overflow and 10,000-iteration ceiling.
- [x] `calculateRegionalCoveragePercent` — tests validate each externally supplied grid sample, WGS84 bounds, positive finite weights, sample count and aggregate area-weight consistency.


## 6. Follow-up changes made during Task 28

The following source changes and regression tests were added after the initial inventory and verified by the final branch-head CI run:

- Spacecraft bus dimension inputs preserve invalid values rather than clamping them to 0.01 m; verification must fail on invalid dimensions.
- Mission Analysis preserves imported altitude/eccentricity instead of rewriting them to display-safe bounds; invalid eccentricity remains visible and is rejected on analysis.
- Satellite tracking no longer substitutes the first catalogue object when the requested selection is missing; the view indicates that the selection is unavailable. Selected TLE parse and current look-angle errors are surfaced in the UI; isolated visual ground-track sample failures remain omitted only from the optional visualization.
- Scientific Calculator preview and memory-add failures are surfaced to the user rather than swallowed or coupled to a memo calculation.
- Regional coverage now validates externally supplied grid spacing, sample count, every sample's WGS84 coordinate bounds, positive finite area weights, and the declared aggregate area weight.
- Mass-property aggregation now rejects overflow in total mass, centre of mass, and inertia tensor arithmetic.
- Propulsion analysis now rejects non-finite combined masses and derived propulsion results rather than returning a nominally valid result containing infinities.

Verified source and audit commit: `050ea5a380d53c460f40069369e987026698663b`.


### Final Task 28 verification evidence

- Aryaksha CI run [46853940622](https://github.com/psytronot/Aryaksha/actions/runs/46853940622): all six jobs passed — web typecheck, unit tests and production build; Orekit service build/tests; isolated Orekit preview acceptance; live Orekit integration; 47/47 Playwright browser tests; and live deployed-UI smoke tests.
- Unit suite: 21 test files, 169 tests passed.
- CodeQL run [46853940430](https://github.com/psytronot/Aryaksha/actions/runs/46853940430): passed.
- AppDeploy acceptance contract run [46853940471](https://github.com/psytronot/Aryaksha/actions/runs/46853940471): passed.
- The earlier browser failure was a test assertion defect: the disabled placeholder plus one matching satellite correctly yields two options. The corrected assertion now verifies both the count and selected object label.
- Direct-call regressions cover orbit and SGP4 sample budgets, zero-duration sampling, staging mass overflow, near-circular maneuver domain, mission-geometry epoch/orbit/FOV/elevation bounds, EPS and thermal overflow, ADCS torque overflow, communications epoch validation, malformed mass-property tuples and non-positive-semidefinite inertia, and structural beam overflow / solver iteration cap.
- Resource limits: 100,000 samples for Keplerian and SGP4 sampling; 10,000 iterations for structural sizing.
- `maneuverDeltaV` remains a near-circular transfer approximation: eccentricity must be in [0, 0.01], and the semi-major axis must match the stated altitude. This does not upgrade the method to an eccentric-orbit maneuver solver.

## 7. Completion gates

Task 28 is **CLOSED at the software-audit scope** on verified source commit `050ea5a380d53c460f40069369e987026698663b`.

1. Public calculation and user-visible entry points are inventoried.
2. Findings are classified as intentional/documented, corrected with regression coverage, or explicitly limited by model fidelity.
3. Silent UI clamps were removed; remaining visualization-only omissions and educational assumptions are disclosed.
4. Direct-call tests cover the identified calculation boundaries and resource limits.
5. Branch-head CI, Playwright browser acceptance, live integration, deployed-UI smoke tests, CodeQL and AppDeploy acceptance all passed.
6. The audit is tied to the exact source commit verified by CI; the subsequent closure-document commit changes documentation only.

No claim of flight readiness, hardware validation, certification or production deployment is made by this inventory.
