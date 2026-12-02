# Revisit metric validation — Task 32

**Disposition:** INDEPENDENT FINITE-WINDOW REFERENCE CASE IMPLEMENTED; SECOND-REGIME VALIDATION REMAINS OPEN.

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

## Remaining validation

The reference case is one near-circular LEO, high-inclination station-access regime. Task 32 remains open until at least one additional independent regime is added (for example, a different orbit class or a separately published analytical/reference case) and the finite-window boundary behavior is checked against that independent source.
