# Regional target geometry and coverage contract

**Status:** PARTIAL / TESTED — spherical winding containment and polar-cap sampling are implemented with focused tests; independent coverage reference validation, very-large-region semantics and ellipsoidal geodesic fidelity remain open.  
**Coordinate contract:** WGS84 longitude/latitude in decimal degrees, GeoJSON position order `[longitude, latitude]`.  
**Boundary contract:** closed linear rings; first ring is the exterior, subsequent rings are holes. Exterior and hole boundaries are treated as part of the ring for point-in-ring checks; sampled cell centres on a boundary are therefore included.  
**Coverage semantics:** instantaneous percentage of sampled polygon area inside the satellite's spherical nadir-footprint central-angle radius. It is not centroid access, full-area access, or cumulative coverage over an orbit.  
**Area approximation:** deterministic equal-angle cell-centre grid weighted by `cos(latitude)`; the selected angular spacing and sample count are returned with results. Coverage percentages are resolution-dependent and must not be compared across different grid spacings as if exact.  
**Earth model:** spherical central-angle distance, using the existing Aryaksha spherical Earth convention. WGS84 identifies the geodetic input datum; this implementation does not yet perform ellipsoidal geodesic area integration or high-accuracy topocentric projection.  
**Safety limits:** grid spacing 0.01–2 degrees and maximum 100,000 samples. Antimeridian-crossing rings are unwrapped before planar topology and sampling operations.

## Validation

- Require a WGS84 GeoJSON Polygon with at least one ring.
- Require finite `[longitude, latitude]` pairs within [-180, 180] and [-90, 90].
- Require closed rings and at least three distinct vertices.
- Reject self-intersecting rings, holes outside the exterior, and holes intersecting or containing one another.
- Do not geocode a region name or silently replace an area with a centroid.

## Access interpretation

The primitive returns a coverage percentage for one sub-satellite point and one footprint radius. `regionalMissionCoverage` now calculates this percentage at each explicit-epoch propagated sample, combines footprint inclusion with the minimum-elevation mask, applies a caller-supplied percentage threshold, and returns threshold windows plus grid spacing/sample count. Threshold-window boundaries are refined by bisection against the propagated regional coverage predicate to a 0.1-second interval tolerance. In addition, three-sample local maxima are refined with golden-section maximisation; this can recover short positive windows and tangent/grazing contacts hidden between coarse samples when the margin is locally unimodal across that neighbourhood. It is not a completeness guarantee for multiple extrema or highly discontinuous coverage margins inside one coarse interval. The evaluator is a finite-window regional access screening function, not a revisit predictor or cumulative coverage optimiser. Results expose `accessWindowEventToleranceSeconds: 0.1` and identify the bisection boundary method.

## Known limitations

- Ring self-intersection and hole-edge checks still use planar segments after longitude unwrapping. Point-in-ring containment now uses a spherical winding number and supports antimeridian and polar-cap containment. North/south polar caps whose rings make one consistent full longitude winding are sampled across all longitudes; ambiguous global winding is rejected. This is not a general ellipsoidal topology engine, and polygons spanning more than a hemisphere need an explicit interior/winding convention and independent validation.
- Area is approximated by a latitude-weighted regular grid, not exact ellipsoidal polygon area.
- Footprint is circular and spherical; attitude, off-nadir pointing, terrain, ellipsoid intersection, sensor distortion and Earth-orientation corrections are not modelled.
- This is an educational preliminary geometry utility, not flight-dynamics validation or operational coverage assurance.
- The regional area-coverage test suite includes an independent analytic spherical-cap fraction: a 5° cap nested inside an 80° polar cap is compared with the closed-form ratio of spherical-cap areas. This validates the sampling/weighting path for that bounded case, not arbitrary polygons or ellipsoidal area.
- Hidden short/grazing event detection uses a local-unimodality assumption over a three-sample neighbourhood. It must not be described as globally complete event detection.
