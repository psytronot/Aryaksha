# Point access-event and finite-window revisit contract

**Status:** Point-target event refinement and finite-window revisit semantics are implemented and unit-tested. Independent access/revisit truth data and tangent-event coverage remain open.

## Point-access predicate

For a point target with explicit WGS84 latitude/longitude, a sample is accessible when both conditions are true:

1. The target central angle from the sub-satellite point is no greater than the nadir footprint central angle derived from the payload field of view.
2. The approximate target elevation angle meets or exceeds the mission minimum elevation.

This is a nadir point-target predicate. It is not an area-coverage or sensor-attitude/steering model.

## Event detection

- The 48-hour analysis interval is sampled at 30-second cadence.
- A rise/set event is bracketed when adjacent samples change the access predicate.
- The crossing is refined with deterministic bisection to a 0.1-second interval tolerance.
- Windows touching the analysis interval boundaries are marked as censored.
- Each result reports the predicate description, cadence, event tolerance and access windows.

**Hidden-event refinement:** In addition to the original three-sample local-maximum search, all-negative coarse intervals use bounded midpoint subdivision triggered by curvature and near-threshold margin. Current settings are maximum subdivision depth 4, curvature tolerance 0.02 and near-threshold margin 0.05. Interior local maxima are refined with golden-section maximisation and bisection. Regression cases cover two 0.2-second windows hidden inside 10-second sample intervals, an off-grid narrow asymmetric peak and a tangent grazing contact.

**Known limitation:** Curvature-triggered subdivision is bounded (maximum depth 4), not a mathematical completeness proof. Events narrower than the final subdivision spacing, multiple extrema between subdivision points, and pathological non-unimodal peaks can still be missed. The 40-day Orekit `testIssue136` reference has been reproduced by the Orekit oracle at 314 rises / 314 sets, but Aryaksha's local J2-secular path currently reports 307 access windows (307 rising and 307 setting events), seven fewer than the Orekit reference. The event-time residuals are also material: only 10 of 314 Orekit rise epochs match within 60 seconds; median nearest-rise offset is 1,250.733 seconds and maximum offset is 5,487.888 seconds. The cross-engine mismatch is unresolved. No independent published pass dataset has established local-model accuracy across representative orbital regimes.

## Revisit metric

The reported metric is the **maximum observed start-to-start interval between consecutive access windows inside the finite analysis interval**.

- No wraparound gap is added between the last and first events.
- The first and last interval boundaries are not treated as periodic continuation.
- Zero windows returns `NO_ACCESS` and infinite revisit.
- One window returns `INSUFFICIENT_EVENTS` and infinite revisit; one event does not establish a revisit period.
- Two or more windows return `MEASURED`, the maximum observed consecutive start-to-start gap, and the count of observed gaps.
- First/last boundary censoring is reported separately.

This finite-window statistic is not a long-term periodic revisit guarantee. A longer analysis interval or independent mission benchmark is needed for mission-level revisit claims.


## Event input and numerical guardrails — 2026-12-02

A separate regression module now checks that hidden-event detection rejects non-finite sample epochs/margins, duplicate or descending sample epochs, non-finite evaluator results and invalid event tolerances. It also checks that exact zero-valued bracket endpoints are returned without unnecessary bisection.

These are input-contract and numerical-safety checks. They do not prove event completeness between sample epochs, remove the bounded-subdivision limitation, or resolve the 307-versus-314 cross-engine access mismatch.
