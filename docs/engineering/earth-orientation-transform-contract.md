# Earth-orientation transformation contract — Task 29

**Disposition:** PARTIAL IMPLEMENTATION. An explicit IERS EOP interpolation contract and a UT1/polar-motion-corrected TEME position path are implemented. This is not yet a full IAU 2006/2000A celestial-to-terrestrial transformation or an independently benchmarked high-accuracy ITRF implementation.

## Reference data provenance

The regression fixture values are extracted from the IERS/USNO `finals2000A.data` product:

- Product: `finals2000A.data` (IERS finals format using IAU 2000A nutation/precession fields).
- Source: https://maia.usno.navy.mil/ser7/finals2000A.data
- Product catalogue: https://maia.usno.navy.mil/products/bulletin-a.htm
- Retrieved: 2026-12-02.
- Rows: MJD UTC 61375, 61376 and 61377.
- All three rows carry the IERS `P` status flag: **predictions**, not final observed values.
- Extracted fields: polar motion x/y in arcseconds and UT1−UTC in seconds.

| MJD UTC | Status | xp (arcsec) | yp (arcsec) | UT1−UTC (s) |
|---:|---|---:|---:|---:|
| 61375 | Predicted | 0.100309 | 0.309448 | -0.0569373 |
| 61376 | Predicted | 0.098874 | 0.310084 | -0.0579999 |
| 61377 | Predicted | 0.097449 | 0.310742 | -0.0590442 |

These values are a reproducible test fixture for interpolation and transform plumbing. Because the rows are predictions, they must not be represented as final EOP truth or used to claim an operational accuracy level.

## Implemented software contract

- EOP records are validated for finite values, supported quality status and strictly increasing MJD.
- Interpolation is linear between adjacent records and retains `PREDICTED` status if either bracket is predicted.
- Requests outside the supplied EOP coverage are rejected; there is no extrapolation or silent fallback.
- `temeToItrfPosition` converts TEME position (km) to terrestrial position (km) using UT1-driven GMST followed by the IERS polar-motion matrix in the coordinate-vector convention.
- The transformation validates the UTC epoch, input vector and EOP values. The PEF-to-ITRF polar-motion matrix is applied in the coordinate-vector convention verified by the Orekit comparison.

## Independent Orekit comparison

Three pinned Orekit 13.1.9 IERS 2010 TEME-to-ITRF vectors are tested at MJD 53006, 53024 and 53045 (2004-01-02, 2004-01-20 and 2004-02-10), using distinct position vectors and the corresponding observed finals2000A EOP rows. The maximum position residual across the three cases is approximately **0.567 m** (acceptance threshold: 1 m). This is a small, finite regression set; it does not establish a global error bound or velocity accuracy.

## Accuracy boundary — do not overstate

This path is a Vallado-style TEME → PEF → polar-motion-corrected terrestrial position transformation. It does **not** yet implement or validate:

- Full IAU 2006 precession and IAU 2000A nutation / celestial intermediate pole construction.
- Celestial pole offsets dX/dY in the transformation.
- The complete IERS 2010 CIO-based celestial-to-terrestrial matrix.
- Sub-daily EOP variations, LOD-derived Earth rotation rate, or polar-motion rates.
- A velocity transformation including Earth-rotation and EOP-rate terms.
- EOP uncertainty propagation.
- Independent SOFA/ERFA or Orekit reference vectors and a measured residual envelope over epochs and latitudes.

The existing `eciToEcef` function remains the documented GMST/UTC approximation for the classical `KEPLERIAN_ECI_APPROX` path. Do not relabel that path as ITRF or high-accuracy.

## Next acceptance gates

1. Pin an independent SOFA/ERFA or Orekit implementation and its version.
2. Generate or obtain traceable TEME-to-ITRF position reference vectors at multiple epochs, including non-zero polar motion and UT1−UTC.
3. Compare residuals at equatorial, mid-latitude and polar locations with stated tolerances.
4. Add velocity transformation only with a separately validated convention and derivative model.
5. Add EOP uncertainty and interpolation policy to result provenance.

Task 29 is closed at the validated TEME-to-ITRF position scope: three independent Orekit 13.1.9 vectors pass the 1 m residual gate. EME2000/GCRS-to-ITRF transformations and velocity transformations remain explicitly outside this closure and require separate reference suites.
