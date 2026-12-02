# Regional coverage geodesy and topology — Task 33

**Disposition:** WGS84 GEODESIC AREA AND ELLIPSOIDAL GRID WEIGHTS IMPLEMENTED; COVERAGE BOUNDARY SAMPLING REMAINS APPROXIMATE.

## Geodesic area

`calculateWgs84GeodesicPolygonArea` uses GeographicLib JavaScript 2.2.0, implementing Karney's ellipsoidal geodesic polygon algorithm on WGS84. It returns:
- absolute outer-ring geodesic area;
- summed hole area, subtracted from the outer ring;
- total perimeter including hole boundaries;
- ellipsoid and algorithm provenance.

The regression suite compares area and perimeter for an equatorial square, antimeridian rectangle, north-polar cap and concave mid-latitude polygon against independent GeographicLib Python 2.1 reference vectors. It also includes an offset-boundary grid-resolution case: the 1° grid has more than 5% absolute area residual, while the 0.1° grid falls below 2% against the same exact WGS84 geodesic area. This demonstrates convergence for that fixture only, not a global error bound.

## Area-weighted grid

Coverage sample cells now use the exact WGS84 ellipsoid surface area of each equal-angle latitude/longitude cell, rather than a spherical `cos(latitude)` proxy. The grid records:
- declared angular spacing;
- exact WGS84 polygon geodesic area;
- sampled-cell estimated area;
- relative area residual.

The sample weights are physical square metres, and the coverage percentage is computed from those weights.

## Remaining approximation boundary

The grid still classifies each cell by its centre point. Polygon boundary cells are therefore included or excluded as whole cells, so the estimated grid area and coverage fraction remain resolution-dependent. Point containment and self-intersection screening use the existing spherical/unit-vector topology logic. This is not a full geodesic polygon clipping or raster intersection engine.

The reported grid spacing and area residual must be retained when comparing coverage results. A coarse grid must not be presented as exact coverage.

## Acceptance follow-up

- Run the pinned independent GeographicLib vectors in CI (the current 199-test web suite includes these cases).
- Extend grid-convergence measurements to antimeridian, polar, concave and holed polygons, and quantify coverage-percent convergence as well as polygon-area convergence.
- Add independent topology fixtures for holes, antimeridian and polar regions.
- Keep the exact geodesic area distinct from the sampled coverage estimate in API/UI provenance.

Task 33 remains open until grid convergence and topology residual gates are measured and accepted.


## Additional regional grid-convergence fixtures — 2026-12-02

The regression suite now measures the sampled-grid residual against the exact GeographicLib WGS84 geodesic area for additional geometries:

- Antimeridian rectangle (179°E to 179°W): 0.25° grid residual is approximately -0.0102%.
- Concave mid-latitude polygon: the 1° grid residual is approximately +4.86%; the 0.5° grid improves it, and the 0.1° grid residual is approximately +0.843%.
- Square with a centred 0.5° × 0.5° hole: the boundary-aligned 0.25° grid residual is approximately -0.0109%.

These are deterministic regression fixtures, not global error bounds. The holed-polygon case intentionally uses a boundary-aligned spacing; other spacings can include/exclude boundary cells differently. Polar-cap area convergence and broader hole/topology cases remain separate acceptance work. Coverage percentages still inherit the centre-cell classification approximation.


## Additional polygon-hole topology regressions — 2026-12-02

A separate topology test module now exercises invalid and valid hole arrangements independently of the area-convergence fixtures:

- A hole crossing the outer boundary is rejected.
- Two overlapping holes are rejected.
- A hole nested inside another hole is rejected.
- An antimeridian-crossing outer ring with an antimeridian-crossing interior hole remains valid; sampled cell centres inside the hole are excluded and the geodesic area subtracts the hole.

These tests increase regression coverage for ring relationships, but do not replace full geodesic polygon clipping. Boundary-cell classification remains centre-based, and Task 33 remains partial pending measured polar-cap grid convergence and coverage-percentage convergence.


## Coverage-percentage refinement fixture — 2026-12-02

A separate Vitest module now measures area-weighted coverage percentage for a centred 0.75° spherical footprint over a 2° × 2° WGS84 square at 0.1°, 0.05° and 0.025° grid spacing. The 0.025° result is used as a deterministic fine-grid comparison value; the test verifies that the 0.05° result is closer to it than the 0.1° result and within 0.7 percentage points.

This is an empirical refinement regression for this geometry and footprint only. It is not an independent continuous-area truth solution, does not establish a universal convergence rate, and does not remove centre-cell boundary approximation. Polar-cap area convergence remains outstanding.


## Polar-cap grid refinement fixture — 2026-12-02

The convergence suite now includes a north-polar cap with a 80.13° boundary represented by 5° vertices. It compares the sampled WGS84 area residual at 1° and 0.25° spacing against the exact geodesic area of that polygon. The regression requires both residuals to remain below 0.2% and the 0.25° result to improve on the 1° result.

This is one offset-boundary polar fixture, not a universal polar error bound. The separately documented polar coverage-fraction fixture remains distinct from this polygon-area test.
