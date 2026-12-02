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
