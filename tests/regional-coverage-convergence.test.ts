import { describe, expect, it } from 'vitest';
import {
  calculateRegionalCoveragePercent,
  sampleWgs84PolygonArea,
  type Wgs84Polygon,
} from '../src/regionalCoverage';

describe('regional coverage percentage grid convergence', () => {
  it('measures refinement error for a centred circular footprint in a square region', () => {
    const region: Wgs84Polygon = {
      type: 'Polygon',
      crs: 'WGS84',
      coordinates: [[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]],
    };
    const subSatellitePoint = { latitudeDeg: 0, longitudeDeg: 0 };
    const footprintCentralAngleDeg = 0.75;
    const coverageAt = (spacingDeg: number) => calculateRegionalCoveragePercent(
      sampleWgs84PolygonArea(region, spacingDeg),
      subSatellitePoint,
      footprintCentralAngleDeg,
    ).coveragePercent;

    const coarse = coverageAt(0.1);
    const refined = coverageAt(0.05);
    const reference = coverageAt(0.025);
    const referenceError = (value: number) => Math.abs(value - reference);

    // This fixture is intentionally an empirical grid-refinement check, not
    // a claim that the finest sampled grid is an exact continuous-area solution.
    expect(coarse).toBeGreaterThan(40);
    expect(coarse).toBeLessThan(50);
    expect(reference).toBeGreaterThan(44);
    expect(reference).toBeLessThan(45);
    expect(referenceError(refined)).toBeLessThan(referenceError(coarse));
    expect(referenceError(refined)).toBeLessThan(0.7);
  });
});


  it('measures WGS84 polar-cap area residual under grid refinement', () => {
    const boundaryLatitude = 80.13;
    const boundary = Array.from({ length: 73 }, (_, index) =>
      [-180 + index * 5, boundaryLatitude] as const,
    );
    boundary.push([-180, boundaryLatitude]);
    const polarCap: Wgs84Polygon = {
      type: 'Polygon',
      crs: 'WGS84',
      coordinates: [boundary],
    };

    const coarse = sampleWgs84PolygonArea(polarCap, 1);
    const refined = sampleWgs84PolygonArea(polarCap, 0.25);
    const coarseError = Math.abs(coarse.areaErrorPercent ?? Number.POSITIVE_INFINITY);
    const refinedError = Math.abs(refined.areaErrorPercent ?? Number.POSITIVE_INFINITY);

    expect(coarseError).toBeLessThan(0.2);
    expect(refinedError).toBeLessThan(coarseError);
    expect(refinedError).toBeLessThan(0.15);
    expect(refined.geodesicAreaM2).toBe(coarse.geodesicAreaM2);
  });
});
