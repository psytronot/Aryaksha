# Subsystem fault diagnosis and isolation

The Fault Diagnosis workspace takes a telemetry log, decides whether something is wrong, and names the part that explains it. It complements Telemetry Intelligence, which checks data quality and flags unusual values one channel at a time. Both use the same CSV reader (`parseTelemetryCsv`).

## Scope

Seven subsystems: Power, Thermal, Attitude, Communications, Data handling, Payload and Propulsion. The library has 29 channels, 22 relations and 39 faults, and separates equipment faults from sensor faults. Everything runs in the browser. There is no API, no upload and no new dependency.

Automatic recovery commands are out of scope. Each fault lists a next check for a person to carry out.

## Method

1. **Learn.** Each relation, such as "array A + array B − load = battery current", is fitted to the healthy start of the log. Thermal relations also learn a time constant. When several time constants fit equally well, the smallest difference is used.
2. **Detect.** A relation breaks when its difference stays beyond the threshold, with one sign, for a set number of samples in a row. The defaults are 5 times normal scatter for 5 samples. A computer restart needs one sample.
3. **Isolate.** Each fault has a signature: the relations it must break, those it may break, and the direction. The result is every smallest set of up to three faults that explains all broken relations and contradicts no healthy one.

A relation is **not tested** when a channel is missing, when the healthy period is too short or unsteady, or when an input never varied while healthy but varies later. A relation that was not tested again after the fault appeared does not clear any fault.

No probability is shown, because the library has no failure rates to base one on.

| Result | Meaning |
|---|---|
| Isolated | One smallest explanation |
| Narrowed | Several explanations fit equally well |
| Unexplained | Relations broke, but no set of up to three listed faults fits |
| No fault | Every tested relation holds |

## Input and output

- CSV with a `timestamp` column (ISO 8601 with a time zone) and any of the channels in `src/faultLibrary.ts`. The same list is on the page. Up to 20,000 rows. Rows can be out of order. Repeated timestamps are ignored with a warning.
- Settings: healthy period (10 to 80% of the log), threshold (3 to 20), samples in a row (2 to 100).
- JSON export with `schema: "aryaksha.fault-diagnosis.v1"`, including settings, evidence and the SHA-256 of the input.

## Evidence

Measured on 2026-12-23 with the built-in simulator (`src/faultSampleData.ts`), 10 hours at one sample per minute, fault at 5 hours:

- Healthy telemetry: 0 false alarms in 120 runs with different noise.
- Single faults: the injected fault was among the candidates in all 1,560 runs (39 faults, 40 noise seeds).
- 24 of the 39 faults can be pinned to one cause when they occur alone. The rest share their evidence with one or two others.
- Two faults together: both were named in 699 of 741 pairs. In the remaining 42, the effects cancelled, or a simpler explanation fitted the same evidence.

`tests/faultDiagnosis.test.ts` repeats the healthy and single-fault checks with fewer seeds.

These results show that the method is consistent with its own model. The simulator and the library share the same assumptions, so they are not evidence of performance on a real spacecraft.

## Limitations

- Not validated on flight data. Educational and preliminary use only. The real OPS-SAT telemetry used for the anomaly detector ([TELEMETRY_DETECTOR.md](TELEMETRY_DETECTOR.md)) has only magnetometer and photodiode channels, one at a time, so no relation here can be tested with it. The BIRDS CubeSat power data (https://data.mendeley.com/datasets/8kp25ycf63/1, CC BY 4.0) comes closest, but it has no load current or charge level, and its satellites tumble, so their array current does not follow sunlight alone. A useful log would have, for example, battery current, load current and both array currents, with the time and cause of at least one known fault.
- The healthy period must contain no fault. A steady fault that was present from the start is learned as normal.
- One rotation axis, one battery, two arrays and one unit of each other type.
- Momentum balance assumes no magnetorquer unloading during the log. Unloading looks like an external torque.
- Array relations are skipped above 98% battery charge, because regulators then shed array power. This needs the state-of-charge channel.
- Relations assume linear behaviour near the learned conditions, so ageing and seasonal change need a new healthy period.
