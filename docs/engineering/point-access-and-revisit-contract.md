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

**Hidden-event refinement:** In addition to the original three-sample local-maximum search, each all-negative coarse interval is now subdivided into four cells and its interior local maxima are refined with golden-section maximisation and bisection. This detects multiple narrow windows separated by a sampled negative valley inside one coarse interval. A regression test uses two 0.2-second windows hidden inside 10-second sample intervals.

**Known limitation:** Four-way subdivision is a bounded sampling improvement, not a mathematical completeness proof. Events narrower than the subdivision spacing, multiple extrema between subdivision points, and pathological non-unimodal peaks can still be missed. The 40-day Orekit `testIssue136` reference has been identified but not yet reproduced by Aryaksha. No independent published pass dataset has established accuracy across representative orbital regimes.

## Revisit metric

The reported metric is the **maximum observed start-to-start interval between consecutive access windows inside the finite analysis interval**.

- No wraparound gap is added between the last and first events.
- The first and last interval boundaries are not treated as periodic continuation.
- Zero windows returns `NO_ACCESS` and infinite revisit.
- One window returns `INSUFFICIENT_EVENTS` and infinite revisit; one event does not establish a revisit period.
- Two or more windows return `MEASURED`, the maximum observed consecutive start-to-start gap, and the count of observed gaps.
- First/last boundary censoring is reported separately.

This finite-window statistic is not a long-term periodic revisit guarantee. A longer analysis interval or independent mission benchmark is needed for mission-level revisit claims.
