# Task 28 — exported model and entry-point inventory

**Audit date:** 2026-12-02  
**Branch:** `work/aryaksha-quality-programme-2026`  
**Disposition:** IN PROGRESS — first-pass inventory recorded from the branch source. This is not a closure claim.  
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
| `src/ScientificCalculator.tsx` | Local expression parser and UI | Empty token stream fallback to an empty token list; parser errors are presented as user errors. Memory-add catches invalid expressions intentionally, but the empty catch is not observable to the user and should be documented or surfaced. |

## 2. User-visible entry points and defaults

| Entry point | Observed behaviour | Disposition |
|---|---|---|
| `src/App.tsx` mission/payload/spacecraft state | Loads a complete illustrative mission, payload, spacecraft and orbit preset (AgriWatch-01; 550 km, 97.6°). | **INTENTIONAL DEMONSTRATION BASELINE**. Must remain labelled as an example scenario, not a selected customer spacecraft or approved mission. |
| `src/App.tsx` invalid-orbit rendering | Uses a safe 550 km / 97.6° display orbit for derived visualization while retaining invalid entered orbit and forcing verification failures. | **INTENTIONAL UI SAFETY FALLBACK**. It must never flow into a passing verification result or overwrite user input. Existing browser regression is the evidence gate. |
| `src/App.tsx` spacecraft bus dimensions | Three input handlers apply `Math.max(0.01, Number(value))`. | **UNEXPLAINED INPUT CLAMP — OPEN**. Zero, negative and potentially invalid values are silently converted to 0.01 m. Replace with visible invalid-input state / direct validation; do not conceal the entered value. |
| `src/App.tsx` optional RF fields | UI renders `receiverNoiseFigureDb ?? 3`, `additionalLinkLossesDb ?? 2`, `requiredCnrDb ?? 10`; default spacecraft state also explicitly sets 3, 2 and 10. | **DOCUMENTED CONCEPTUAL DEFAULTS — HARDWARE UNVERIFIED**. Keep explicit and user-overridable; expose assumption/provenance with result. |
| `src/MissionAnalysisView.tsx` | Initial altitude is raised to at least 120 km and initial eccentricity is constrained to [0,0.8] for form state. API error JSON parse failure falls back to an empty object. | **UI DEFAULT/CLAMP REVIEW REQUIRED**. Determine whether the minimum and eccentricity cap are intended input constraints or silently altered imported values. Error-body fallback is defensive but must preserve the HTTP failure. |
| `src/SatelliteTrackingView.tsx` | Selects first catalog item if requested selection is unavailable; station lookups and some optional view computations return null on failure; elevation is clamped to [0,90] for a radial display coordinate. | **MIXED**. Visual radial clamp is presentation-only. Catalog fallback can change selected object and needs explicit UI indication. Null-on-failure paths need review to ensure the underlying error is not lost. |
| `src/engineering.ts` direct exported APIs | Several models validate their own inputs; central `validateEngineeringInputs` is not a substitute for direct-call guards. | **OPEN DIRECT-CALL AUDIT**. Verify each exported calculation against invalid/non-finite input and document intentional non-throwing invalid-result conventions. |

## 3. Clamp, fallback and exception findings

| Location / expression | Classification | Required action |
|---|---|---|
| `App.tsx` bus width/height/depth `Math.max(0.01, Number(value))` | Silent user-input clamp | Remove coercion; add a UI regression proving invalid entered dimensions remain visible and verification fails. |
| `MissionAnalysisView.tsx` initial altitude `Math.max(120, initialAltitudeKm)` | Initial-state clamp | Confirm 120 km is a declared supported-domain lower bound; do not silently rewrite externally supplied values. |
| `MissionAnalysisView.tsx` initial eccentricity `Math.min(.8, Math.max(0, initialInitialEccentricity))` | Initial-state clamp | Correct source identifier in follow-up if needed; expose invalid imported value rather than rewriting it. Confirm whether 0.8 is a deliberate product bound. |
| `tracking.ts` `name || 'TLE Satellite'` | Display fallback | Acceptable only as a display label; retain source TLE identity separately. |
| `tracking.ts` detailed sampler catch | Per-sample failure capture | Acceptable because the detailed result records a failure row; verify wrapper behaviour does not discard these diagnostics. |
| `regionalCoverage.ts` dot-product / haversine clamps | Floating-point protection | Retain with numerical rationale and edge-case tests; not input coercion. |
| `engineering.ts` ADCS `Math.max(Ix,Iy,Iz)`, ground-error floor, thermal emissivity sensitivity cap | Model rule / sensitivity bound | Document model meaning and applicability; not to be confused with input validation. |
| `engineering.ts` EPS `Math.max(0,-batteryEndWh)` | Derived deficit metric | Retain only because negative battery energy remains separately reported and makes pass false. |
| `structural/beam.ts` optional solver defaults | Numerical solver defaults | Retain if included in result metadata or contract; test convergence sensitivity and upper iteration behaviour. |
| `ScientificCalculator.tsx` empty catch in M+ | Swallowed user-visible failure | Replace with explicit error state or document intentional no-op; add test. |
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

- [ ] `missionGeometry` — mission, payload, orbit and epoch validation; ensure no invalid nested value creates plausible geometry.
- [ ] `stagingMassClosure` — already requires explicit residual propellant; test aggregate mass overflow and stage ordering.
- [ ] `aggregateMassProperties` — test malformed tuple shapes, finite coordinates, physically admissible inertia tensor and aggregate overflow.
- [ ] `propulsionAnalysis` — invalid-result convention and zero-thrust/zero-propellant edge cases.
- [ ] `maneuverDeltaV` — before-orbit semi-major axis/eccentricity consistency and physically valid transfer domain.
- [ ] `adcsAnalysis` — verify finite inertia and all output finiteness; clearly label approximation.
- [ ] `powerAnalysis` — test all percentage boundaries, energy deficit and invalid orbit element combinations.
- [ ] `thermalAnalysis` — test emissivity/absorptivity bounds and output finite/positive heat balance.
- [ ] `communicationsAnalysis` — test station coordinates, frequency/bandwidth, noise, losses, C/N and epoch; identify any hidden default.
- [ ] `regionalMissionCoverage` — verify all time-step, duration, grid-spacing and polygon entry points reject invalid values.
- [ ] `sampleOrbitAtEpoch` / `sampleOrbit` — verify duration, cadence, zero-duration and resource-bound behaviour.
- [ ] `sampleSgp4Detailed` / `sampleSgp4` — verify duration/cadence, zero-duration, failure aggregation and resource bounds.
- [ ] `optimizeRectangularCantilever` — verify all sizing bounds, iteration cap and impossible feasibility ranges.
- [ ] `calculateRegionalCoveragePercent` — validate every grid sample, not only the top-level grid container, before using externally supplied grids.

## 6. Completion gates

Task 28 remains **IN PROGRESS** until:

1. Every public calculation and user-visible entry point is included in the inventory.
2. Every finding is classified as intentional/documented, corrected with a regression test, or blocked with an explicit reason.
3. The identified UI clamps and swallowed failures are either corrected or formally justified with visible diagnostics.
4. Direct-call tests cover every public calculation boundary.
5. A fresh CI run on this branch passes unit tests, typecheck, build and relevant Playwright browser acceptance.
6. The audit is reviewed against the exact commit tested by CI.

No claim of flight readiness, hardware validation, certification or production deployment is made by this inventory.
