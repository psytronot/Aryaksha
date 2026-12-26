import { validateStateVector } from './stateContract';
import * as satellite from 'satellite.js';

export type Tracking = {
  satrec: any;
  epoch: Date;
  name: string;
  source: string;
  catalogNumber: string;
  tleLine1: string;
  tleLine2: string;
  sourceIdentity: string;
  checksumStatus: 'VALIDATED' | 'NOT_PROVIDED';
  operationMode: 'IMPROVED' | 'AFSPC';
  propagationRegime: 'NEAR_EARTH' | 'DEEP_SPACE';
  gravityModel: 'WGS72';
};

const lib = () => satellite as any;

const SGP4_ERROR_DESCRIPTIONS: Record<number, string> = {
  0: 'No error.',
  1: 'Mean eccentricity is outside the supported range [0, 1).',
  2: 'Mean motion is less than or equal to zero.',
  3: 'Perturbed eccentricity is outside the supported range [0, 1).',
  4: 'Semi-latus rectum is negative.',
  5: 'Epoch elements are sub-orbital.',
  6: 'Satellite has decayed.',
};

/** Standard Vallado SGP4 propagation error descriptions. */
export function sgp4ErrorDescription(errorCode: number): string {
  if (!Number.isInteger(errorCode)) return 'Unknown SGP4 error code.';
  return SGP4_ERROR_DESCRIPTIONS[errorCode] ?? `Unknown SGP4 error code ${errorCode}.`;
}

function validateTleChecksum(line: string, lineNumber: 1 | 2) {
  const checksumCharacter = line[68];
  if (!/^[0-9]$/.test(checksumCharacter || '')) {
    throw new Error(`TLE line ${lineNumber} has no numeric checksum in column 69.`);
  }
  const checksum = [...line.slice(0, 68)].reduce((sum, character) => {
    if (/^[0-9]$/.test(character)) return sum + Number(character);
    return sum + (character === '-' ? 1 : 0);
  }, 0) % 10;
  if (checksum !== Number(checksumCharacter)) {
    throw new Error(`TLE line ${lineNumber} checksum mismatch (expected ${checksum}, received ${checksumCharacter}).`);
  }
}

export function parseTle(name: string, l1: string, l2: string): Tracking {
  const line1 = l1.trim();
  const line2 = l2.trim();
  if (!line1 || !line2) throw new Error('Both TLE lines are required.');
  if (!line1.startsWith('1 ') || !line2.startsWith('2 ')) {
    throw new Error('Invalid TLE format: line 1 must start with 1 and line 2 with 2.');
  }
  let checksumStatus: 'VALIDATED' | 'NOT_PROVIDED';
  if (line1.length === 69 && line2.length === 69) {
    validateTleChecksum(line1, 1);
    validateTleChecksum(line2, 2);
    checksumStatus = 'VALIDATED';
  } else if (line1.length === 68 && line2.length === 68) {
    checksumStatus = 'NOT_PROVIDED';
  } else {
    throw new Error('TLE lines must each contain 68 columns (checksum omitted by source) or 69 columns (checksum present).');
  }
  const catalogNumber1 = line1.slice(2, 7).trim();
  const catalogNumber2 = line2.slice(2, 7).trim();
  if (!catalogNumber1 || catalogNumber1 !== catalogNumber2) {
    throw new Error('TLE line 1 and line 2 catalog numbers do not match.');
  }

  const s = lib();
  const satrec = s.twoline2satrec(line1, line2);
  if (satrec.operationmode !== 'i' && satrec.operationmode !== 'a') {
    throw new Error('SGP4 library returned an unsupported operation mode.');
  }
  const operationMode = satrec.operationmode === 'a' ? 'AFSPC' : 'IMPROVED';
  if (satrec.method !== 'n' && satrec.method !== 'd') throw new Error('SGP4 library returned an unsupported propagation regime.');
  const propagationRegime = satrec.method === 'd' ? 'DEEP_SPACE' : 'NEAR_EARTH';
  if (satrec.error && satrec.error !== 0) {
    throw new Error(`TLE rejected by SGP4 parser (code ${satrec.error}): ${sgp4ErrorDescription(satrec.error)} Check the epoch, checksum and orbital fields.`);
  }
  const epoch = new Date((Number(satrec.jdsatepoch) - 2440587.5) * 86400000);
  if (!Number.isFinite(epoch.getTime())) throw new Error('Invalid TLE epoch.');

  return {
    satrec,
    epoch,
    name: name || 'TLE Satellite',
    source: 'Manual TLE · SGP4',
    catalogNumber: catalogNumber1,
    tleLine1: line1,
    tleLine2: line2,
    sourceIdentity: `NORAD ${catalogNumber1} · TLE epoch ${epoch.toISOString()} · checksum ${checksumStatus} · SGP4 ${operationMode} · ${propagationRegime} · gravity WGS72`,
    checksumStatus,
    operationMode,
    propagationRegime,
    gravityModel: 'WGS72',
  };
}

export function propagateSgp4(t: Tracking, date: Date) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
    throw new Error('SGP4 propagation epoch must be a valid Date.');
  }
  const s = lib();
  const result = s.propagate(t.satrec, date);
  const errorCode = Number(t.satrec?.error ?? 0);
  if (errorCode !== 0) {
    throw new Error(`SGP4 propagation failed (code ${errorCode}): ${sgp4ErrorDescription(errorCode)}`);
  }
  if (!result?.position || !result?.velocity) {
    throw new Error(`SGP4 propagation failed (code unknown): ${sgp4ErrorDescription(Number.NaN)}`);
  }
  const geo = s.eciToGeodetic(result.position, s.gstime(date));
  const r = [result.position.x, result.position.y, result.position.z];
  const v = [result.velocity.x, result.velocity.y, result.velocity.z];
  const stateVector = validateStateVector({
    positionKm: r,
    velocityKmS: v,
    frame: 'TEME',
    timeScale: 'UTC',
    epoch: date.toISOString(),
  }, 'sgp4');
  return {
    r,
    v,
    frame: 'TEME' as const,
    timeScale: 'UTC' as const,
    positionUnit: 'km' as const,
    velocityUnit: 'km/s' as const,
    stateVector,
    catalogNumber: t.catalogNumber,
    tleEpoch: t.epoch.toISOString(),
    sourceIdentity: t.sourceIdentity,
    checksumStatus: t.checksumStatus,
    operationMode: t.operationMode,
    propagationRegime: t.propagationRegime,
    gravityModel: t.gravityModel,
    stateEpoch: date.toISOString(),
    lla: {
      lat: (geo.latitude * 180) / Math.PI,
      lon: (geo.longitude * 180) / Math.PI,
      alt: geo.height,
    },
  };
}

export type Sgp4SamplePoint = ReturnType<typeof propagateSgp4> & { t: number };
export type Sgp4SampleFailure = { t: number; message: string };
export type Sgp4SamplingResult = {
  points: Sgp4SamplePoint[];
  failures: Sgp4SampleFailure[];
  requestedSamples: number;
  successfulSamples: number;
  failedSamples: number;
  complete: boolean;
};

export function sampleSgp4Detailed(t: Tracking, duration: number, step = 60): Sgp4SamplingResult {
  if (!Number.isFinite(duration) || duration < 0) {
    throw new Error('SGP4 sampling duration must be a finite non-negative number.');
  }
  if (!Number.isFinite(step) || step <= 0) {
    throw new Error('SGP4 sampling step must be a finite positive number.');
  }
  if (!(t?.epoch instanceof Date) || !Number.isFinite(t.epoch.getTime())) {
    throw new Error('SGP4 sampling requires a valid TLE epoch.');
  }

  const increment = Math.min(step, duration || step);
  const requestedSamples = Math.floor(duration / increment + 1e-9) + 1;
  if (!Number.isSafeInteger(requestedSamples) || requestedSamples > 100_000) {
    throw new Error('SGP4 request exceeds the 100,000-sample budget; increase the sample step or reduce duration.');
  }
  const points: Sgp4SamplePoint[] = [];
  const failures: Sgp4SampleFailure[] = [];

  for (let index = 0; index < requestedSamples; index += 1) {
    const sec = Math.min(duration, index * increment);
    try {
      points.push({
        t: sec,
        ...propagateSgp4(t, new Date(t.epoch.getTime() + sec * 1000)),
      });
    } catch (error) {
      failures.push({
        t: sec,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return {
    points,
    failures,
    requestedSamples,
    successfulSamples: points.length,
    failedSamples: failures.length,
    complete: failures.length === 0,
  };
}

export function sampleSgp4(t: Tracking, duration: number, step = 60) {
  // Backwards-compatible points-only API. New consumers should use
  // sampleSgp4Detailed so partial trajectories cannot hide failed samples.
  return sampleSgp4Detailed(t, duration, step).points;
}


export interface SubPoint {
  lat: number;
  lon: number;
  alt: number;
  epoch: number;
}

export type GroundTrackSegment = SubPoint[];

/**
 * Split a longitude/latitude trajectory into independent equirectangular
 * sub-paths at the antimeridian. Boundary points are interpolated on both
 * map edges so renderers can draw each segment without a wraparound streak.
 *
 * Input longitude must use the conventional [-180, 180] degree range.
 */
export function generateContinuousGroundTrack(points: SubPoint[]): GroundTrackSegment[] {
  if (!Array.isArray(points)) throw new Error('Ground-track points must be an array.');
  if (points.length === 0) return [];
  for (const [index, point] of points.entries()) {
    if (!point || ![point.lat, point.lon, point.alt, point.epoch].every(Number.isFinite)) {
      throw new Error(`Ground-track point ${index + 1} must contain finite latitude, longitude, altitude and epoch values.`);
    }
    if (point.lat < -90 || point.lat > 90) throw new Error(`Ground-track point ${index + 1} latitude must be in [-90, 90] degrees.`);
    if (point.lon < -180 || point.lon > 180) throw new Error(`Ground-track point ${index + 1} longitude must be in [-180, 180] degrees.`);
  }

  const segments: GroundTrackSegment[] = [];
  let currentSegment: GroundTrackSegment = [{ ...points[0] }];

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];

    if (Math.abs(curr.lon - prev.lon) > 180) {
      const distanceToEdgePrev = 180 - Math.abs(prev.lon);
      const distanceToEdgeCurr = 180 - Math.abs(curr.lon);
      const distanceTotal = distanceToEdgePrev + distanceToEdgeCurr;
      const fraction = distanceTotal > 0 ? distanceToEdgePrev / distanceTotal : 0.5;
      const crossPoint: SubPoint = {
        lat: prev.lat + fraction * (curr.lat - prev.lat),
        lon: prev.lon >= 0 ? 180 : -180,
        alt: prev.alt + fraction * (curr.alt - prev.alt),
        epoch: prev.epoch + fraction * (curr.epoch - prev.epoch),
      };

      currentSegment.push(crossPoint);
      segments.push(currentSegment);

      currentSegment = [{
        ...crossPoint,
        lon: crossPoint.lon === 180 ? -180 : 180,
      }];
    }

    currentSegment.push({ ...curr });
  }

  if (currentSegment.length > 0) segments.push(currentSegment);
  return segments;
}

export function sgp4Summary(t: Tracking) {
  const s = t.satrec;
  const n = Number(s.no_kozai);
  if (!Number.isFinite(n) || n <= 0) throw new Error('Invalid TLE mean motion.');
  const mu = 398600.8;
  const period = (2 * Math.PI * 60) / n;
  const a = Math.cbrt(mu / (n / 60) ** 2);
  const e = Number(s.ecco);
  const inclinationRad = Number(s.inclo);
  if (!Number.isFinite(e) || e < 0 || e >= 1) throw new Error('Invalid SGP4 eccentricity for elliptic orbital summary.');
  if (!Number.isFinite(inclinationRad) || inclinationRad < 0 || inclinationRad > Math.PI) throw new Error('Invalid SGP4 inclination.');
  const energy = -mu / (2 * a);
  const h = Math.sqrt(mu * a * (1 - e * e));
  return {
    period,
    a,
    e,
    i: (inclinationRad * 180) / Math.PI,
    rp: a * (1 - e),
    ra: a * (1 + e),
    energy,
    h,
  };
}
