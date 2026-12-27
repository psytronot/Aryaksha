# Ground-target coordinate contract

**Status:** Point-target input and validation implemented. Regional polygon coverage is a separate, not-yet-implemented capability.

## Supported target record

Mission geometry consumes an explicit `targetPoint`:

- `latitudeDeg`: geodetic latitude in degrees, inclusive range [-90, 90].
- `longitudeDeg`: geodetic longitude in degrees, inclusive range [-180, 180].
- `datum`: currently only `WGS84` is supported.

The human-readable `target` field is a label only. It is not geocoded and is never used to infer coordinates.

## Validation behavior

- Missing coordinates, non-finite coordinates, unsupported datums and out-of-range values produce an invalid result with a diagnostic.
- Longitude is not silently wrapped or normalized.
- Point targets remain distinct from regional polygon targets.
- The mission UI exposes latitude and longitude with WGS84 degree units.

## Limitations

The current geometry calculation uses a spherical Earth-radius approximation for footprint/access geometry, even though the target coordinates are identified as WGS84 geodetic coordinates. The target datum declaration does not imply an ellipsoidal geodesic or terrain-aware access solution. Regional area coverage, polygon topology, antimeridian handling and coverage-percentage semantics are not implemented by this point-target contract.
