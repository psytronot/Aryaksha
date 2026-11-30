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

**Known limitation:** A grazing/tangent access event or a very short access interval that begins and ends between two 30-second samples can be missed. No independent published pass dataset has yet established accuracy for representative orbital regimes. Do not claim complete event-detection closure until adaptive/tangent handling and independent benchmarks are added.

## Revisit metric

The reported metric is the **maximum observed start-to-start interval between consecutive access windows inside the finite analysis interval**.

- No wraparound gap is added between the last and first events.
- The first and last interval boundaries are not treated as periodic continuation.
- Zero windows returns `NO_ACCESS` and infinite revisit.
- One window returns `INSUFFICIENT_EVENTS` and infinite revisit; one event does not establish a revisit period.
- Two or more windows return `MEASURED`, the maximum observed consecutive start-to-start gap, and the count of observed gaps.
- First/last boundary censoring is reported separately.

This finite-window statistic is not a long-term periodic revisit guarantee. A longer analysis interval or independent mission benchmark is needed for mission-level revisit claims.
