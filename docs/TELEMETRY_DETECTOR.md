# Telemetry anomaly detector on real data

`src/telemetryDetector.ts` is the detector behind Telemetry Intelligence. It was first tested on made-up data only. This page records its first test on real spacecraft telemetry, on 2026-12-26.

## Data

OPSSAT-AD version 2 (Ruszczak, Kotowski, Evans and Nalepa, https://zenodo.org/records/15108715, CC BY 4.0): 303,493 readings from three magnetometer and six photodiode channels of ESA's OPS-SAT satellite in 2022. ESA operations engineers marked 2,123 stretches as healthy or faulty. The authors split them into a training half (1,594) and a test half (529).

The copy used came from a public GitHub repository, because Zenodo could not be reached. Its MD5 matches the one on the Zenodo record, and `tools/telemetry/ops_sat_fixture.py` checks it.

NASA's labelled SMAP and MSL data was not used. The original download now returns an error, the remaining copy needs a Kaggle account, and no licence for the data itself was confirmed.

## Method

- Each channel is cut into recordings wherever it pauses for more than 30 minutes, which gives 127. Each recording is screened by itself, like one uploaded file, with no labels.
- A stretch counts as alerted when any reading in it is flagged.
- Settings were chosen on the training labels only. The test half was scored once for the old detector and once for the final one. A recording can hold stretches from both halves, so the detector sees unlabelled training readings around a test stretch.

## Results at the default threshold, 4.5, on the test half

| | Before | After |
|---|---|---|
| Faulty stretches found | 10 of 113 (9%) | 87 of 113 (77%) |
| Healthy stretches with a false alarm | 21 of 416 (5%) | 29 of 416 (7%) |
| Stretches with an alert that were faulty | 32% | 75% |

By sensor, after the change: magnetometers 74 of 86 found with 5 false alarms in 251; photodiodes 13 of 27 found with 24 false alarms in 165.

## What was wrong and what changed

1. **Breaks inside the normal range were missed.** The most common real fault was a smooth curve that drops to zero, or jumps, for a few readings and then returns. The value itself is ordinary, so a test of levels cannot see it. The detector now also compares each step with the steps around it (`JUMP`). Switching between two levels the channel often holds, such as a heater, is not flagged.
2. **Peaks of uneven height raised false alarms.** A level now counts as usual when the channel reaches roughly that level (within 15%) on three separate occasions in at least 2% of the readings. Before, the match had to be closer and cover 5%.

## Limits

- Photodiode results are poor. Their healthy peaks change shape as the satellite turns, and their faults are often subtle changes of shape.
- One small satellite and two kinds of sensor. Expect other figures elsewhere.
- Missing readings are not flagged as an anomaly, although some of the faulty stretches contain gaps.

`tests/realTelemetry.test.ts` repeats the test and fails if `src/evaluation/realTelemetryResults.json`, which the Model Evaluation page shows, no longer matches the detector.
