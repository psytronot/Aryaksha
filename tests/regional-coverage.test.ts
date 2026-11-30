import { describe, expect, it } from 'vitest';
import {
  calculateRegionalCoveragePercent,
  sampleWgs84PolygonArea,
  validateWgs84Polygon,
  type Wgs84Polygon,
} from '../src/regionalCoverage';

const square: Wgs84Polygon = {
  type: 'Polygon', crs: 'WGS84',
  coordinates: [[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]],
};

describe('WGS84 regional polygon contract', () => {
  it('accepts a closed polygon and creates deterministic area-weighted samples', () => {
    expect(validateWgs84Polygon(square)).toEqual({ valid: true, ringCount: 1 });
    const a = sampleWgs84PolygonArea(square, 0.25);
    const b = sampleWgs84PolygonArea(square, 0.25);
    expect(a.sampleCount).toBeGreaterThan(0);
    expect(a.samples).toEqual(b.samples);
    expect(a.spacingDeg).toBe(0.25);
  });

  it('rejects unclosed, out-of-range and self-intersecting rings', () => {
    expect(() => validateWgs84Polygon({ ...square, coordinates: [[[-1, -1], [1, -1], [1, 1], [-1, 1]]] })).toThrow(/closed/i);
    expect(() => validateWgs84Polygon({ ...square, coordinates: [[[-181, 0], [1, 0], [1, 1], [-181, 0]]] })).toThrow(/bounds/i);
    expect(() => validateWgs84Polygon({
      ...square, coordinates: [[[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]],
    })).toThrow(/self-intersect/i);
  });

  it('supports holes and excludes their interior from area samples', () => {
    const withHole: Wgs84Polygon = {
      ...square,
      coordinates: [
        square.coordinates[0],
        [[-0.25, -0.25], [0.25, -0.25], [0.25, 0.25], [-0.25, 0.25], [-0.25, -0.25]],
      ],
    };
    const whole = sampleWgs84PolygonArea(square, 0.1);
    const holed = sampleWgs84PolygonArea(withHole, 0.1);
    expect(holed.sampleCount).toBeLessThan(whole.sampleCount);
    expect(() => validateWgs84Polygon({
      ...square,
      coordinates: [square.coordinates[0], [[5, 5], [6, 5], [6, 6], [5, 6], [5, 5]]],
    })).toThrow(/inside/i);
  });

  it('handles a polygon crossing the antimeridian', () => {
    const dateline: Wgs84Polygon = {
      type: 'Polygon', crs: 'WGS84',
      coordinates: [[[179, -1], [-179, -1], [-179, 1], [179, 1], [179, -1]]],
    };
    const grid = sampleWgs84PolygonArea(dateline, 0.25);
    expect(grid.sampleCount).toBeGreaterThan(0);
    expect(grid.samples.every(p => Math.abs(p.longitudeDeg) > 178)).toBe(true);
  });

  it('computes area-weighted coverage and validates coverage inputs', () => {
    const grid = sampleWgs84PolygonArea(square, 0.1);
    const full = calculateRegionalCoveragePercent(grid, { latitudeDeg: 0, longitudeDeg: 0 }, 5);
    const none = calculateRegionalCoveragePercent(grid, { latitudeDeg: 20, longitudeDeg: 20 }, 1);
    expect(full.coveragePercent).toBe(100);
    expect(none.coveragePercent).toBe(0);
    expect(full.coveredSampleCount).toBe(grid.sampleCount);
    expect(() => calculateRegionalCoveragePercent(grid, { latitudeDeg: 91, longitudeDeg: 0 }, 5)).toThrow(/valid/i);
  });

  it('rejects unsafe grid spacing and sample counts', () => {
    expect(() => sampleWgs84PolygonArea(square, 0.001)).toThrow(/spacing/i);
    expect(() => sampleWgs84PolygonArea(square, Number.NaN)).toThrow(/spacing/i);
  });
});
