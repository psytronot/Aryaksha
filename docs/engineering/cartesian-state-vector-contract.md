# Cartesian state-vector contract

**Status:** Implemented software contract; engineering frame transformations remain bounded by the model fidelity stated below.

## Canonical payload shape

All public Cartesian state-vector payloads use:

- `positionKm`: exactly three finite components in kilometres.
- `velocityKmS`: exactly three finite components in kilometres per second.
- `frame`: an explicit frame identifier; never inferred from the producer.
- `timeScale`: an explicit time scale.
- `epoch`: the instant represented by the vector, formatted according to the declared time scale.

Runtime validation is implemented in `src/stateContract.ts`. A vector is rejected when its frame/time-scale pairing is incompatible, its epoch is ambiguous, or any component is missing or non-finite. `assertCompatibleStateVectors` rejects arithmetic/comparison across different frames, time scales or epochs. It does not perform coordinate transformations.

## Model contracts

| Producer | Frame identifier | Time scale | Epoch representation | Fidelity / boundary |
|---|---|---|---|---|
| Classical two-body Keplerian model | `KEPLERIAN_ECI_APPROX` | UTC | ISO 8601 with trailing `Z` | Aryaksha model-specific inertial approximation; not a formal GCRF, ICRF or EME2000 realization |
| SGP4/TLE | `TEME` | UTC | ISO 8601 with trailing `Z` | TEME is preserved exactly; vectors are not relabelled as ECI or EME2000 |
| Orekit HTTP numerical service | `EME2000` | TAI | Calendar timestamp without UTC suffix, per response schema v1 | Service response contract is defined in `schemas/orbit-analysis-response.v1.schema.json` |

## Conversion policy

1. No implicit frame or time-scale conversion is permitted.
2. TEME is not interchangeable with the classical model's `KEPLERIAN_ECI_APPROX` frame or Orekit's EME2000 frame.
3. A future TEME-to-terrestrial or inertial-frame adapter must declare the exact transformation model, time-scale conversion, Earth-orientation inputs (including UT1 and polar motion where required), data source/version, interpolation/extrapolation policy and uncertainty/accuracy domain.
4. A J2000 GMST anchor regression now checks 280.46061837° at 2000-01-01 12:00:00 UTC against the Vallado GMST polynomial convention (see [Vallado et al., Revisiting Spacetrack Report #3](https://celestrak.org/publications/AIAA/2006-6753/AIAA-2006-6753-Rev3.pdf)). This is a bounded formula anchor, not a full independent UT1/EOP transformation benchmark.\n5. The current classical `eciToEcef` and inverse `ecefToEci` paths use the same GMST/UTC approximation. The inverse is a mathematical inverse of that same rotation, not an independent high-accuracy transformation. The approximation omits UT1, polar motion and full Earth-orientation corrections; its output must not be described as high-accuracy ITRF. The code validates three-component finite vectors and valid Date epochs; tests assert norm preservation and round-trip invariance.
5. The current contract provides validation and compatibility checks, not a high-accuracy frame-transform implementation.

## API usage

Use `propagateStateAtEpoch(elements, elapsedSeconds, epoch)` or `sampleOrbitAtEpoch(elements, durationSeconds, epoch, stepSeconds)` for epoch-bound classical states. The legacy `sampleOrbit` wrapper remains temporarily for compatibility and uses the documented default epoch; new engineering paths must use the explicit-epoch API.

SGP4 propagation preserves the TLE catalog number, original lines, TLE epoch and source identity separately from the requested state epoch.

## Non-claims

This contract does not certify orbit accuracy, establish ITRF compliance, provide a validated TEME/EME2000 transformation, or make the educational two-body propagator suitable for flight operations.
