export type EarthOrientationRecord = {
  /** Modified Julian Date at 00:00 UTC. */
  mjdUtc: number;
  /** IERS polar motion x coordinate, arcseconds. */
  xpArcsec: number;
  /** IERS polar motion y coordinate, arcseconds. */
  ypArcsec: number;
  /** UT1 - UTC, seconds. */
  ut1MinusUtcSeconds: number;
  status: 'OBSERVED' | 'PREDICTED';
};

export type InterpolatedEarthOrientation = EarthOrientationRecord & {
  sourceMjdRange: [number, number];
  interpolation: 'EXACT' | 'LINEAR';
};

const ARCSEC_TO_RAD = Math.PI / (180 * 3600);
const UNIX_EPOCH_MJD = 40587;
const EARTH_ANGULAR_RATE_RAD_S = 7.29211514670698e-5;

function assertFiniteVector(vector: number[]): void {
  if (!Array.isArray(vector) || vector.length !== 3 || !vector.every(Number.isFinite)) {
    throw new Error('TEME position must contain exactly three finite components.');
  }
}

function validateRecords(records: EarthOrientationRecord[]): void {
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('At least one IERS Earth-orientation record is required.');
  }
  for (const [index, record] of records.entries()) {
    if (!record || ![
      record.mjdUtc, record.xpArcsec, record.ypArcsec, record.ut1MinusUtcSeconds,
    ].every(Number.isFinite)) {
      throw new Error(`EOP record ${index + 1} must contain finite MJD, polar motion and UT1-UTC values.`);
    }
    if (record.status !== 'OBSERVED' && record.status !== 'PREDICTED') {
      throw new Error(`EOP record ${index + 1} has an unsupported quality status.`);
    }
    if (index > 0 && record.mjdUtc < records[index - 1].mjdUtc) {
      throw new Error('IERS EOP records must be ordered by increasing MJD.');
    }
    if (index > 0 && record.mjdUtc === records[index - 1].mjdUtc) {
      throw new Error('IERS EOP record epochs must be strictly increasing; duplicates are not allowed.');
    }
  }
}

/** Interpolate daily IERS records; never extrapolate beyond the supplied span. */
export function interpolateEarthOrientation(
  records: EarthOrientationRecord[],
  mjdUtc: number,
): InterpolatedEarthOrientation {
  validateRecords(records);
  if (!Number.isFinite(mjdUtc)) throw new Error('Requested EOP epoch must be a finite UTC MJD.');
  const first = records[0];
  const last = records[records.length - 1];
  if (mjdUtc < first.mjdUtc || mjdUtc > last.mjdUtc) {
    throw new Error(`Requested epoch is outside IERS EOP coverage [${first.mjdUtc}, ${last.mjdUtc}] MJD; extrapolation is disabled.`);
  }
  const exact = records.find(record => record.mjdUtc === mjdUtc);
  if (exact) {
    return { ...exact, sourceMjdRange: [mjdUtc, mjdUtc], interpolation: 'EXACT' };
  }
  const upperIndex = records.findIndex(record => record.mjdUtc > mjdUtc);
  if (upperIndex <= 0) throw new Error('Could not bracket requested epoch with IERS EOP records.');
  const lower = records[upperIndex - 1];
  const upper = records[upperIndex];
  const fraction = (mjdUtc - lower.mjdUtc) / (upper.mjdUtc - lower.mjdUtc);
  const lerp = (a: number, b: number) => a + fraction * (b - a);
  return {
    mjdUtc,
    xpArcsec: lerp(lower.xpArcsec, upper.xpArcsec),
    ypArcsec: lerp(lower.ypArcsec, upper.ypArcsec),
    ut1MinusUtcSeconds: lerp(lower.ut1MinusUtcSeconds, upper.ut1MinusUtcSeconds),
    status: lower.status === 'PREDICTED' || upper.status === 'PREDICTED' ? 'PREDICTED' : 'OBSERVED',
    sourceMjdRange: [lower.mjdUtc, upper.mjdUtc],
    interpolation: 'LINEAR',
  };
}

function gmstFromUt1(dateUtc: Date, ut1MinusUtcSeconds: number): number {
  const jdUt1 = (dateUtc.getTime() + ut1MinusUtcSeconds * 1000) / 86400000 + 2440587.5;
  const t = (jdUt1 - 2451545.0) / 36525;
  const degrees = 280.46061837
    + 360.98564736629 * (jdUt1 - 2451545.0)
    + 0.000387933 * t * t
    - (t * t * t) / 38710000;
  return ((degrees % 360) + 360) % 360 * Math.PI / 180;
}

/**
 * Convert a TEME position (km) to ITRF-like terrestrial coordinates (km)
 * using UT1-driven GMST and IERS polar motion. This is the Vallado-style
 * TEME -> PEF -> ITRF path; it does not implement the full IAU 2006/2000A
 * celestial-to-terrestrial matrix (precession/nutation/CIP corrections).
 */
export function temeToItrfPosition(
  positionTemeKm: [number, number, number],
  epochUtc: Date,
  eop: InterpolatedEarthOrientation,
): [number, number, number] {
  assertFiniteVector(positionTemeKm);
  if (!(epochUtc instanceof Date) || !Number.isFinite(epochUtc.getTime())) {
    throw new Error('TEME-to-ITRF epoch must be a valid UTC Date.');
  }
  if (!eop || ![
    eop.mjdUtc, eop.xpArcsec, eop.ypArcsec, eop.ut1MinusUtcSeconds,
  ].every(Number.isFinite)) {
    throw new Error('Interpolated IERS EOP values are required and must be finite.');
  }
  const actualMjd = epochUtc.getTime() / 86400000 + UNIX_EPOCH_MJD;
  if (Math.abs(actualMjd - eop.mjdUtc) > 1) {
    throw new Error('EOP epoch must be within one day of the requested UTC state epoch.');
  }

  const theta = gmstFromUt1(epochUtc, eop.ut1MinusUtcSeconds);
  const c = Math.cos(theta), s = Math.sin(theta);
  const [x, y, z] = positionTemeKm;

  // TEME -> pseudo-Earth-fixed (PEF), using GMST evaluated at UT1.
  const pef: [number, number, number] = [c * x + s * y, -s * x + c * y, z];

  // PEF -> ITRF coordinate-vector transform applies the transpose of the IERS polar-motion matrix.
  const xp = eop.xpArcsec * ARCSEC_TO_RAD;
  const yp = eop.ypArcsec * ARCSEC_TO_RAD;
  const cx = Math.cos(xp), sx = Math.sin(xp);
  const cy = Math.cos(yp), sy = Math.sin(yp);
  const afterR1: [number, number, number] = [pef[0], cy * pef[1] - sy * pef[2], sy * pef[1] + cy * pef[2]];
  const itrf: [number, number, number] = [
    cx * afterR1[0] + sx * afterR1[2],
    afterR1[1],
    -sx * afterR1[0] + cx * afterR1[2],
  ];
  if (!itrf.every(Number.isFinite)) throw new Error('TEME-to-ITRF transformation produced a non-finite position.');
  return itrf;
}

/** Exposes the fixed Earth angular rate for downstream velocity models; not a full EOP rate model. */
export const EARTH_ANGULAR_RATE_RAD_S_PUBLIC = EARTH_ANGULAR_RATE_RAD_S;
