# Revisit metric validation — Task 32

**Disposition:** OREKIT FINITE-WINDOW REFERENCE AND ANALYTICAL REPEAT-GROUND-TRACK CASE IMPLEMENTED; FULL PROPAGATION-TO-REVISIT VALIDATION REMAINS OPEN.

## Orekit Issue 136 reference case

The Orekit 13.1.9 Task 31 benchmark emits 314 ascending event epochs over a 40-Julian-day finite analysis window. The pinned fixture is:

`tests/fixtures/orekit-issue136-rise-times.json`

It contains all 314 rise times relative to the benchmark UTC epoch, the 40-day window length, and the independently calculated maximum start-to-start gap.

Reference values:
- Rise events: 314.
- Observed consecutive start-to-start gaps: 313.
- Maximum observed gap: 40,156.31240851851 seconds.
- Maximum observed gap: approximately 0.46477213 days.
- No wraparound gap is added from the final event to the first event.
- First and last windows are treated as finite-window observations, not periodic extensions.

The TypeScript regression constructs access-window records from every pinned Orekit rise epoch and passes them through `summarizeRevisit`. It asserts the event count, 313 observed gaps, maximum gap and days conversion.

## Metric contract

- Revisit is the maximum observed consecutive access-start-to-access-start gap inside the supplied finite analysis window.
- The metric does not assume orbital periodicity and does not add a synthetic wraparound interval.
- Zero or one observed access start produces no observed revisit gap; the result must represent that as unavailable rather than zero days.
- Boundary censoring remains explicit in the summary.

## Analytical repeat-ground-track case

A second deterministic reference uses a circular equatorial orbit with a 15:1 orbital-to-sidereal-day repeat ratio:
- sidereal day: 86,164.0905 s;
- orbital period: sidereal day / 15;
- semi-major axis from Kepler's third law: approximately 6,932.385615 km;
- expected repeat interval: one sidereal day;
- finite window: 10 mean solar days;
- expected observed gaps: 9;
- expected maximum start-to-start gap: 86,164.0905 s.

The regression supplies the analytically known repeat epochs to `summarizeRevisit` and checks the exact finite-window count and gap. This validates the metric independently of the Orekit event fixture, but it is not a second propagated access-event sequence.

## Remaining validation

The metric is now checked against one full Orekit-propagated LEO station-access event sequence and one analytical repeat-ground-track schedule. A second propagated orbit regime and explicit zero/one-event plus censored-boundary reference cases remain desirable before claiming broader mission-level revisit qualification.
