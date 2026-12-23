import { describe, expect, it } from 'vitest';
import { parseOmmCsv, toTracking } from '../src/orbitElements';
import { parseTle, propagateSgp4 } from '../src/tracking';

const HEADER = 'OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT';
const ISS = 'ISS (ZARYA),1998-067A,2024-01-01T12:00:00.000000,15.50000000,.0004105,51.6416,17.0426,61.5794,53.7712,0,U,25544,999,43210,.30163E-3,.16717E-3,0';
const TLE = [
  '1 25544U 98067A   24001.50000000  .00016717  00000+0  30163-3 0  9990',
  '2 25544  51.6416  17.0426 0004105  61.5794  53.7712 15.50000000432109'
] as const;

describe('CelesTrak CSV orbital elements', () => {
  it('propagates to the same position as the equivalent TLE', () => {
    const [iss] = parseOmmCsv(`${HEADER}\r\n${ISS}\r\n`);
    const date = new Date('2024-01-01T18:00:00Z');
    const fromCsv = propagateSgp4(toTracking(iss), date);
    const fromTle = propagateSgp4(parseTle('ISS', ...TLE), date);
    expect(toTracking(iss).epoch.toISOString()).toBe('2024-01-01T12:00:00.000Z');
    fromCsv.r.forEach((value, axis) => expect(Math.abs(value - fromTle.r[axis])).toBeLessThan(0.01));
  });

  it('accepts six-digit catalogue numbers, which TLEs cannot represent', () => {
    const [entry] = parseOmmCsv(`${HEADER}\n${ISS.replace(',25544,', ',100123,')}`);
    expect(entry.id).toBe('100123');
    expect(propagateSgp4(toTracking(entry), new Date('2024-01-01T12:30:00Z')).lla.alt).toBeGreaterThan(300);
  });

  it('reads quoted names and skips incomplete rows', () => {
    const rows = parseOmmCsv(`${HEADER}\n${ISS.replace('ISS (ZARYA)', '"SAT ""A"", TEST"')}\n${ISS.replace('51.6416', '')}\n`);
    expect(rows.map(row => row.name)).toEqual(['SAT "A", TEST']);
  });

  it('returns nothing for TLE text or an error page', () => {
    expect(parseOmmCsv(TLE.join('\n'))).toEqual([]);
    expect(parseOmmCsv('No GP data found')).toEqual([]);
  });
});
