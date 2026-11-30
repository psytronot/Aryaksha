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
