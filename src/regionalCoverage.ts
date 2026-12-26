import * as GeographicLib from 'geographiclib-geodesic';

/**
 * Deterministic WGS84 lon/lat polygon validation and sampled area coverage.
 *
 * This is a spherical screening model, not a geodesic GIS engine. Coordinates
 * are GeoJSON order [longitude, latitude] in degrees. Rings must be closed.
 */
export type Wgs84Position = readonly [longitudeDeg: number, latitudeDeg: number];
export type Wgs84Polygon = {
  type: 'Polygon';
  crs: 'WGS84';
  coordinates: readonly (readonly Wgs84Position[])[];
};
export type PolygonCoverageSample = {
  latitudeDeg: number;
  longitudeDeg: number;
  areaWeight: number;
};
export type PolygonCoverageGrid = {
  samples: PolygonCoverageSample[];
  spacingDeg: number;
  sampleCount: number;
  estimatedAreaWeight: number;
  geodesicAreaM2?: number;
  estimatedAreaM2?: number;
  areaErrorPercent?: number;
};

type XY = { x: number; y: number };
const EPS = 1e-10;
const MAX_GRID_SAMPLES = 100_000;

function unwrapRing(ring: readonly Wgs84Position[]): XY[] {
  const result: XY[] = [];
  let previous = ring[0][0];
  result.push({ x: previous, y: ring[0][1] });
  for (let index = 1; index < ring.length; index += 1) {
    let longitude = ring[index][0];
    while (longitude - previous > 180) longitude -= 360;
    while (longitude - previous < -180) longitude += 360;
    result.push({ x: longitude, y: ring[index][1] });
    previous = longitude;
  }
  return result;
}

function cross(a: XY, b: XY, c: XY): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}
function onSegment(a: XY, b: XY, p: XY): boolean {
  return Math.abs(cross(a, b, p)) <= EPS
    && p.x >= Math.min(a.x, b.x) - EPS && p.x <= Math.max(a.x, b.x) + EPS
    && p.y >= Math.min(a.y, b.y) - EPS && p.y <= Math.max(a.y, b.y) + EPS;
}
function segmentsIntersect(a: XY, b: XY, c: XY, d: XY): boolean {
  const abC = cross(a, b, c), abD = cross(a, b, d);
  const cdA = cross(c, d, a), cdB = cross(c, d, b);
  if (((abC > EPS && abD < -EPS) || (abC < -EPS && abD > EPS))
    && ((cdA > EPS && cdB < -EPS) || (cdA < -EPS && cdB > EPS))) return true;
  return (Math.abs(abC) <= EPS && onSegment(a, b, c))
    || (Math.abs(abD) <= EPS && onSegment(a, b, d))
    || (Math.abs(cdA) <= EPS && onSegment(c, d, a))
    || (Math.abs(cdB) <= EPS && onSegment(c, d, b));
}
function toUnitVector(point: XY): [number, number, number] {
  const latitude = point.y * Math.PI / 180;
  const longitude = point.x * Math.PI / 180;
  const cosLatitude = Math.cos(latitude);
  return [cosLatitude * Math.cos(longitude), cosLatitude * Math.sin(longitude), Math.sin(latitude)];
}
function dot3(a: readonly number[], b: readonly number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross3(a: readonly number[], b: readonly number[]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function angularDistance(a: readonly number[], b: readonly number[]): number {
  const cross = cross3(a, b);
  return Math.atan2(Math.hypot(...cross), Math.max(-1, Math.min(1, dot3(a, b))));
}
/** Spherical winding-number containment; supports antimeridian and polar-cap rings. */
function pointInRing(point: XY, ring: readonly XY[]): boolean {
  const p = toUnitVector(point);
  const vectors = ring.map(toUnitVector);
  let winding = 0;
  for (let index = 0; index < vectors.length - 1; index += 1) {
    const a = vectors[index], b = vectors[index + 1];
    const edge = angularDistance(a, b);
    if (Math.abs(angularDistance(a, p) + angularDistance(p, b) - edge) <= 1e-9) return true;
    const numerator = dot3(p, cross3(a, b));
    const denominator = dot3(a, b) - dot3(p, a) * dot3(p, b);
    winding += Math.atan2(numerator, denominator);
  }
  return Math.abs(winding) > Math.PI;
}
function validateRing(ring: readonly Wgs84Position[], label: string): XY[] {
  if (!Array.isArray(ring) || ring.length < 4) throw new Error(`${label} must contain at least four positions including closure.`);
  for (const [index, position] of ring.entries()) {
    if (!Array.isArray(position) || position.length !== 2
      || !position.every(Number.isFinite)) throw new Error(`${label} position ${index + 1} must be [longitude, latitude] finite degrees.`);
    const [lon, lat] = position;
    if (lon < -180 || lon > 180 || lat < -90 || lat > 90) {
      throw new Error(`${label} position ${index + 1} is outside WGS84 longitude/latitude bounds.`);
    }
  }
  const first = ring[0], last = ring[ring.length - 1];
  if (Math.abs(first[0] - last[0]) > EPS || Math.abs(first[1] - last[1]) > EPS) {
    throw new Error(`${label} must be closed (first and last positions must match).`);
  }
  const xy = unwrapRing(ring);
  const distinct = new Set(xy.slice(0, -1).map(p => `${p.x.toFixed(9)},${p.y.toFixed(9)}`));
  if (distinct.size < 3) throw new Error(`${label} must contain at least three distinct vertices.`);
  const minX = Math.min(...xy.map(p => p.x)), maxX = Math.max(...xy.map(p => p.x));
  const spansGlobe = maxX - minX >= 360 - EPS;
  const enclosesNorthPole = spansGlobe && xy.slice(0, -1).every(point => point.y > 0);
  const enclosesSouthPole = spansGlobe && xy.slice(0, -1).every(point => point.y < 0);
  if (spansGlobe && !enclosesNorthPole && !enclosesSouthPole) {
    throw new Error(`${label} has ambiguous global longitude winding; split it into unambiguous polygons.`);
  }
  for (let i = 0; i < xy.length - 1; i += 1) {
    for (let j = i + 1; j < xy.length - 1; j += 1) {
      if (j === i + 1 || (i === 0 && j === xy.length - 2)) continue;
      if (segmentsIntersect(xy[i], xy[i + 1], xy[j], xy[j + 1])) {
        throw new Error(`${label} must not self-intersect.`);
      }
    }
  }
  return xy;
}

function alignRingTo(ring: readonly XY[], referenceLongitude: number): XY[] {
  const centre = (Math.min(...ring.map(p => p.x)) + Math.max(...ring.map(p => p.x))) / 2;
  const shift = 360 * Math.round((referenceLongitude - centre) / 360);
  return ring.map(p => ({ x: p.x + shift, y: p.y }));
}

/** Validate ring closure, bounds, self-intersections and hole containment. */
export function validateWgs84Polygon(polygon: Wgs84Polygon): { valid: true; ringCount: number } {
  if (!polygon || polygon.type !== 'Polygon' || polygon.crs !== 'WGS84'
    || !Array.isArray(polygon.coordinates) || polygon.coordinates.length === 0) {
    throw new Error('Regional target must be a WGS84 GeoJSON Polygon with at least one ring.');
  }
  const rings = polygon.coordinates.map((ring, index) => validateRing(ring, index === 0 ? 'Outer ring' : `Hole ${index}`));
  const outer = rings[0];
  const outerCentre = (Math.min(...outer.map(p => p.x)) + Math.max(...outer.map(p => p.x))) / 2;
  for (let index = 1; index < rings.length; index += 1) {
    const hole = alignRingTo(rings[index], outerCentre);
    if (!pointInRing(hole[0], outer)) throw new Error(`Hole ${index} must lie inside the outer ring.`);
    for (let i = 0; i < hole.length - 1; i += 1) {
      for (let j = 0; j < outer.length - 1; j += 1) {
        if (segmentsIntersect(hole[i], hole[i + 1], outer[j], outer[j + 1])) {
          throw new Error(`Hole ${index} must not intersect the outer ring.`);
        }
      }
    }
    for (let other = 1; other < index; other += 1) {
      const prior = alignRingTo(rings[other], outerCentre);
      if (pointInRing(hole[0], prior) || pointInRing(prior[0], hole)
        || hole.slice(0, -1).some((p, i) => prior.slice(0, -1).some((q, j) =>
          segmentsIntersect(p, hole[i + 1], q, prior[j + 1])))) {
        throw new Error('Polygon holes must not overlap or contain one another.');
      }
    }
  }
  return { valid: true, ringCount: rings.length };
}

export type Wgs84GeodesicPolygonArea = {
  areaM2: number;
  perimeterM: number;
  outerAreaM2: number;
  holeAreaM2: number;
  ringCount: number;
  ellipsoid: 'WGS84';
  algorithm: 'GeographicLib 2.2.0';
};

/**
 * Compute polygon area and perimeter on the WGS84 ellipsoid using Karney's
 * GeographicLib geodesic polygon accumulator. Hole areas are subtracted and
 * all boundary perimeters are included.
 */
export function calculateWgs84GeodesicPolygonArea(
  polygon: Wgs84Polygon,
): Wgs84GeodesicPolygonArea {
  validateWgs84Polygon(polygon);
  const ringResults = polygon.coordinates.map((ring, ringIndex) => {
    const accumulator = GeographicLib.Geodesic.WGS84.Polygon(false);
    for (const [index, [longitude, latitude]] of ring.entries()) {
      if (index === ring.length - 1) continue; // closure is applied by Compute()
      accumulator.AddPoint(latitude, longitude);
    }
    const result = accumulator.Compute(false, true);
    if (!Number.isFinite(result.area) || !Number.isFinite(result.perimeter)
      || result.perimeter <= 0) {
      throw new Error(`WGS84 geodesic area calculation failed for polygon ring ${ringIndex + 1}.`);
    }
    return { areaM2: Math.abs(result.area!), perimeterM: result.perimeter };
  });
  const outerAreaM2 = ringResults[0].areaM2;
  const holeAreaM2 = ringResults.slice(1).reduce((sum, ring) => sum + ring.areaM2, 0);
  if (outerAreaM2 <= 0 || holeAreaM2 >= outerAreaM2) {
    throw new Error('WGS84 polygon holes must have a combined geodesic area smaller than the outer ring.');
  }
  const areaM2 = outerAreaM2 - holeAreaM2;
  const perimeterM = ringResults.reduce((sum, ring) => sum + ring.perimeterM, 0);
  if (![areaM2, perimeterM].every(Number.isFinite) || areaM2 <= 0 || perimeterM <= 0) {
    throw new Error('WGS84 geodesic polygon result must have positive finite area and perimeter.');
  }
  return {
    areaM2,
    perimeterM,
    outerAreaM2,
    holeAreaM2,
    ringCount: ringResults.length,
    ellipsoid: 'WGS84',
    algorithm: 'GeographicLib 2.2.0',
  };
}

const WGS84_SEMI_MAJOR_M = 6378137;
const WGS84_FLATTENING = 1 / 298.257223563;
const WGS84_E2 = WGS84_FLATTENING * (2 - WGS84_FLATTENING);

function ellipsoidAreaPrimitive(latitudeRad: number): number {
  const eccentricity = Math.sqrt(WGS84_E2);
  const u = Math.sin(latitudeRad);
  return WGS84_SEMI_MAJOR_M ** 2 * (1 - WGS84_E2)
    * (u / (2 * (1 - WGS84_E2 * u * u)) + Math.atanh(eccentricity * u) / (2 * eccentricity));
}

/** Exact WGS84 ellipsoid area of one equal-angle longitude/latitude cell. */
function wgs84CellAreaM2(latitudeCentreDeg: number, spacingDeg: number): number {
  const halfStep = spacingDeg * Math.PI / 360;
  const centre = latitudeCentreDeg * Math.PI / 180;
  const south = Math.max(-Math.PI / 2, centre - halfStep);
  const north = Math.min(Math.PI / 2, centre + halfStep);
  const longitudeWidth = spacingDeg * Math.PI / 180;
  return longitudeWidth * (ellipsoidAreaPrimitive(north) - ellipsoidAreaPrimitive(south));
}

/**
 * Build an equal-angle grid of cell-centre samples. Each sample is weighted by
 * the exact WGS84 ellipsoid area of its latitude/longitude cell; boundary
 * inclusion remains a centre-sampling approximation at the declared spacing.
 */
export function sampleWgs84PolygonArea(
  polygon: Wgs84Polygon,
  spacingDeg = 0.1,
): PolygonCoverageGrid {
  validateWgs84Polygon(polygon);
  if (!Number.isFinite(spacingDeg) || spacingDeg < 0.01 || spacingDeg > 2) {
    throw new Error('Coverage grid spacing must be between 0.01 and 2 degrees.');
  }
  const rings = polygon.coordinates.map(unwrapRing);
  const outer = rings[0];
  const reference = (Math.min(...outer.map(p => p.x)) + Math.max(...outer.map(p => p.x))) / 2;
  const aligned = rings.map((ring, index) => index === 0 ? ring : alignRingTo(ring, reference));
  let minX = Math.min(...outer.map(p => p.x)), maxX = Math.max(...outer.map(p => p.x));
  let minY = Math.min(...outer.map(p => p.y)), maxY = Math.max(...outer.map(p => p.y));
  const longitudeSpan = maxX - minX;
  const northPolarCap = longitudeSpan >= 360 - EPS && outer.slice(0, -1).every(point => point.y > 0);
  const southPolarCap = longitudeSpan >= 360 - EPS && outer.slice(0, -1).every(point => point.y < 0);
  if (northPolarCap || southPolarCap) {
    minX = -180;
    maxX = 180;
    if (northPolarCap) maxY = 90;
    if (southPolarCap) minY = -90;
  }
  const estimatedCandidates = Math.ceil((maxX - minX) / spacingDeg) * Math.ceil((maxY - minY) / spacingDeg);
  if (!Number.isFinite(estimatedCandidates) || estimatedCandidates > MAX_GRID_SAMPLES * 8) {
    throw new Error('Coverage polygon is too large for the requested grid spacing; use a coarser spacing.');
  }
  const samples: PolygonCoverageSample[] = [];
  let estimatedAreaWeight = 0;
  for (let lat = minY + spacingDeg / 2; lat < maxY; lat += spacingDeg) {
    const weight = wgs84CellAreaM2(lat, spacingDeg);
    for (let lon = minX + spacingDeg / 2; lon < maxX; lon += spacingDeg) {
      const point = { x: lon, y: lat };
      if (!pointInRing(point, aligned[0])) continue;
      if (aligned.slice(1).some(hole => pointInRing(point, hole))) continue;
      samples.push({ latitudeDeg: lat, longitudeDeg: ((lon + 180) % 360 + 360) % 360 - 180, areaWeight: weight });
      estimatedAreaWeight += weight;
      if (samples.length > MAX_GRID_SAMPLES) {
        throw new Error(`Coverage grid exceeds the ${MAX_GRID_SAMPLES} sample safety limit; use a coarser spacing.`);
      }
    }
  }
  if (samples.length === 0 || estimatedAreaWeight <= 0) {
    throw new Error('Coverage grid produced no area samples; reduce grid spacing or check polygon size.');
  }
  const geodesicAreaM2 = calculateWgs84GeodesicPolygonArea(polygon).areaM2;
  const areaErrorPercent = 100 * (estimatedAreaWeight - geodesicAreaM2) / geodesicAreaM2;
  return {
    samples,
    spacingDeg,
    sampleCount: samples.length,
    estimatedAreaWeight,
    geodesicAreaM2,
    estimatedAreaM2: estimatedAreaWeight,
    areaErrorPercent,
  };
}

function centralAngleDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const p1 = lat1 * toRad, p2 = lat2 * toRad;
  const dp = (lat2 - lat1) * toRad, dl = (lon2 - lon1) * toRad;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a))) / toRad;
}

/** Percentage of sampled polygon area within a spherical nadir-footprint radius. */
export function calculateRegionalCoveragePercent(
  grid: PolygonCoverageGrid,
  subSatellitePoint: { latitudeDeg: number; longitudeDeg: number },
  footprintCentralAngleDeg: number,
): { coveragePercent: number; coveredSampleCount: number; totalSampleCount: number } {
  if (!grid || !Array.isArray(grid.samples) || grid.samples.length === 0) {
    throw new Error('A non-empty validated regional coverage grid is required.');
  }
  if (!Number.isFinite(grid.spacingDeg) || grid.spacingDeg < 0.01 || grid.spacingDeg > 2) {
    throw new Error('Coverage grid spacing metadata must be finite and within the supported range.');
  }
  if (grid.sampleCount !== grid.samples.length) {
    throw new Error('Coverage grid sample count metadata must match the supplied samples.');
  }
  let declaredAreaWeight = 0;
  for (const [index, sample] of grid.samples.entries()) {
    if (!sample || ![sample.latitudeDeg, sample.longitudeDeg, sample.areaWeight].every(Number.isFinite)
      || sample.latitudeDeg < -90 || sample.latitudeDeg > 90
      || sample.longitudeDeg < -180 || sample.longitudeDeg > 180
      || sample.areaWeight <= 0) {
      throw new Error(`Coverage grid sample ${index + 1} must have finite WGS84 coordinates and a positive finite area weight.`);
    }
    declaredAreaWeight += sample.areaWeight;
  }
  if (!Number.isFinite(grid.estimatedAreaWeight) || grid.estimatedAreaWeight <= 0
    || Math.abs(declaredAreaWeight - grid.estimatedAreaWeight) > Math.max(1e-6, declaredAreaWeight * 1e-13)) {
    throw new Error('Coverage grid estimated area weight metadata must match the supplied sample weights.');
  }
  const { latitudeDeg, longitudeDeg } = subSatellitePoint;
  if (![latitudeDeg, longitudeDeg, footprintCentralAngleDeg].every(Number.isFinite)
    || latitudeDeg < -90 || latitudeDeg > 90 || longitudeDeg < -180 || longitudeDeg > 180
    || footprintCentralAngleDeg < 0 || footprintCentralAngleDeg > 180) {
    throw new Error('Sub-satellite coordinates and footprint angle must be valid finite degrees.');
  }
  let total = 0, covered = 0, coveredSampleCount = 0;
  for (const sample of grid.samples) {
    total += sample.areaWeight;
    if (centralAngleDeg(latitudeDeg, longitudeDeg, sample.latitudeDeg, sample.longitudeDeg) <= footprintCentralAngleDeg) {
      covered += sample.areaWeight;
      coveredSampleCount += 1;
    }
  }
  if (total <= 0) throw new Error('Coverage grid has no positive area weight.');
  return { coveragePercent: Math.min(100, Math.max(0, 100 * covered / total)), coveredSampleCount, totalSampleCount: grid.samples.length };
}
