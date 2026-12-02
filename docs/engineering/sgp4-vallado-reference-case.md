# SGP4 reference case — Vallado/CelesTrak object 00005

**Status:** PARTIAL / TESTED — two reference epochs for one near-Earth verification object.  
**Source data:** CelesTrak's public `fundamentals-of-astrodynamics` repository:
- [SGP4-VER.TLE](https://github.com/CelesTrak/fundamentals-of-astrodynamics/blob/main/datalib/SGP4-VER.TLE)
- [Object 00005 reference ephemeris](https://github.com/CelesTrak/fundamentals-of-astrodynamics/blob/main/software/cpp/TestSGP4/TestSGP4/00005.e)
- [CelesTrak SGP4 verification tutorial](https://celestrak.org/software/tutorials/sgp4-verification.php)

## Model and convention

- Object: NORAD catalog number 00005 (verification object).
- Propagator: the repository's `satellite.js` SGP4 implementation, improved operations mode.
- Gravity constants: satellite.js uses the WGS-72 constants in its SGP4 constants module (`mu = 398600.8 km³/s²`, `Re = 6378.135 km`, and the corresponding WGS-72 J2/J3/J4 values).
- Output frame: TEME of date; position km; velocity km/s.
- Time input: UTC Date corresponding to the TLE epoch plus elapsed minutes.
- Comparison tolerance: maximum component-wise position difference below `0.005 km` (5 m); maximum velocity-component difference below `1e-5 km/s`. The position bound accounts for JavaScript Date's millisecond epoch resolution while the source TLE epoch carries sub-millisecond precision, plus the reference AFSPC/improved-mode difference. These are explicit screening tolerances for this two-epoch case, not a statistical accuracy guarantee. They are not a statistical accuracy guarantee.

## Reference states

TLE epoch is 2000-06-27 18:50:19.733568 UTC.

| Minutes from epoch | X km | Y km | Z km | VX km/s | VY km/s | VZ km/s |
|---:|---:|---:|---:|---:|---:|---:|
| 0 | 7022.46529266 | -1400.08296755 | 0.03995155 | 1.893841015 | 6.405893759 | 4.534807250 |
| 360 | -7154.03120202 | -3783.17682504 | -3536.19412294 | 4.741887409 | -4.151817765 | -2.093935425 |

## Scope and remaining work

The automated test verifies both states and asserts TEME/UTC metadata and checksum-validated TLE ingestion. This is one near-Earth object and two epochs only. It does not validate the full 33-object/666-state suite, deep-space SDP4 resonances, all error-code cases, or the AFSPC/improved mode differences. Task 16 remains PARTIAL until a broad traceable verification set is added and the gravity/operations-mode conventions are fully audited against the published verification package.

## Expanded independent reference regimes

Two additional cases are included from the same CelesTrak/Vallado verification package:

| Object | Regime | Epoch samples | Reference file |
|---|---|---|---|
| 04632 | Deep-space, Lyddane/long-period sensitivity | Epoch and -3.6 days | `software/cpp/TestSGP4/TestSGP4/04632.e` |
| 06251 | Near-Earth moderate-drag case | Epoch and +2 hours | `software/cpp/TestSGP4/TestSGP4/06251.e` |

The tests compare TEME position and velocity components and retain explicit tolerances. The deep-space case uses 50 m and 0.1 m/s component limits; the moderate-drag case uses 10 m and 0.02 m/s. These bounds account for millisecond Date epoch quantisation and differences between the reference package's AFSPC operations mode and satellite.js improved mode. They are screening tolerances, not operational accuracy guarantees.

This expands the starter suite to three objects and six independently sourced states across near-Earth, moderate-drag and deep-space regimes. The full 33-object verification suite, remaining resonance/error-code cases, and comprehensive mode/gravity-constant audit remain open.

## Full upstream verification fixture

The branch now vendors the upstream `SGP4-VER.TLE` and `tcppver.out` fixtures from [brandon-rhodes/python-sgp4](https://github.com/brandon-rhodes/python-sgp4/tree/master/sgp4), with attribution and MIT notice in `tests/fixtures/sgp4/NOTICE.md`.

Automated test: `tests/sgp4-vallado-full-suite.test.ts`.

- 33 TLE case records and 33 reference blocks are checked in sequence.
- 666 successful TEME position/velocity states are compared against the published C++ reference rows.
- The single invalid-state/error case surfaced by the installed satellite.js SGP4 API is asserted as error code 3.
- The upstream reference rows are compared with component tolerances of (2\times10^{-7}\,km) for position and (2\times10^{-7}\,km/s) for velocity.
- The three deliberately bad-checksum records (33333, 33334 and 33335) are still required to fail Aryaksha's strict `parseTle` ingestion; the full propagation fixture uses satellite.js's raw TLE parser to reproduce the upstream propagator test independently of the ingestion policy.

**Verification:** CI run [46843706294](https://github.com/psytronot/Aryaksha/actions/runs/46843706294), web build/unit job: **PASS** (21 test files, 143 tests; includes the 666-state SGP4 fixture). The run's browser and live integration jobs are still in progress at the time of this note.

**Remaining limitation:** this establishes SGP4 numerical agreement for the fixture states under the tested satellite.js configuration. It does not establish all upstream error-code mapping parity, live TLE freshness, long-term orbit prediction accuracy, TEME-to-ITRF conversion accuracy or operational orbit determination.
