import { describe, expect, it } from 'vitest';
import {
  interpolateEarthOrientation,
  temeToItrfPosition,
  type EarthOrientationRecord,
} from '../src/eopTransform';

const records: EarthOrientationRecord[] = [
  {
    mjdUtc: 61375,
    xpArcsec: 0.100309,
    ypArcsec: 0.309448,
    ut1MinusUtcSeconds: -0.0569373,
    status: 'PREDICTED',
  },
  {
    mjdUtc: 61376,
    xpArcsec: 0.098874,
    ypArcsec: 0.310084,
    ut1MinusUtcSeconds: -0.0579999,
    status: 'PREDICTED',
  },
  {
    mjdUtc: 61377,
    xpArcsec: 0.097449,
    ypArcsec: 0.310742,
    ut1MinusUtcSeconds: -0.0590442,
    status: 'PREDICTED',
  },
];

describe('IERS Earth-orientation interpolation', () => {
  it('returns exact published daily values at an EOP epoch', () => {
    expect(interpolateEarthOrientation(records, 61376)).toMatchObject({
      mjdUtc: 61376,
      xpArcsec: 0.098874,
      ypArcsec: 0.310084,
      ut1MinusUtcSeconds: -0.0579999,
      status: 'PREDICTED',
    });
  });

  it('linearly interpolates between adjacent daily records and retains prediction status', () => {
    const middle = interpolateEarthOrientation(records, 61375.5);
    expect(middle.xpArcsec).toBeCloseTo((0.100309 + 0.098874) / 2, 12);
    expect(middle.ypArcsec).toBeCloseTo((0.309448 + 0.310084) / 2, 12);
    expect(middle.ut1MinusUtcSeconds).toBeCloseTo((-0.0569373 - 0.0579999) / 2, 12);
    expect(middle.status).toBe('PREDICTED');
  });

  it('does not extrapolate outside the supplied EOP coverage', () => {
    expect(() => interpolateEarthOrientation(records, 61374.99)).toThrow(/coverage/i);
    expect(() => interpolateEarthOrientation(records, 61377.01)).toThrow(/coverage/i);
  });

  it('rejects unordered, duplicate and non-finite EOP records', () => {
    expect(() => interpolateEarthOrientation([records[1], records[0]], 61375.5)).toThrow(/ordered/i);
    expect(() => interpolateEarthOrientation([records[0], records[0]], 61375)).toThrow(/strictly increasing/i);
    expect(() => interpolateEarthOrientation([{ ...records[0], xpArcsec: Number.NaN }], 61375)).toThrow(/finite/i);
  });
});

describe('TEME to ITRF Earth-orientation correction', () => {
  it('matches an independent Orekit 13.1.9 TEME-to-ITRF reference within one metre', () => {
    const eop2004 = interpolateEarthOrientation([{
      mjdUtc: 53006,
      xpArcsec: 0.028844,
      ypArcsec: 0.153868,
      ut1MinusUtcSeconds: -0.3900767,
      status: 'OBSERVED',
    }], 53006);
    const actual = temeToItrfPosition(
      [7000, 1200, -900],
      new Date('2004-01-02T00:00:00.000Z'),
      eop2004,
    );
    const orekitKm = [-155.5565131875351, -7100.407904958694, -900.0054190975511];
    const residualKm = Math.hypot(...actual.map((value, index) => value - orekitKm[index]));
    expect(residualKm).toBeLessThan(0.001);
  });

  it('applies UT1 rotation and polar motion to a TEME position', () => {
    const epoch = new Date('2026-12-02T00:00:00.000Z');
    const teme: [number, number, number] = [7000, 1200, -900];
    const eop = interpolateEarthOrientation(records, 61376);
    const itrf = temeToItrfPosition(teme, epoch, eop);
    expect(itrf).toHaveLength(3);
    expect(itrf.every(Number.isFinite)).toBe(true);
    expect(Math.hypot(...itrf)).toBeCloseTo(Math.hypot(...teme), 7);
    expect(itrf).not.toEqual(teme);
  });

  it('rejects invalid epochs and malformed position vectors', () => {
    const eop = interpolateEarthOrientation(records, 61376);
    expect(() => temeToItrfPosition([1, 2] as unknown as [number, number, number], new Date('2026-12-02T00:00:00.000Z'), eop)).toThrow(/three finite/i);
    expect(() => temeToItrfPosition([1, 2, 3], new Date('invalid'), eop)).toThrow(/epoch/i);
  });
});
