# Tasks 29–37 execution status

**Snapshot:** 2026-12-02  
**Branch:** `work/aryaksha-quality-programme-2026`  
**Pull request:** [#137 — draft](https://github.com/psytronot/Aryaksha/pull/137)

This is the execution record for the proposed Tasks 28–37 continuation. It is not a reconstruction of the missing original 45-task register.

## Current disposition

| Task | Disposition | Evidence and remaining gate |
|---:|---|---|
| 28 | **CLOSED — software-audit scope** | Model-entrypoint/default/clamp audit and 169-test source baseline. Closure evidence is in [Task 28 audit](08-task-28-model-entrypoint-inventory.md). |
| 29 | **CLOSED — TEME-to-ITRF position scope only** | IERS EOP interpolation, UT1-driven GMST and polar-motion correction; three Orekit 13.1.9 reference vectors pass a 1 m gate, with maximum residual about 0.567 m. This is not a full IAU 2006/2000A transformation and has no validated velocity transform. See [Earth-orientation contract](../engineering/earth-orientation-transform-contract.md). |
| 30 | **PARTIAL** | Vallado/CelesTrak near-Earth, deep-space and moderate-drag reference cases remain. Improved-mode and WGS-72 gravity-model provenance are now explicit. Real invalid-eccentricity, non-positive-mean-motion and decayed-satellite propagation errors (codes 1, 2 and 6) are tested; descriptions for codes 1–6 are tested. Propagation-time fixtures for codes 3–5, full deep-space resonance audit and AFSPC-mode support decision remain. See [SGP4 verification](../engineering/sgp4-verification.md). |
| 31 | **OPEN — cross-engine mismatch** | Orekit 13.1.9 reproduces 314 rise and 314 set events over 40 days. The local benchmark fixture's angle mapping/rounding was corrected and its initial Cartesian state now matches Orekit to sub-millimetre position and better than 1e-8 km/s velocity. Aryaksha's local J2-secular path reports 307 access windows: 7 fewer than the reference. Only 10/314 rise epochs match within 60 s; median nearest-rise offset is 1,250.733 s and maximum is 5,487.888 s. State comparisons show 6.541 km position residual at +600 s and 1,371.887 km at +1 day, confirming that the local secular-J2 model is not an Eckstein–Hechler osculating-state equivalent. Task 31 remains open pending a higher-fidelity local propagator or an Orekit-backed access endpoint, followed by separate frame and topocentric geometry validation. See [Issue 136 benchmark](../engineering/orekit-issue136-benchmark.md). |
| 32 | **CLOSED — finite-window metric scope** | All 314 Orekit rise epochs are pinned; 313 observed start-to-start gaps produce a maximum of 40,156.3124 s, with no wraparound. An analytical 15:1 repeat-ground-track schedule independently exercises the metric. A second propagated orbit regime remains desirable. See [revisit validation](../engineering/revisit-metric-validation.md). |
| 33 | **PARTIAL — expanded convergence fixtures** | GeographicLib WGS84 geodesic area/perimeter, ellipsoidal cell weights, antimeridian/polar/hole/concave references and grid-convergence regressions are implemented. New measured fixtures: antimeridian 0.25° residual about 0.0102%; concave 1° residual about 4.86% improving to about 0.843% at 0.1°; centred-hole 0.25° residual about 0.0109%. Boundary cells are still classified by centre point; polar-cap convergence, broader topology and coverage-percentage convergence remain. See [regional geodesy](../engineering/regional-coverage-geodesy.md). |
| 34 | **PARTIAL** | Curvature/near-threshold adaptive subdivision (maximum depth 4), golden-section peak refinement and bisection are implemented. Tests cover two narrow hidden windows, an off-grid asymmetric peak and a tangent grazing contact. The method is bounded, not mathematically complete; independent grazing-event truth and broader completeness limits remain. See [point-access contract](../engineering/point-access-and-revisit-contract.md). |
| 35 | **CLOSED — software-contract scope only** | Versioned hardware baseline schema, traceable evidence validator, unit/mode/conflict/freshness checks and deterministic SHA-256 snapshots exist. No real spacecraft baseline has been populated. See [hardware evidence contract](../engineering/hardware-evidence-baseline-contract.md). |
| 36 | **BLOCKED — hardware data required** | ADCS/EPS verification requires selected part numbers, torque/momentum/power limits, inertia tensor, disturbance budget, solar-array and battery data, time-tagged loads and mission conditions. |
| 37 | **BLOCKED — hardware data required** | Thermal/comms/imaging verification requires material and component thermal data, radio/antenna/ground-station specifications, optical/detector specifications, operating envelopes and mission conditions. |

## Changes made in this continuation

- SGP4 tracking and propagated-state provenance now explicitly records `gravityModel: WGS72`, in addition to the improved operation mode and near-Earth/deep-space regime.
- SGP4 propagation now checks the post-call engine error code and refuses to return a state for a non-zero error. A real code-1 invalid-eccentricity case is covered.
- Regional coverage now has an offset-boundary grid-resolution regression against its exact WGS84 geodesic area.
- Access-event documentation now reflects the implemented curvature-triggered subdivision and its bounded limitations.

## Verification evidence

- Commit `69033da2cce38be9cb461f553da0f89bf619d999`: SGP4 provenance/error-path changes plus documentation.
- Commit `af94933da851cc934569b2a6c4e44edb0d705499`: regional grid-convergence regression.
- Commit `0c7434596795c61018b32e171b6141e6c225c0e5`: adds real SGP4 propagation error coverage for codes 1, 2 and 6.
- Commit `d030905e9e0f9abfba5c40628d697e07faba9311`: adds an Orekit initial-state reference check and corrected the Issue136 angle mapping.
- Commit `7d945bb8ac7e99b13d97f232c5302c0e4084ae46`: records the corrected 307-window local result and event-time residual diagnostics.
- Commit `e74cabdc8373af8733815ece2e36348a773577c6`: adds local +600 s and +1 day state diagnostics.
- Orekit state vectors were captured in CI run [46868619396](https://github.com/psytronot/Aryaksha/actions/runs/46868619396); web tests passed in [46868645121](https://github.com/psytronot/Aryaksha/actions/runs/46868645121).
- GitHub Actions run [46868313984](https://github.com/psytronot/Aryaksha/actions/runs/46868313984): web typecheck/build and **199 unit tests passed**; the Orekit service job was still running at the time of this snapshot.
- AppDeploy acceptance for the latest documented status commit passed: [run 46866324260](https://github.com/psytronot/Aryaksha/actions/runs/46866324260).
- CodeQL and browser smoke checks for the final documentation head are not claimed complete here; verify the latest run before release.

## Release boundary

All changes remain on the isolated development branch and draft PR #137. No merge, production deployment or production configuration change has been made. Aryaksha remains an educational engineering workbench, not flight-certified or design-release software.


## Task 33 topology follow-up — 2026-12-02

- Added `tests/regional-coverage-topology.test.ts` with regressions for a hole crossing the outer boundary, overlapping holes, nested holes, and an antimeridian-crossing outer polygon with an antimeridian-crossing hole.
- The antimeridian fixture checks that sampled cell centres inside the hole are excluded and that GeographicLib hole area is subtracted from the outer area.
- Task 33 remains **PARTIAL**. These are topology regressions, not evidence that centre-cell boundary sampling or coverage-percentage convergence is solved.
- The new test file has been committed on the isolated branch; CI verification is pending.


## Task 33 coverage-percentage follow-up — 2026-12-02

- Added `tests/regional-coverage-convergence.test.ts` to measure area-weighted footprint coverage at 0.1°, 0.05° and 0.025° spacing for a deterministic square-region fixture.
- The test checks that the 0.05° result is closer to the 0.025° fine-grid comparison than the 0.1° result, within a 0.7 percentage-point tolerance.
- This is a fixture-specific refinement regression, not an independent continuous-area truth solution or a universal convergence guarantee.
- Task 33 remains **PARTIAL** pending polar-cap grid convergence, broader topology truth cases, and a more independent continuous-area coverage benchmark.


## Task 33 polar-cap follow-up — 2026-12-02

- Added a north-polar area-grid refinement regression comparing 1° and 0.25° spacing against the polygon's exact WGS84 geodesic area.
- Acceptance is fixture-specific: both residuals below 0.2%, with the refined grid improving on the coarse grid.
- Combined with the coverage-percentage refinement fixture and hole-topology tests, this expands Task 33 evidence. Task 33 remains **PARTIAL** pending broader independent topology truth data and a continuous-area coverage benchmark.


## Task 34 event-guardrail follow-up — 2026-12-02

- Added `tests/access-event-completeness.test.ts` for invalid event sample epochs/margins, duplicate or descending epochs, non-finite evaluator outputs, invalid event tolerances and exact threshold bracket endpoints.
- These checks strengthen the event detector's input contract; they do not establish global event completeness or independent pass-time accuracy.
- Task 34 remains **PARTIAL** pending stronger completeness bounds and independent grazing/pass-event truth cases.
