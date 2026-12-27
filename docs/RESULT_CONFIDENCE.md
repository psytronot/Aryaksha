# Result Confidence workspace

Code: `src/uncertainty.ts` (calculations), `src/uncertainty.worker.ts` (background work), `src/ResultConfidenceView.tsx` and `src/result-confidence.css` (page), `tests/uncertainty.test.ts` and `tests/e2e/result-confidence.spec.ts` (tests). Everything runs in the browser.

The page calculates the open mission 200, 500 or 2,000 times. Each time, every input is drawn at random from its own spread (a Monte Carlo study). It then shows the range that held 95% of the runs for each main result, and the share of runs that passed each check.

## What it covers

The ranges cover uncertainty in the inputs. They do not cover errors in the models, and the page says so above the results. Known model errors are in [REAL_MISSION_COMPARISON.md](REAL_MISSION_COMPARISON.md).

Each run uses the same functions as the rest of the app: `systemVerification`, and `lifetimeBudget` with the starting settings of Operations & Resources. With every spread at zero, the results equal the Verification page.

## Starting spreads

The true value is taken to lie within the spread 19 times out of 20. These are our own assumptions for an early design. They do not come from a standard, and no engineer has reviewed them. The person can change every one.

| Input | Spread | Input | Spread |
|---|---|---|---|
| Payload mass, payload power, duty cycle | ±10% | TX gain, RX gain | ±1 dB |
| Payload data rate | ±5% | Pointing accuracy | ±20% |
| Focal length | ±1% | Thermal area | ±5% |
| Dry mass | ±10% | Absorptivity | ±0.05 |
| Propellant, Isp, solar panel area | ±2% | Emissivity | ±0.03 |
| Solar efficiency, battery capacity | ±5% | Altitude | ±10 km |
| Solar end-of-life degradation | ±5 points | Inclination | ±0.1° |
| Battery efficiency | ±3 points | RAAN | ±5° |
| Base power | ±15% | True anomaly | ±180° (not known before launch) |
| TX power | ±10% | Upper-air density | × or ÷ 1.5, as in [REENTRY.md](REENTRY.md) |

Requirements (revisit, resolution, lifetime, mass limit, elevation) and choices such as the downlink rate stay fixed.

## Method

- Values follow a normal curve centred on the design value, with the spread at 1.96 standard deviations. The curve is cut off at physical limits, such as 100% efficiency. Air density follows a normal curve in its logarithm.
- Every run has its own seed, so the same inputs give the same results however many workers share the runs. Changing one spread leaves the random draws of the other inputs as they were.
- The runs are shared between up to four web workers, and one processor is left free for the page. 500 runs took about 5 seconds on a four-processor cloud machine. Phones will take longer; none was timed.
- With no failure in n runs, the page says "Over 99%" (or less for few runs), using the 3/n rule, and never 100%.

## Limits

- Inputs vary independently. Real ones can move together.
- Revisit is searched for two days. With fewer than two passes the gap is shown as "over 2 days" and the check fails, as in Verification.
- An input drawn at the edge of the Sun-synchronous band can fall outside it. The propellant budget then leaves out the upkeep of the local time for that run. This needs spreads far wider than the starting ones.
- The link, power and thermal models have fixed factors that are not varied: the thermal hot and cold factors and the 10 dB link requirement. The coding gain, pointing loss, solar losses and known drag area you enter are used as they are, and are not varied either.
