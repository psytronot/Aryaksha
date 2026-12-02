import { describe, expect, it } from 'vitest';
import {
  calculateWgs84GeodesicPolygonArea,
  sampleWgs84PolygonArea,
  validateWgs84Polygon,
  type Wgs84Polygon,
} from '../src/regionalCoverage';

const outerSquare: Wgs84Polygon = {
  type: 'Polygon',
  crs: 'WGS84',
  coordinates: [[[-2, -2], [2, -2], [2, 2], [-2, 2], [-2, -2]]],
};

describe('WGS84 polygon hole topology', () => {
  it('rejects a hole that crosses the outer boundary', () => {
    const polygon: Wgs84Polygon = {
      ...outerSquare,
      coordinates: [
        outerSquare.coordinates[0],
        [[1.5, -0.5], [2.5, -0.5], [2.5, 0.5], [1.5, 0.5], [1.5, -0.5]],
      ],
    };

    expect(() => validateWgs84Polygon(polygon)).toThrow(/intersect the outer ring/i);
  });

  it('rejects overlapping holes', () => {
    const polygon: Wgs84Polygon = {
      ...outerSquare,
      coordinates: [
        outerSquare.coordinates[0],
        [[-1, -0.5], [0.25, -0.5], [0.25, 0.5], [-1, 0.5], [-1, -0.5]],
        [[-0.25, -0.5], [1, -0.5], [1, 0.5], [-0.25, 0.5], [-0.25, -0.5]],
      ],
    };

    expect(() => validateWgs84Polygon(polygon)).toThrow(/holes must not overlap/i);
  });

  it('rejects a hole nested inside another hole', () => {
    const polygon: Wgs84Polygon = {
      ...outerSquare,
      coordinates: [
        outerSquare.coordinates[0],
        [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]],
        [[-0.25, -0.25], [0.25, -0.25], [0.25, 0.25], [-0.25, 0.25], [-0.25, -0.25]],
      ],
    };

    expect(() => validateWgs84Polygon(polygon)).toThrow(/holes must not overlap/i);
  });

  it('preserves an antimeridian-crossing hole and excludes its interior from samples', () => {
    const polygon: Wgs84Polygon = {
      type: 'Polygon',
      crs: 'WGS84',
      coordinates: [
        [[178, -2], [-178, -2], [-178, 2], [178, 2], [178, -2]],
        [[179, -0.5], [-179, -0.5], [-179, 0.5], [179, 0.5], [179, -0.5]],
      ],
    };

    expect(validateWgs84Polygon(polygon)).toEqual({ valid: true, ringCount: 2 });
    const grid = sampleWgs84PolygonArea(polygon, 0.25);
    expect(grid.sampleCount).toBeGreaterThan(0);
    expect(grid.samples.every(sample => !(
      Math.abs(sample.longitudeDeg) > 179 && Math.abs(sample.latitudeDeg) < 0.5
    ))).toBe(true);

    const area = calculateWgs84GeodesicPolygonArea(polygon);
    expect(area.holeAreaM2).toBeGreaterThan(0);
    expect(area.areaM2).toBeCloseTo(area.outerAreaM2 - area.holeAreaM2, 3);
  });
});
