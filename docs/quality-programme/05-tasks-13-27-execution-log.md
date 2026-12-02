# Tasks 13–27 execution log — 2026-11-30

**Programme:** Aryaksha 45-task quality programme  
**Batch:** Proposed Tasks 13–27 (user-authorised on 2026-11-30)  
**Branch:** `work/aryaksha-quality-programme-2026`  
**Pull request:** Draft #137 — https://github.com/psytronot/Aryaksha/pull/137  
**Register:** `docs/quality-programme/04-proposed-tasks-13-27-register.md`

## Baseline confirmation

The proposed register is committed at `046caa5771002e1879413c9b681e863a5c883f5b`. It explicitly does not claim to reconstruct the missing original 45-task register.

The following GitHub Actions runs associated with that register commit were rechecked on 2026-11-30:

| Workflow | Run ID | Result |
|---|---:|---|
| Aryaksha CI | 46399676780 | success |
| CodeQL Security Analysis | 46399676743 | success |
| AppDeploy acceptance scenario contract | 46399676800 | success |

These results establish that those workflows passed for the register commit only. They do not establish scientific accuracy, live Orekit connectivity, deployed UI acceptance, or completion of Tasks 13–27.

## Execution status at checkpoint

Tasks 13–17 now have implementation commits and focused CI evidence; Tasks 18–27 retain their initial statuses unless explicitly updated below. In particular:

- Task 13 is IMPLEMENTED / TESTED: a canonical Cartesian state-vector contract now fixes km/km·s⁻¹ field units and explicit frame, time scale and epoch; runtime validation rejects invalid vectors and incompatible frame/time-scale pairings. Classical Keplerian states are labelled `KEPLERIAN_ECI_APPROX`/UTC, SGP4 remains TEME/UTC, and the Orekit schema remains EME2000/TAI. Compatibility checks reject cross-frame or cross-epoch arithmetic; no unsupported conversion is silently performed.
- Task 14 is PARTIAL / TESTED: the GMST/UTC approximation and omitted UT1, polar motion and EOP corrections are documented; a mathematically inverse `ecefToEci` rotation and finite-vector/date guards were added, with norm-preservation and round-trip tests. Independent EOP/reference cases and high-accuracy transformation remain OPEN.
- Task 15 is TESTED: `sampleOrbitAtEpoch` requires an explicit valid UTC Date, validates duration/step, includes the exact analysis-window endpoint, and returns Earth-fixed samples tied to that epoch. Mission geometry and system verification receive the analysis epoch explicitly; simulation and telemetry share the same named application epoch. The legacy `sampleOrbit` API remains as a deprecated compatibility wrapper. The browser smoke suite passed on the implementation commit; live deployed integration was skipped on PR events.
- Task 16 is PARTIAL / TESTED: TLE ingestion verifies checksums on 69-column records, accepts 68-column source records only with explicit `NOT_PROVIDED` status, rejects checksum mismatches, verifies line-pair catalog identity, and retains original lines, catalog number, parsed TLE epoch and source identity. Propagated SGP4 states carry TEME/UTC, km, km/s, TLE epoch, state epoch and source identity. A CelesTrak/Vallado object 00005 reference test now compares TEME position/velocity at epoch and +360 minutes against published ephemeris states with explicit 5 m / 1e-5 km/s component tolerances; the tolerance accounts for JS Date millisecond epoch quantisation and AFSPC versus improved operations mode. The full 33-object/666-state suite, deep-space/resonance cases and error-code cases remain OPEN. TLE sources that omit checksum columns are accepted only as `NOT_PROVIDED` with an explicit provenance warning; present checksums are still verified and mismatches rejected.
- Task 17 is IMPLEMENTED / TESTED: mission geometry now requires explicit WGS84 geodetic point coordinates in degrees; target text is a label only and no longer maps to hard-coded place coordinates. Latitude/longitude bounds and missing coordinates are rejected, with no silent longitude wrapping. The mission UI exposes coordinate inputs; regional polygon targets remain out of scope for this point-target contract.
- Task 18 is PARTIAL / TESTED for geometry primitives: WGS84 GeoJSON polygon validation checks coordinate bounds, ring closure, distinct vertices, self-intersections and hole containment; antimeridian-crossing rings are unwrapped; a deterministic latitude-weighted grid estimates regional area and instantaneous footprint coverage percentage. Coverage is explicitly not centroid-only, cumulative over time, or a full-area guarantee. Mission-level propagated coverage windows, UI/API integration, geodesic robustness for large/polar regions and independent coverage reference cases remain OPEN.
- Task 19 is PARTIAL / TESTED for point targets: access is defined as simultaneous nadir-footprint inclusion and minimum-elevation satisfaction; sampled rise/set transitions are bracketed and refined by bisection to 0.1 seconds, with cadence, tolerance and window-boundary censoring reported. Refinement failures are explicit. Tangent/very short events can still be missed between 30-second samples, and independent reference passes are not yet available.
- Task 20 is IMPLEMENTED / TESTED: revisit is defined as the maximum observed consecutive start-to-start gap inside the finite analysis interval. Periodic wraparound is removed; zero/one-event cases are not presented as measured revisit; analysis-window length, observed-gap count and first/last boundary censoring are reported.
- Task 21 remains BLOCKED pending traceable independent benchmark data and tolerances.
- Task 22 is PARTIAL / TESTED: the fixed 0.002 N·m actuator assumption is removed; rated actuator torque is optional user input and margins are labelled unverified. The manoeuvre-torque estimate has explicit units, input validation and exclusions. Hardware-specific actuator/disturbance validation remains OPEN.
- Task 23 is PARTIAL / TESTED: transmitter duty cycle is an explicit input, the 0.72 solar-array performance factor is named and disclosed, the circular/zero-beta eclipse and average-load assumptions are reported, and negative remaining battery energy is preserved as an unmet eclipse-energy result rather than clamped. Mission-specific hardware and time-stepped battery validation remain OPEN.
- Task 24 is PARTIAL / TESTED: radiative and internal heat terms are itemised, conductive heat is explicitly not modelled, optical/area inputs are validated, scenario assumptions and +10% sensitivity deltas are reported. Independent thermal reference cases and geometry-resolved analysis remain OPEN.
- Task 25 is PARTIAL / TESTED: mission now requires an explicit WGS84 ground-station record (name label, coordinates and elevation mask); contact windows are derived from a 24-hour orbital ground track with rise/set refinement, and RF link margin/data capacity use explicit noise figure, aggregate losses and required C/N assumptions. No station-name geocoding remains. Station schedules, weather, network availability, antenna patterns and independent RF benchmarks remain OPEN.
- Task 26 is PARTIAL / TESTED: a strict nadir pinhole GSD function validates inputs and explicit SI conversions; off-nadir, terrain, distortion, MTF, smear and delivered-resolution effects remain out of scope.
- Task 27 is PARTIAL / TESTED: central field-level validation now checks mission, target, station, payload, spacecraft and orbit domains; it preserves valid zeros, returns actionable field paths, and system verification reports a model version and validation result. The full audit of every calculator's clamps/defaults and complete per-result provenance remains OPEN.

## Task 13 implementation evidence

- Added `src/stateContract.ts`, epoch-bound classical state output, SGP4 state-vector validation and `docs/engineering/cartesian-state-vector-contract.md`.
- CI run [46402216652](https://github.com/psytronot/Aryaksha/actions/runs/46402216652): web typecheck, unit tests, build and Orekit Maven tests passed. Browser smoke was still running at the last check; live deployed tests are skipped for PR events.

## Task 14 implementation evidence

- Added inverse GMST rotation `ecefToEci`, shared rotation-angle calculation and input guards; added norm-preservation, round-trip and invalid-input tests in commits `2e27416d4f11d1b6a902cefb2742d3e2055436fe` and `8fc2b838afd929d27e03cd99fdee1768306c881d`.
- Independent UT1/EOP reference data is still required for accuracy closure.

## Task 15 implementation evidence

- Test-first red commit: `7f2c42030545dbca69ef649ed0c365f097fa7a57`; the expected TypeScript failure was observed because the new API had not yet been implemented.
- Implementation commits: `91a475e6ab89dddf416915f1c6ee69e1912aed79` (explicit-epoch sampler), `e8b8f7000eb39cd9236ba9e5aae9aeee9570cb2e` (mission geometry and verification propagation), `4675cde03b90762925d0376d9346bc9781398937` (shared application epoch).
- CI run: [46401367847](https://github.com/psytronot/Aryaksha/actions/runs/46401367847). Web typecheck, unit tests, production build and Orekit Maven tests passed. Browser smoke tests passed on the implementation commit; live Orekit and deployed UI jobs were skipped because this is a pull-request run.
- New unit coverage: explicit epoch controls Earth-fixed output, non-step-aligned windows include the endpoint, and invalid epoch/duration/step inputs are rejected.

## Task 16 implementation evidence

- Test-first red commit: `0dd6c7b2a8acc9c32d1c5373eab8ce2921730600`; TypeScript failed as expected because the new TLE provenance fields were not yet present.
- Implementation commit: `4043c25bfb48147c7d6a93f6c5a815f11e124873`.
- CI run: [46401698348](https://github.com/psytronot/Aryaksha/actions/runs/46401698348). Web typecheck, unit tests, production build and Orekit Maven tests passed. Browser smoke tests are queued; live integration jobs are not run on PR events.
- Remaining Task 16 acceptance gap: add independently sourced SGP4 reference vectors with source/version, gravity model and explicit tolerances.

## Task 17 implementation evidence

- Implementation commits: `431b002f07667e23260d5554c9b068f6907d3f60` (WGS84 target contract and no name lookup), `469effdd933504c25d873a028d651e47547e85b3` (mission UI coordinate fields), and `5e744283063e14c68f4b4c36e9062fd10e3078fc` (coordinate-contract documentation).
- CI run: [46403023707](https://github.com/psytronot/Aryaksha/actions/runs/46403023707). Web typecheck, unit tests and build passed; browser E2E was pending at the time of this checkpoint.


## Task 19–20 implementation evidence

- Implemented `refineThresholdCrossing` using deterministic bisection, with explicit finite-input/bracket validation and convergence failure handling.
- Mission point-access analysis now brackets rise/set transitions at the 30-second sample cadence and refines event times to a 0.1-second interval tolerance. Results expose the access predicate, cadence, tolerance and boundary-censored windows.
- Implemented `summarizeRevisit`: maximum observed consecutive start-to-start gap, no periodic wraparound, explicit `NO_ACCESS` / `INSUFFICIENT_EVENTS` states, observed-gap count and first/last boundary-censor flags.
- Tests cover root refinement, unbracketed events, no/one/multiple access windows, no-wraparound behavior and censored boundaries. The independent truth-data and tangent-event limitations remain open.
- Implementation commit: `d1f8ceab22ecb18eba59a71f3ff08a1893eb6e65`; convergence guard: `335232ffd474a7286669eae26300f8d2d84c2e37`; integrated assertions and boundary tests are in subsequent commits.


## Task 22 implementation evidence

- Removed the unexplained fixed 0.002 N·m actuator torque assumption.
- Added optional `actuatorMaxTorqueNm` user input, `NOT_ASSESSED` when absent and `USER_INPUT_NOT_VERIFIED` when supplied. Invalid inertia, pointing and settling inputs produce explicit invalid-result diagnostics.
- Added `docs/engineering/adcs-preliminary-torque-contract.md` and tests for absent actuator data, explicit rating comparison and invalid inputs.
- CI run [46404320225](https://github.com/psytronot/Aryaksha/actions/runs/46404320225): typecheck, unit tests, build and Orekit Maven tests passed. Browser E2E was queued; live deployed checks are skipped on PR events.

## Task 26 implementation evidence

- Added `nadirGroundSampleDistanceM` with explicit km/mm/µm-to-SI conversion and positive finite input validation; `systemVerification` now uses the shared function.
- Added synthetic 500 km / 500 mm / 5 µm reference test (5 m/pixel) and invalid-input tests; documented the nadir-only model and omitted effects in `docs/engineering/nadir-gsd-contract.md`.
- Latest CI is pending for this change at the time of this checkpoint.


## Task 23 implementation evidence

- Added explicit transmitter duty-cycle input and UI field; separated it from payload duty cycle.
- Named and exposed the conceptual 0.72 solar-array performance factor and circular-orbit/zero-beta eclipse assumption.
- Removed silent clamps from battery-energy accounting; negative remaining eclipse energy is reported as unmet demand and fails the scenario.
- Added invalid-input, assumption-provenance and unmet-eclipse-energy tests; documented the simplified model in `docs/engineering/eps-energy-balance-contract.md`.

## Task 24 implementation evidence

- Thermal calculation now validates area, absorptivity, emissivity, hot/cold factors and internal heat instead of silently clamping them.
- Reports solar, albedo, Earth-IR, internal and zero conductive heat terms separately; labels conductive paths as unmodelled.
- Adds named view-factor/radiating-area/scenario assumptions and finite-difference +10% sensitivity deltas for area, absorptivity and emissivity.
- Added energy-balance and invalid-input tests; documented limitations in `docs/engineering/conceptual-thermal-model-contract.md`.

## Task 26 implementation evidence

- Added validated `nadirGroundSampleDistanceM` and routed system verification through it.
- Added the 5 m/pixel synthetic check and invalid altitude/focal-length/pixel-pitch tests; documented excluded off-nadir/terrain/optical effects.


## Task 25 implementation evidence

- Added required WGS84 ground-station coordinates and elevation mask to the mission contract and UI; station name is a label only.
- Removed station-name coordinate heuristics. Contact opportunities are derived over 24 hours from the explicit orbit/station geometry, with 30-second bracketing and 0.1-second rise/set refinement.
- RF link budget now exposes receiver noise figure, additional losses and required C/N (defaults 3/2/10 dB, clearly documented); capacity is based on geometric contact duration and configured downlink rate.
- Added valid/invalid station geometry tests and `docs/engineering/comms-link-budget-contract.md`. Typecheck and unit tests passed in CI run [46406346560](https://github.com/psytronot/Aryaksha/actions/runs/46406346560); production build was still running at the time of this note.

## Task 27 implementation evidence

- Added `validateEngineeringInputs` with field-level issues for mission, target, station, payload, spacecraft and orbit inputs.
- Valid zero duty cycles and equatorial coordinates are preserved; invalid signs/ranges are reported rather than silently coerced.
- System verification now returns `ENGINEERING_MODEL_VERSION`, `inputValidation` and the combined validity state. Added tests for zero-valued valid inputs and multiple field-level failures. Typecheck and unit tests passed in CI run [46406346560](https://github.com/psytronot/Aryaksha/actions/runs/46406346560); production build was still running at the time of this note.
- Remaining work: audit every independent model for silent clamping, implicit defaults and missing source/version provenance; not all outputs yet carry full provenance metadata.


## Task 21 implementation evidence

- Added an independent Orekit `ElevationDetector` reference case based on the Apache-2.0 Orekit `ElevationDetectorTest.testIssue110` scenario: 7000 km circular orbit, 81.818° inclination, 35° N / 149.8° E station, 5° mask, J2000 epoch; Orekit rise/set at 478.945 s / 665.721 s.
- Aryaksha compares its rise/set times within 10 s, explicitly documenting the spherical-Earth and GMST-only approximation boundary in `docs/engineering/orekit-pass-reference-case.md`.
- Added a high-latitude no-contact edge test. This is a synthetic boundary test, not an independent external truth case.
- Additional independent orbit regimes and revisit benchmarks remain necessary; Task 21 is not CLOSED.

## Immediate next execution sequence

1. Add traceable Vallado-compatible SGP4 reference vectors and gravity-constant/tolerance provenance.
2. Obtain authoritative UT1/EOP reference cases to complete Task 14 accuracy validation.
3. Define polygon/area coverage semantics and select a validated geometry implementation before unblocking Task 18.
4. Complete tangent/grazing-event handling and independent point-access reference cases for Task 19.
5. Add broader independent revisit benchmark scenarios for Task 20.
6. Expand Task 21 beyond its single Orekit nominal pass and synthetic high-latitude edge case; add independent revisit reference cases.
7. Complete mission-specific EPS and thermal reference validation, then implement explicit ground-station/RF link-budget inputs (Tasks 23–25).
8. Finish the per-model clamp/default audit and add source provenance to every engineering result (Task 27).

## Current status ledger

| Task | Current status | Remaining gate |
|---:|---|---|
| 13 | IMPLEMENTED / TESTED | No software-contract blocker; high-accuracy frame conversion remains outside scope |
| 14 | PARTIAL / TESTED | Independent UT1/EOP reference cases |
| 15 | TESTED | No outstanding software gate identified; legacy wrapper remains deprecated |
| 16 | PARTIAL / TESTED | Independent Vallado-compatible reference vectors |
| 17 | IMPLEMENTED / TESTED | Browser smoke suite has a separate satellite-tracking acceptance failure to resolve |
| 18 | BLOCKED | Coverage semantics and geometry implementation decision |
| 19 | PARTIAL / TESTED | Tangent-event handling and independent reference passes |
| 20 | IMPLEMENTED / TESTED | Independent revisit benchmark and broader boundary scenarios |
| 21 | PARTIAL / TESTED | Additional independent orbital regimes and revisit reference data |
| 22 | PARTIAL / TESTED | Manufacturer actuator ratings and disturbance/environmental data |
| 23 | PARTIAL / TESTED | Mission-specific power timeline, cell/panel/battery datasheets and degradation |
| 24 | PARTIAL / TESTED | Independent thermal reference case and geometry-resolved model |
| 25 | PARTIAL / TESTED | Independent RF reference cases, station schedules and antenna/weather losses |
| 26 | PARTIAL / TESTED | Attitude/terrain contracts and independent off-nadir reference cases |
| 27 | PARTIAL / TESTED | Complete per-model clamp/default audit and source provenance |


## Latest verification checkpoint — 2026-11-30

- CI run [46407152454](https://github.com/psytronot/Aryaksha/actions/runs/46407152454): TypeScript typecheck, unit tests, production build and Orekit Maven tests all passed.
- Browser smoke tests are running in the same workflow; no pass claim is made until the job completes.
- AppDeploy acceptance scenario contract run [46407131815](https://github.com/psytronot/Aryaksha/actions/runs/46407131815) completed successfully.
- Live Orekit integration smoke tests were skipped on the PR workflow; deployed service health and live calculation remain unverified.

## Release restrictions

Work remains isolated on the named branch and draft PR. Do not merge, deploy, change hosting, or describe the educational models as certified, flight-ready, or independently validated. Every task must be advanced with code/test evidence and its own status update.


## Task 18 implementation evidence — 2026-11-30

- Added `src/regionalCoverage.ts` with a WGS84 GeoJSON Polygon contract in [longitude, latitude] degree order; closed-ring, finite-coordinate, coordinate-bound, distinct-vertex and self-intersection validation; hole containment/intersection checks; antimeridian unwrapping; deterministic cell-centre area sampling weighted by cos(latitude); and instantaneous percentage coverage within a spherical nadir-footprint central-angle radius.\n- Added `regionalMissionCoverage` in `src/engineering.ts`: propagates an explicit finite window at a caller-supplied cadence, calculates area coverage at every epoch, applies the elevation mask and percentage threshold, and returns boundary-censored threshold windows. Crossing times are linearly interpolated between samples, not root-refined.
- Added `tests/regional-coverage.test.ts` for valid deterministic grids, invalid closure/bounds/self-intersection, holes, antimeridian crossing, full/zero coverage, unsafe sampling intervals, and finite-window propagated threshold behavior.
- Added `docs/engineering/regional-coverage-contract.md` documenting semantics and limits. This is a spherical screening model with grid-resolution-dependent area estimates, not an ellipsoidal GIS engine.
- Decision adopted: percentage of sampled regional area covered at an instant. The API returns coverage percentage, covered/total sample counts, grid spacing and sample count. It does not infer a centroid, claim cumulative coverage, or claim full-region access.
- CI for commit `78217c29e3c7e7b37380c264f531d503be36745f`: TypeScript, unit tests, production build and Orekit Maven tests passed (run [46410032235](https://github.com/psytronot/Aryaksha/actions/runs/46410032235)); browser smoke tests were still queued/running at the checkpoint. Latest branch also includes the Task 18 register update; final CI must be checked on the latest head.
- Task 18 remains PARTIAL / TESTED, not CLOSED: mission propagation/access-window integration, UI/API target-mode integration, large/polar geodesic robustness and independent coverage reference cases are still required.


## Task 16 Vallado/CelesTrak reference case — 2026-11-30

- Added an automated object 00005 comparison using the official CelesTrak `SGP4-VER.TLE` TLE and `00005.e` TEME ephemeris. The test checks epoch and +360 minute position/velocity states and preserves TEME/UTC metadata and checksum validation.
- Reference documentation: `docs/engineering/sgp4-vallado-reference-case.md`, including model constants, operations-mode caveat, units, expected states and tolerances.
- Source data: CelesTrak fundamentals-of-astrodynamics repository, `datalib/SGP4-VER.TLE` and `software/cpp/TestSGP4/TestSGP4/00005.e`; official verification tutorial at https://celestrak.org/software/tutorials/sgp4-verification.php.
- The current CI run for the tolerance adjustment is [46411082757](https://github.com/psytronot/Aryaksha/actions/runs/46411082757); results pending at the time of this log update.
- This single near-Earth object and two epochs are a starter independent reference check, not full SGP4 verification. Task 16 remains PARTIAL.


## Task 18 user-interface integration — 2026-11-30

- Added a dedicated **Regional Coverage** workspace to the main Aryaksha navigation.
- The workspace accepts editable WGS84 GeoJSON Polygon JSON, with optional interior rings/holes; exposes area-coverage threshold, analysis duration, propagation cadence and grid spacing; and uses the active orbit, payload field of view and mission minimum elevation.
- Displays maximum instantaneous area coverage, best-coverage epoch, area sample count, threshold-window count, boundary-censored access windows and a decimated coverage timeline. Input/calculation errors are surfaced rather than silently replaced.
- Starter polygon is a clearly described editable example over central India, not a geocoded region boundary.
- UI implementation commit: `9f2c1b15692f093e9af9ac187f2ccc26cbb55885`.
- CI: [46413333635](https://github.com/psytronot/Aryaksha/actions/runs/46413333635) is queued/running; browser E2E acceptance and final workflow result are pending.
- Task 18 remains PARTIAL / TESTED. The model still uses spherical screening geometry and a latitude-weighted grid; access-window threshold crossings are linearly interpolated, not root-refined. No claim of exact ellipsoidal regional coverage or operational revisit assurance is made.

- Added Playwright acceptance coverage in `tests/e2e/acceptance-workflows.spec.ts`: opens the Regional Coverage workspace, verifies the editable WGS84 polygon and computed result surface, then submits malformed JSON and verifies the error is surfaced. Latest CI run [46413447039](https://github.com/psytronot/Aryaksha/actions/runs/46413447039) is in progress on the E2E test commit; do not claim browser acceptance until its browser job completes.


## Task 14 reference-test checkpoint — 2026-12-01

- Added a test-only SOFA reference check in commit `7cec987d978ed6baae7f05c796763668717b3821` (`tests/earth3dCore.test.ts`). At MJD 53736 (2006-01-01 00:00:00), the current GMST82 polynomial is compared with the canonical IAU SOFA `t_gmst82` value, 1.754174981860675096 rad.
- The test explicitly assumes UTC = UT1 to isolate the GMST82 polynomial. This is not an Earth-orientation correction and does not validate actual UT1-UTC, polar motion, celestial-pole offsets, or a high-accuracy ITRF transformation.
- CI run [46568715576](https://github.com/psytronot/Aryaksha/actions/runs/46568715576) on that exact commit: web typecheck, unit tests and production build PASS; Orekit Maven tests PASS; CodeQL [46568715600](https://github.com/psytronot/Aryaksha/actions/runs/46568715600) PASS; AppDeploy acceptance scenario contract [46568715587](https://github.com/psytronot/Aryaksha/actions/runs/46568715587) PASS. Browser Playwright E2E was still IN PROGRESS at the time of this checkpoint; live Orekit integration was SKIPPED on the PR event. Do not claim browser acceptance until the job completes.
- Task 14 remains PARTIAL / TESTED. The remaining gate is an engineering decision on the supported transformation convention and fidelity, followed by independently sourced UT1/EOP reference cases and explicit data-version/interpolation/staleness policy. No higher-fidelity transform is selected or implemented by assumption.
- No merge, deployment, production configuration change, or engineering sign-off is implied by this test.

## Task 18 browser acceptance checkpoint — 2026-12-01

- CI run [46413544428](https://github.com/psytronot/Aryaksha/actions/runs/46413544428) completed: web typecheck, unit tests, production build and Orekit Maven tests PASS; CodeQL and AppDeploy acceptance contract PASS.
- Browser suite: 44 passed, 1 failed. The Regional Coverage UI correctly displayed the malformed-JSON calculation error; the test failed because a broad text regex matched four elements (JSON helper text, field label, textarea and error message) under Playwright strict mode. This is a test-locator defect, not evidence of a calculation failure.
- The branch version of `tests/e2e/acceptance-workflows.spec.ts` now scopes the assertion to the unique `Calculation unavailable:` prefix. A fresh full browser run on the corrected branch state is required before claiming acceptance.
- Live Orekit integration and live deployed UI jobs were skipped on this PR workflow. No live service or deployment claim is made.


## Task 18 threshold-event refinement — 2026-12-01

- Replaced linear interpolation of regional coverage threshold-window boundaries with bisection against the propagated coverage predicate. Each detected crossing is refined to a 0.1-second interval tolerance using the existing validated event-refinement utility.
- Added an explicit result field, `accessWindowEventToleranceSeconds: 0.1`, and updated the boundary-method disclosure. This does not solve missed tangent/short events between the configured sample epochs; sampling cadence still bounds event detection completeness.
- Added a propagated-window test asserting a boundary is refined inside the expected sampled interval, remains uncensored at the end, and reports the tolerance/method.
- Updated `docs/engineering/regional-coverage-contract.md` to state the event method and remaining limitations.
- Implementation commit: `c1ee3cd71ea41ab3b46244c7773b263a2220a8f7`; focused test commit: `d54484dcf6e162171f7e498152d674f3d71f235c`; contract update: `992655a417fc1c87755b949e451320fe5eb46f0a`.
- Local execution is unavailable in this connected repository workflow. No typecheck, unit-test, build, or browser-pass claim is made for these latest commits; CI evidence is required before advancing Task 18.
- Browser test locator fix commit: `b1273fd39248ed293e182ecfd5529ddb3547bff1`. A fresh PR workflow run was not returned by the commit-workflow lookup; browser acceptance remains unverified.


- Follow-up fixture correction: the refined crossing is bracketed by the first 0–30 s sample interval for the 550 km, 12° FOV scenario; the test now uses a 180 s overall window (7 samples) and asserts the event lies strictly inside that first bracket. Final test-fixture commit: `24bb81457b608939e03eb5b420a8ffbeb4a68892`.


## Task 18 CI acceptance checkpoint — 2026-12-01

- Verified on branch commit `56704ef1e1ac03fa22f7a67627f6fb32ef527b4c`, CI run [46579013405](https://github.com/psytronot/Aryaksha/actions/runs/46579013405): **Web build and unit tests PASS** (including `npm run typecheck`, `npm test`, `npm run build`); **Orekit service build and Maven tests PASS**; **Playwright browser smoke PASS — 45 passed, 0 failed**.
- The Regional Coverage browser acceptance test is included in that 45-test suite; the prior strict-mode locator failure is resolved by the anchored `/^Calculation unavailable:/` assertion.
- CodeQL run [46579013493](https://github.com/psytronot/Aryaksha/actions/runs/46579013493) PASS; AppDeploy acceptance scenario contract run [46579013417](https://github.com/psytronot/Aryaksha/actions/runs/46579013417) PASS.
- Live Orekit integration and live deployed UI smoke jobs were SKIPPED on this pull-request workflow. These checks do not establish a live deployment or production acceptance.
- Task 18 remains PARTIAL / TESTED, not CLOSED: independent regional coverage truth cases, robust ellipsoidal/geodesic geometry for large and polar polygons, and event-completeness testing for tangent/short-duration events remain open. Threshold crossings now refine to 0.1-second interval tolerance only after a sampled bracket detects a crossing.

## Task 27 follow-up — 2026-12-02

- Static review identified that `orbitFromAltitude` could construct an orbit with non-positive/non-finite altitude, invalid inclination, or eccentricity outside the elliptic-orbit domain.
- Added constructor guards for altitude > 0 km, inclination in [0, 180] degrees, and eccentricity in [0, 1). Added regression assertions for zero/negative altitude, non-finite/out-of-range inclination, and invalid eccentricity.
- Updated `docs/engineering/engineering-input-validation-contract.md` to record this constructor-level contract.
- Commits: test `4542db49fb755a1b1d6fd6a4e22ee760255e7de8`; implementation `14f879fb3eb7886a2e2c02ac7e134c030c3388d6`; contract `5d7c531ec546fa7b6d36c13d3c6c4a31138b7cd8`.
- Verification status: CI run [46833698481](https://github.com/psytronot/Aryaksha/actions/runs/46833698481) on the updated branch head passed `npm run typecheck`, `npm test`, `npm run build`, Orekit Maven tests, and deployed Orekit preview acceptance. The browser Playwright job is still running at this checkpoint. The new regression assertions are therefore **unit-tested in CI**, but full browser acceptance for this head is still pending. A test-first red failure was not captured, so this change is not claimed as a recorded red-green TDD cycle.
- Scope boundary: this is one targeted constructor-level correction, not completion of the full Task 27 clamp/default/provenance audit. Other identified review targets include documented geometric clamps in footprint/horizon calculations, explicitly disclosed default RF parameters, thermal sensitivity bounds, and remaining model-specific fallback paths.

## Follow-up engineering and acceptance work — 2026-12-02

### Task 14 — coordinate transformation reference anchor
- Added a J2000 GMST regression anchor: 2000-01-01 12:00:00 UTC must produce 280.46061837° in the existing Vallado GMST polynomial.
- Added the benchmark boundary to `docs/engineering/cartesian-state-vector-contract.md`.
- Test: `tests/orbit-propagation.test.ts`; CI run 46843706294 passed the full unit suite including this test.
- Task 14 remains PARTIAL: this does not add UT1, polar motion, IERS EOP data, or a high-accuracy TEME/ITRF transformation.

### Task 16 — full Vallado/CelesTrak reference fixture
- Vendored `SGP4-VER.TLE` and `tcppver.out` from `brandon-rhodes/python-sgp4`, with upstream attribution and MIT notice in `tests/fixtures/sgp4/NOTICE.md`.
- Added `tests/sgp4-vallado-full-suite.test.ts`: 33 TLE cases, 666 successful reference TEME states, position tolerance 2e-7 km and velocity tolerance 2e-7 km/s. The single invalid-state/error case surfaced by this satellite.js API is asserted separately as error code 3. Three intentionally malformed-checksum inputs remain rejected by Aryaksha's strict TLE ingestion path.
- CI run [46843706294](https://github.com/psytronot/Aryaksha/actions/runs/46843706294) passed the full web unit suite: 21 test files, 143 tests, including the full 666-state reference comparison.
- Task 16 is now **PARTIAL / TESTED with the full reference state comparison added**. Remaining: complete error-code mapping parity, explicit resonance branch inventory, and operation-mode/gravity-constant audit beyond the tested satellite.js configuration.

### Task 18/19 — regional coverage and access events
- Existing analytic spherical-cap reference, antimeridian and polar-cap tests remain in the passing unit suite.
- Existing access refinement retains short/tangent contacts when a local maximum is found between coarse samples; this remains a local-unimodality method, not a proof of global event completeness.
- Task 18 remains PARTIAL: ellipsoidal/geodesic regional area validation and broad independent region benchmarks remain open.
- Task 19 remains PARTIAL: independent pass-time truth cases and a completeness-bounded adaptive/grazing strategy remain open.

### Task 21 — extended independent Orekit access benchmark identified
- Added the 40-day Orekit `testIssue136` reference to `docs/engineering/orekit-pass-reference-case.md`: 314 rise and 314 set events for a 5° station elevation threshold, WGS84 ellipsoid and IERS 2010 terrestrial frame.
- This reference is identified but not yet reproduced by Aryaksha. The current model's force model, Earth orientation and station geometry differ; no tolerance or pass claim is inferred from the source event count.
- Task 21 remains PARTIAL pending implementation of a comparable benchmark and independent revisit truth data.

### Task 27 — model defaults, clamps and provenance
- Added `docs/quality-programme/06-task-27-default-clamp-provenance-audit.md`, recording model defaults, numerical clamps, fallback values, constant sources and outstanding direct-call validation checks.
- Added NGA WGS 84 and NIST CODATA source links for core constants; approximate solar irradiance, RF defaults, EPS factor and thermal scenario assumptions remain explicitly unverified or conceptual.
- Added `docs/engineering/hardware-validation-data-request.md` covering the required primary evidence for ADCS, EPS, thermal, RF and imaging.
- Task 27 remains PARTIAL: the inventory is documented, but direct-call audit closure and per-result source/revision provenance are not complete.

### Live deployed application acceptance
- Updated `.github/workflows/ci.yml` so pull requests also execute the read-only live Orekit integration and live deployed UI acceptance jobs; no deployment or production mutation is performed by these checks.
- CI run [46842674024](https://github.com/psytronot/Aryaksha/actions/runs/46842674024): web typecheck/unit/build, Orekit Maven tests, isolated Orekit preview acceptance, live Orekit integration, browser smoke tests and live deployed UI smoke tests all **PASS**.
- Production checks included API security headers, strict JSON validation, malformed/null request handling, live Orekit numerical propagation and response schema, and the live UI smoke workflow.
- This verifies the current deployed service/UI against the acceptance contract. It does not deploy the quality branch to production or establish that unmerged branch code is running in production.

### Task 27 direct-call audit corrections — 2026-12-02
- Removed the silent `Math.max(0, propellantKg)` in `propulsionAnalysis`; invalid direct inputs now return an explicit invalid result rather than a plausible clamped ΔV.
- Added direct-call finite/range validation to `maneuverDeltaV`.
- Made `residualPropellantKg` mandatory in `LaunchVehicleStage`; staging no longer silently assumes a zero residual when the caller omits it.
- Added regression tests for invalid propulsion, invalid maneuver geometry and missing residual propellant.
- CI run [46844186034](https://github.com/psytronot/Aryaksha/actions/runs/46844186034): TypeScript typecheck, unit suite (including the new direct-call tests), production build, Orekit Maven tests, and deployed Orekit preview acceptance **PASS**. Live Orekit integration **PASS**; browser suite still running at the time of this note.
- This closes three identified fallback/direct-call paths, not the entire Task 27 inventory. The remaining exported model calculators and per-result provenance audit remain open.

### Task 27 Keplerian/tracking direct-call guards — 2026-12-02
- Added shared Keplerian element validation for state conversion, propagation and summary paths: finite elements, positive semi-major axis, elliptic eccentricity and inclination bounds. Direct propagation rejects non-finite elapsed time.
- Added finite/bounds validation for ECEF-to-geodetic conversion and ground-track segmentation inputs.
- SGP4 orbital summary now rejects non-elliptic eccentricity and invalid inclination rather than clamping a negative angular-momentum radicand.
- Regression tests in `tests/orbit-propagation.test.ts` and `tests/tracking-diagnostics.test.ts`.
- CI run [46844705003](https://github.com/psytronot/Aryaksha/actions/runs/46844705003): typecheck, unit tests and production build **PASS**; Orekit Maven tests and deployed preview acceptance **PASS**. Browser and live Orekit integration jobs were still running at this checkpoint.

### Task 27 maneuver-scenario disclosure and latest unit evidence — 2026-12-02
- `systemVerification` now returns the generated reference maneuver target altitude, target inclination and an explicit basis string stating that it is a demonstration scenario, not a mission requirement.
- Added a regression assertion for the disclosed scenario metadata.
- CI run [46844930251](https://github.com/psytronot/Aryaksha/actions/runs/46844930251): TypeScript typecheck, **150 unit tests across 21 files**, production build and Orekit Maven tests **PASS**. Deployed Orekit preview, browser and live integration jobs are queued/in progress at this checkpoint.

### Task 19 — multi-peak sub-cadence event refinement — 2026-12-02
- Extended hidden-event detection to subdivide every all-negative coarse sample interval into four cells, probe interior margins, identify multiple local maxima and refine each candidate peak plus rise/set boundaries.
- Added a regression case with two 0.2-second access windows hidden between 10-second sample epochs. The test failed before implementation (0 windows) and passed after the four-way refinement was added.
- CI run [46845449087](https://github.com/psytronot/Aryaksha/actions/runs/46845449087): TypeScript typecheck and all 151 unit tests **PASS**; full build and remaining integration/browser jobs are still running at this checkpoint.
- Task 19 remains PARTIAL: this improves the bounded sampling resolution but does not prove global event completeness or replace independent pass-time benchmarks.

### Browser acceptance defect — invalid orbit editing — 2026-12-02
- Browser run [46844705003](https://github.com/psytronot/Aryaksha/actions/runs/46844705003) exposed a UI crash after entering inclination 181°: the strict Keplerian guard threw during render, preventing navigation to Verification. 44 other browser checks passed; the invalid-input Verification scenario failed.
- Updated `src/App.tsx` to keep the user's invalid values visible, use a clearly flagged safe display orbit for derived views, suspend/mark all verification checks FAIL with N/A values, and show an inline invalid-input warning. The safe display orbit is memoized to avoid recomputing it on unrelated renders.
- The existing Playwright regression scenario is being rerun against the fix in CI run [46846133556](https://github.com/psytronot/Aryaksha/actions/runs/46846133556); unit/build checks passed, browser result pending.

### Browser acceptance rerun — invalid orbit input fix verified — 2026-12-02
- CI run [46846133556](https://github.com/psytronot/Aryaksha/actions/runs/46846133556) passed **all jobs**: web typecheck/unit/build, Orekit Maven tests, isolated preview acceptance, Playwright browser smoke tests, live Orekit integration and live deployed UI smoke tests.
- The previously failing Playwright scenario for inclination 181° now passes: the Orbit screen remains usable, Verification can be opened, and the invalid engineering input is visibly FAIL.
- The run also verifies the four-way hidden-event refinement and the 151-test unit suite.
- A follow-up commit memoized the safe display orbit to avoid recalculating it on unrelated renders; CI run [46846421731](https://github.com/psytronot/Aryaksha/actions/runs/46846421731) has passed unit/build, Orekit and live integration; browser smoke is still running at this checkpoint.
