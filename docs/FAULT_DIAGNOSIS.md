# Subsystem fault diagnosis and isolation

The Fault Diagnosis workspace takes a telemetry log, decides whether something is wrong, and names the part that explains it. It complements Telemetry Intelligence, which checks data quality and flags unusual values one channel at a time. Both use the same CSV reader (`parseTelemetryCsv`).

## Scope

Seven subsystems: Power, Thermal, Attitude, Communications, Data handling, Payload and Propulsion. The library has 29 channels, 22 relations, one stand-in relation and 39 faults, and separates equipment faults from sensor faults. Everything runs in the browser. There is no API, no upload and no new dependency.

Automatic recovery commands are out of scope. Each fault lists a next check for a person to carry out.

## Method

1. **Learn.** Each relation, such as "array A + array B − load = battery current", is fitted to the healthy start of the log. Thermal relations also learn a time constant. When several time constants fit equally well, the smallest difference is used.
2. **Detect.** A relation breaks when its difference stays beyond the threshold, with one sign, for a set number of samples in a row. The defaults are 5 times normal scatter for 5 samples. A computer restart needs one sample.
3. **Isolate.** Each fault has a signature: the relations it must break, those it may break, and the direction. The result is every smallest set of up to three faults that explains all broken relations and contradicts no healthy one.

A relation is **not tested** when a channel is missing, when the healthy period is too short or unsteady, or when an input never varied while healthy but varies later. A relation that was not tested again after the fault appeared does not clear any fault.

**Without a load reading.** Many small satellites do not report load current, so the bus current balance cannot be tested. A weaker stand-in (P7) then checks that battery current follows array A + array B, on the assumption that the load stays the same. It uses the payload, transmitter and heater commands if the log has them. Without those, switching equipment as planned looks the same as a fault, and the page says so. The healthy period must include both sunlight and eclipse.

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

### Real satellites

Measured on 2026-12-26 with power telemetry from four BIRDS CubeSats (48 recordings of about one orbit, 31,725 readings, https://github.com/BIRDSOpenSource/EPS_dataset). `tests/realPowerLog.test.ts` repeats it, and Model Evaluation shows the results.

- The satellites report five panel currents, battery current, voltage and temperature. Only the stand-in check P7 can run. It can notice 8 of the 39 faults. Everything else in the library is untested on real data.
- Array A stands for the +X and -X panels and array B for the other three. The healthy period is the recording before.
- P7 was designed on the 19 recordings made before August 2021: 3 alerts, one of them (21 May 2021) without a visible cause.
- The other 25 recordings, all from TSURU, were kept aside. The first score was 8 alerts. Three came from healthy periods without eclipse, so P7 now refuses those. That rule was added after seeing the test recordings, so treat the later figure as slightly optimistic: 5 alerts, 4 not tested, 16 without an alert.
- In all 5 alerts the eclipse load differs by 0.06 to 0.1 A from the recording before. The 26 August 2021 alert was raised by a minute of readings at zero. Whether the load changes were planned is not known.
- The data has no time for any fault. Faults were therefore added by calculation to the second half of the 16 quiet recordings:

| Added fault | Found |
|---|---|
| Extra load of 0.05, 0.1, 0.2 A | 1, 9, 15 of 16 |
| Battery current sensor reads 0.05, 0.1, 0.2 A high | 2, 12, 16 of 16 |
| Array A current sensor reads 30% low | 1 of 16 |
| Array A current sensor reads zero | 15 of 16 |

- The +Y panel of UGUISU and RAAVANA is dead from the first recording on. This is not detected: there is no healthy period to learn from and no sunlight reading, and the battery current agrees with what the other panels deliver.

## Limitations

- Educational and preliminary use only. One stand-in check has been tested on real satellites (above). The other relations have not.
- Real data that was considered and not used: OPS-SAT ([TELEMETRY_DETECTOR.md](TELEMETRY_DETECTOR.md)) has only magnetometer and photodiode channels. The Rosetta housekeeping sets at ESA and NASA list gyro and star tracker rates, which would allow a test of A1, but no motor, battery or array current. They have not been downloaded. Kepler's published engineering data lists wheel speeds without motor current.
- A log that would test the rest needs, on one time base and with ISO 8601 times: both array currents, load current, battery current, battery voltage, charge level and sunlight; the payload, transmitter and heater commands; and, if available, gyro rate, star tracker rate, wheel speed and wheel motor current. At least one reading per minute, several healthy orbits first, then the time and confirmed cause of at least one real fault, and permission to use it.
- The healthy period must contain no fault. A steady fault that was present from the start is learned as normal.
- One rotation axis, one battery, two arrays and one unit of each other type.
- Momentum balance assumes no magnetorquer unloading during the log. Unloading looks like an external torque.
- Array relations are skipped above 98% battery charge, because regulators then shed array power. This needs the state-of-charge channel.
- Relations assume linear behaviour near the learned conditions, so ageing and seasonal change need a new healthy period.
