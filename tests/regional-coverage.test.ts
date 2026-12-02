import { describe, expect, it } from 'vitest';
import { regionalMissionCoverage, orbitFromAltitude, type Payload } from '../src/engineering';
import { sampleOrbitAtEpoch } from '../src/orbit';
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


  it('reports WGS84 ellipsoid cell weights and a geodesic area residual', () => {
    const grid = sampleWgs84PolygonArea(square, 0.25);
    expect(grid.geodesicAreaM2).toBeGreaterThan(0);
    expect(grid.estimatedAreaM2).toBe(grid.estimatedAreaWeight);
    expect(Number.isFinite(grid.areaErrorPercent)).toBe(true);
    expect(Math.abs(grid.areaErrorPercent!)).toBeLessThan(3);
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

  it('samples a north-polar cap across all longitudes', () => {
    const polar: Wgs84Polygon = {
      type: 'Polygon', crs: 'WGS84',
      coordinates: [[
        [-180, 80], [-90, 80], [0, 80], [90, 80], [180, 80], [-180, 80],
      ]],
    };
    expect(validateWgs84Polygon(polar).valid).toBe(true);
    const grid = sampleWgs84PolygonArea(polar, 1);
    expect(grid.sampleCount).toBeGreaterThan(0);
    expect(grid.samples.some(point => point.latitudeDeg > 89)).toBe(true);
    expect(grid.samples.every(point => point.latitudeDeg >= 80 && point.latitudeDeg < 90)).toBe(true);
  });

  it('matches an independent GeographicLib WGS84 polar-cap area fraction', () => {
    // Densify the 80-degree parallel so the GeoJSON's great-circle edges
    // approximate the analytic latitude boundary rather than a four-edge cap.
    const boundary = Array.from({ length: 73 }, (_, index) =>
      [-180 + index * 5, 80] as const,
    );
    boundary.push([-180, 80]);
    const polar: Wgs84Polygon = {
      type: 'Polygon', crs: 'WGS84',
      coordinates: [boundary],
    };
    const grid = sampleWgs84PolygonArea(polar, 0.25);
    const measured = calculateRegionalCoveragePercent(
      grid, { latitudeDeg: 90, longitudeDeg: 0 }, 5,
    ).coveragePercent;
    const analyticWgs84 = 100 * 977919962328.625 / 3903726002941.375;
    expect(measured).toBeCloseTo(analyticWgs84, 2);
  });

  it('samples a south-polar cap and rejects ambiguous global winding', () => {
    const polar: Wgs84Polygon = {
      type: 'Polygon', crs: 'WGS84',
      coordinates: [[
        [-180, -80], [-90, -80], [0, -80], [90, -80], [180, -80], [-180, -80],
      ]],
    };
    const grid = sampleWgs84PolygonArea(polar, 1);
    expect(grid.sampleCount).toBeGreaterThan(0);
    expect(grid.samples.some(point => point.latitudeDeg < -89)).toBe(true);
    const ambiguous: Wgs84Polygon = {
      type: 'Polygon', crs: 'WGS84',
      coordinates: [[
        [-180, -10], [-90, 10], [0, -10], [90, 10], [180, -10], [-180, -10],
      ]],
    };
    expect(() => validateWgs84Polygon(ambiguous)).toThrow(/ambiguous global longitude winding/i);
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


describe('regional coverage over an explicit orbital epoch', () => {
  const payload: Payload = {
    name: 'regional test camera', massKg: 1, powerW: 1, dataRateMbps: 1,
    fovDeg: 12, resolutionM: 10, dutyCyclePct: 1, focalLengthMm: 500, detectorPitchUm: 5,
  };

  it('reports instantaneous area coverage and threshold windows across a propagated timeline', () => {
    const epoch = new Date('2026-01-01T00:00:00.000Z');
    const orbit = orbitFromAltitude(550, 0);
    const first = sampleOrbitAtEpoch(orbit, 60, epoch, 30)[0];
    const lat = first.lla.lat, lon = first.lla.lon, delta = 0.15;
    const region: Wgs84Polygon = {
      type: 'Polygon', crs: 'WGS84',
      coordinates: [[
        [lon - delta, lat - delta], [lon + delta, lat - delta],
        [lon + delta, lat + delta], [lon - delta, lat + delta],
        [lon - delta, lat - delta],
      ]],
    };
    const result = regionalMissionCoverage(
      region, orbit, payload, 0, epoch, 180, 30, 50, 0.05,
    );
    expect(result.valid).toBe(true);
    expect(result.timeline).toHaveLength(7);
    expect(result.timeline[0].coveragePercent, JSON.stringify({ first: first.lla, region, timeline: result.timeline })).toBeGreaterThan(99);
    expect(result.maximumCoveragePercent).toBeGreaterThan(99);
    expect(result.minimumCoveragePercent).toBe(50);
    expect(result.accessWindows.length).toBeGreaterThan(0);
    expect(result.accessWindows[0].startCensored).toBe(true);
    expect(result.accessWindows[0].endCensored).toBe(false);
    expect(result.accessWindows[0].endSeconds).toBeGreaterThan(0);
    expect(result.accessWindows[0].endSeconds).toBeLessThan(30);
    expect(result.accessWindowEventToleranceSeconds).toBe(0.1);
    expect(result.accessWindowBoundaryMethod).toContain('Bisection refinement');
    expect(result.gridSpacingDeg).toBe(0.05);
    expect(result.areaSampleCount).toBeGreaterThan(0);
    expect(result.semantics).toContain('percentage');
  });

  it('requires an explicit meaningful coverage threshold and finite analysis duration', () => {
    const args = [
      square, orbitFromAltitude(550, 0), payload, 0,
      new Date('2026-01-01T00:00:00.000Z'), 60, 30,
    ] as const;
    expect(() => regionalMissionCoverage(...args, 0)).toThrow(/threshold/i);
    expect(() => regionalMissionCoverage(...args, 101)).toThrow(/threshold/i);
    expect(() => regionalMissionCoverage(square, orbitFromAltitude(550, 0), payload, 0, new Date('invalid'), 60, 30, 50)).toThrow(/epoch/i);
    expect(() => regionalMissionCoverage(square, orbitFromAltitude(550, 0), payload, 0, new Date('2026-01-01T00:00:00.000Z'), 60, 0, 50)).toThrow(/sample step/i);
    expect(() => regionalMissionCoverage(
      square, orbitFromAltitude(550, 0), payload, 0,
      new Date('2026-01-01T00:00:00.000Z'), 0, 30, 50,
    )).toThrow(/duration/i);
  });
});


describe('externally supplied regional coverage grid validation', () => {
  const validGrid = sampleWgs84PolygonArea(square, 0.5);

  it('rejects non-finite or out-of-range sample coordinates and non-positive weights', () => {
    const invalidSamples = [
      { ...validGrid, samples: [{ latitudeDeg: Number.NaN, longitudeDeg: 0, areaWeight: 1 }] },
      { ...validGrid, samples: [{ latitudeDeg: 91, longitudeDeg: 0, areaWeight: 1 }] },
      { ...validGrid, samples: [{ latitudeDeg: 0, longitudeDeg: 181, areaWeight: 1 }] },
      { ...validGrid, samples: [{ latitudeDeg: 0, longitudeDeg: 0, areaWeight: 0 }] },
      { ...validGrid, samples: [{ latitudeDeg: 0, longitudeDeg: 0, areaWeight: Number.POSITIVE_INFINITY }] },
    ];
    for (const grid of invalidSamples) {
      expect(() => calculateRegionalCoveragePercent(grid, { latitudeDeg: 0, longitudeDeg: 0 }, 5)).toThrow(/sample|grid/i);
    }
  });

  it('rejects a grid whose declared sample count or area weight does not match its samples', () => {
    expect(() => calculateRegionalCoveragePercent(
      { ...validGrid, sampleCount: validGrid.sampleCount + 1 },
      { latitudeDeg: 0, longitudeDeg: 0 }, 5,
    )).toThrow(/sample count/i);
    expect(() => calculateRegionalCoveragePercent(
      { ...validGrid, estimatedAreaWeight: validGrid.estimatedAreaWeight + 1 },
      { latitudeDeg: 0, longitudeDeg: 0 }, 5,
    )).toThrow(/area weight/i);
  });
});

describe('WGS84 ellipsoidal geodesic polygon area', () => {
  it('matches independent GeographicLib 2.1 reference areas and perimeters', async () => {
    const { calculateWgs84GeodesicPolygonArea } = await import('../src/regionalCoverage');
    const references: Array<{ polygon: Wgs84Polygon; areaM2: number; perimeterM: number }> = [
      {
        polygon: { type: 'Polygon', crs: 'WGS84', coordinates: [[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]] },
        areaM2: 49238887518.55441,
        perimeterM: 887508.1464246658,
      },
      {
        polygon: { type: 'Polygon', crs: 'WGS84', coordinates: [[[170, 10], [-170, 10], [-170, 20], [170, 20], [170, 10]]] },
        areaM2: 2396553402237.116,
        perimeterM: 6497155.785439912,
      },
      {
        polygon: { type: 'Polygon', crs: 'WGS84', coordinates: [[[-135, 80], [-45, 80], [45, 80], [135, 80], [-135, 80]]] },
        areaM2: 2507270031169.875,
        perimeterM: 6301599.963614223,
      },
      {
        polygon: { type: 'Polygon', crs: 'WGS84', coordinates: [[[-5, 40], [0, 40], [0, 45], [-2, 43], [-5, 45], [-5, 40]]] },
        areaM2: 183765184470.3706,
        perimeterM: 2139290.209700511,
      },
    ];
    for (const reference of references) {
      const result = calculateWgs84GeodesicPolygonArea(reference.polygon);
      expect(Math.abs(result.areaM2 - reference.areaM2) / reference.areaM2).toBeLessThan(1e-12);
      expect(Math.abs(result.perimeterM - reference.perimeterM)).toBeLessThan(1e-6);
      expect(result.ellipsoid).toBe('WGS84');
    }
  });

  it('quantifies sampled-grid convergence against the WGS84 geodesic polygon area', () => {
    const offsetSquare: Wgs84Polygon = {
      type: 'Polygon', crs: 'WGS84',
      coordinates: [[
        [-2.13, -1.13], [2.07, -1.13], [2.07, 1.08],
        [-2.13, 1.08], [-2.13, -1.13],
      ]],
    };
    const coarse = sampleWgs84PolygonArea(offsetSquare, 1);
    const medium = sampleWgs84PolygonArea(offsetSquare, 0.5);
    const fine = sampleWgs84PolygonArea(offsetSquare, 0.1);
    const error = (grid: ReturnType<typeof sampleWgs84PolygonArea>) => Math.abs(grid.areaErrorPercent ?? Number.POSITIVE_INFINITY);
    expect(error(coarse)).toBeGreaterThan(5);
    expect(error(fine)).toBeLessThan(error(coarse));
    expect(error(fine)).toBeLessThan(2);
    expect(medium.geodesicAreaM2).toBe(coarse.geodesicAreaM2);
    expect(fine.geodesicAreaM2).toBe(coarse.geodesicAreaM2);
  });

  it('measures grid convergence on antimeridian and concave regional polygons', () => {
    const antimeridian: Wgs84Polygon = {
      type: 'Polygon', crs: 'WGS84',
      coordinates: [[[179, -1], [-179, -1], [-179, 1], [179, 1], [179, -1]]],
    };
    const concave: Wgs84Polygon = {
      type: 'Polygon', crs: 'WGS84',
      coordinates: [[[-5, 40], [0, 40], [0, 45], [-2, 43], [-5, 45], [-5, 40]]],
    };

    const antimeridianGrid = sampleWgs84PolygonArea(antimeridian, 0.25);
    expect(Math.abs(antimeridianGrid.areaErrorPercent ?? Number.POSITIVE_INFINITY)).toBeLessThan(0.05);

    const coarse = sampleWgs84PolygonArea(concave, 1);
    const medium = sampleWgs84PolygonArea(concave, 0.5);
    const fine = sampleWgs84PolygonArea(concave, 0.1);
    const error = (grid: ReturnType<typeof sampleWgs84PolygonArea>) =>
      Math.abs(grid.areaErrorPercent ?? Number.POSITIVE_INFINITY);
    expect(error(coarse)).toBeGreaterThan(4);
    expect(error(medium)).toBeLessThan(error(coarse));
    expect(error(fine)).toBeLessThan(1);
    expect(fine.geodesicAreaM2).toBe(coarse.geodesicAreaM2);
  });

  it('quantifies the holed-polygon grid at a boundary-aligned refinement spacing', () => {
    const withHole: Wgs84Polygon = {
      type: 'Polygon', crs: 'WGS84',
      coordinates: [
        square.coordinates[0],
        [[-0.25, -0.25], [0.25, -0.25], [0.25, 0.25], [-0.25, 0.25], [-0.25, -0.25]],
      ],
    };
    const grid = sampleWgs84PolygonArea(withHole, 0.25);
    expect(grid.geodesicAreaM2).toBeGreaterThan(0);
    expect(grid.estimatedAreaM2).toBeGreaterThan(0);
    expect(Math.abs(grid.areaErrorPercent ?? Number.POSITIVE_INFINITY)).toBeLessThan(0.1);
  });

  it('subtracts holes and is invariant to ring orientation', async () => {
    const { calculateWgs84GeodesicPolygonArea } = await import('../src/regionalCoverage');
    const outer: Wgs84Polygon = {
      type: 'Polygon', crs: 'WGS84',
      coordinates: [
        [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]],
        [[-0.25, -0.25], [0.25, -0.25], [0.25, 0.25], [-0.25, 0.25], [-0.25, -0.25]],
      ],
    };
    const reversed: Wgs84Polygon = {
      ...outer,
      coordinates: outer.coordinates.map(ring => [...ring].reverse()),
    };
    const a = calculateWgs84GeodesicPolygonArea(outer);
    const b = calculateWgs84GeodesicPolygonArea(reversed);
    expect(a.areaM2).toBeGreaterThan(0);
    expect(a.areaM2).toBeLessThan(calculateWgs84GeodesicPolygonArea(square).areaM2);
    expect(b.areaM2).toBeCloseTo(a.areaM2, 2);
  });
});
