import { describe, expect, it } from 'vitest';
import { parseTle, propagateSgp4, sampleSgp4Detailed, type Tracking } from '../src/tracking';

describe('SGP4 sampled propagation diagnostics', () => {
  it('reports every requested sample and explicit failures instead of silently dropping points', () => {
    const tracking = {
      name: 'fixture',
      source: 'test fixture',
      epoch: new Date('2026-01-01T00:00:00.000Z'),
      satrec: { error: 0 },
    } as unknown as Tracking;

    const result = sampleSgp4Detailed(tracking, 120, 60);

    expect(result.requestedSamples).toBe(3);
    expect(result.successfulSamples + result.failedSamples).toBe(result.requestedSamples);
    expect(result.complete).toBe(result.failedSamples === 0);
    expect(result.failures).toHaveLength(result.failedSamples);
    expect(result.points.every(point => Number.isFinite(point.t))).toBe(true);
  });

  it('rejects invalid sampling intervals rather than creating an unbounded loop', () => {
    const tracking = {
      name: 'fixture',
      source: 'test fixture',
      epoch: new Date('2026-01-01T00:00:00.000Z'),
      satrec: { error: 0 },
    } as unknown as Tracking;

    expect(() => sampleSgp4Detailed(tracking, 60, 0)).toThrow(/step/i);
    expect(() => sampleSgp4Detailed(tracking, -1, 60)).toThrow(/duration/i);
  });
});

describe('Vallado/CelesTrak SGP4 reference case', () => {
  it('matches the published object 00005 TEME state at epoch and +360 minutes', () => {
    // CelesTrak fundamentals-of-astrodynamics/datalib/SGP4-VER.TLE
    // and software/cpp/TestSGP4/TestSGP4/00005.e (TEME, km, km/s).
    const tracking = parseTle(
      'Vallado verification object 00005',
      '1 00005U 58002B   00179.78495062  .00000023  00000-0  28098-4 0  4753',
      '2 00005  34.2682 348.7242 1859667 331.7664  19.3264 10.82419157413667',
    );
    const epochState = propagateSgp4(tracking, tracking.epoch);
    const plus360 = propagateSgp4(
      tracking,
      new Date(tracking.epoch.getTime() + 360 * 60 * 1000),
    );
    const expectedEpoch = {
      r: [7022.46529266, -1400.08296755, 0.03995155],
      v: [1.893841015, 6.405893759, 4.534807250],
    };
    const expectedPlus360 = {
      r: [-7154.03120202, -3783.17682504, -3536.19412294],
      v: [4.741887409, -4.151817765, -2.093935425],
    };
    const positionErrors = [epochState, plus360].flatMap((actual, stateIndex) => {
      const expected = [expectedEpoch, expectedPlus360][stateIndex];
      return actual.r.map((value, index) => Math.abs(value - expected.r[index]));
    });
    const velocityErrors = [epochState, plus360].flatMap((actual, stateIndex) => {
      const expected = [expectedEpoch, expectedPlus360][stateIndex];
      return actual.v.map((value, index) => Math.abs(value - expected.v[index]));
    });
    for (const actual of [epochState, plus360]) {
      expect(actual.frame).toBe('TEME');
      expect(actual.timeScale).toBe('UTC');
    }
    // Date stores milliseconds, while the published TLE epoch has sub-ms precision;
    // the reference file also uses AFSPC operation mode while satellite.js uses improved mode.
    expect(Math.max(...positionErrors), JSON.stringify(positionErrors)).toBeLessThan(0.005);
    expect(Math.max(...velocityErrors), JSON.stringify(velocityErrors)).toBeLessThan(1e-5);
    expect(tracking.catalogNumber).toBe('00005');
    expect(tracking.checksumStatus).toBe('VALIDATED');
  });
});

describe('TLE ingestion provenance and validation', () => {
  const checksum = (line: string) => {
    const sum = [...line.slice(0, 68)].reduce((total, char) => {
      if (/[0-9]/.test(char)) return total + Number(char);
      return total + (char === '-' ? 1 : 0);
    }, 0);
    return line.slice(0, 68) + String(sum % 10);
  };
  const line1 = checksum('1 25544U 98067A   20344.91667824  .00001264  00000-0  29621-4 0  999');
  const line2 = checksum('2 25544  51.6461 211.2001 0002185  95.3861  23.3182 15.4930262925635');

  it('retains catalog identity, original TLE lines and the parsed epoch', () => {
    const tracking = parseTle('ISS fixture', line1, line2);
    expect(tracking.catalogNumber).toBe('25544');
    expect(tracking.tleLine1).toBe(line1);
    expect(tracking.tleLine2).toBe(line2);
    expect(tracking.epoch.toISOString()).toMatch(/^2020-12-09T/);
    expect(tracking.sourceIdentity).toContain('25544');
  });

  it('allows source records with omitted checksum columns but labels them unverified', () => {
    const tracking = parseTle('ISS fixture without checksum', line1.slice(0, 68), line2.slice(0, 68));
    expect(tracking.checksumStatus).toBe('NOT_PROVIDED');
    expect(tracking.sourceIdentity).toContain('checksum NOT_PROVIDED');
  });

  it('labels propagated SGP4 states as TEME with UTC state epoch and TLE provenance', () => {
    const tracking = parseTle('ISS fixture', line1, line2);
    const state = propagateSgp4(tracking, new Date('2020-12-09T22:00:00.000Z'));
    expect(state.frame).toBe('TEME');
    expect(state.timeScale).toBe('UTC');
    expect(state.stateVector).toMatchObject({
      frame: 'TEME',
      timeScale: 'UTC',
      epoch: '2020-12-09T22:00:00.000Z',
    });
    expect(state.tleEpoch).toBe(tracking.epoch.toISOString());
    expect(state.sourceIdentity).toContain('25544');
  });

  it('rejects a checksum mismatch and mismatched catalog numbers', () => {
    expect(() => parseTle('bad checksum', line1.slice(0, 68) + (line1[68] === '9' ? '8' : '9'), line2)).toThrow(/checksum/i);
    const mismatched = checksum('2 43013  51.6461 211.2001 0002185  95.3861  23.3182 15.4930262925635');
    expect(() => parseTle('mismatched pair', line1, mismatched)).toThrow(/catalog/i);
  });
});
