import { describe, expect, it } from 'vitest';
import { parseTle, propagateSgp4, sampleSgp4Detailed, generateContinuousGroundTrack, sgp4Summary, type Tracking } from '../src/tracking';

describe('SGP4 sampled propagation diagnostics', () => {
  it('rejects malformed ground-track points rather than drawing invalid coordinates', () => {
    expect(() => generateContinuousGroundTrack([
      { lat: 91, lon: 0, alt: 500, epoch: 0 },
    ])).toThrow(/latitude/i);
    expect(() => generateContinuousGroundTrack([
      { lat: 0, lon: Number.NaN, alt: 500, epoch: 0 },
    ])).toThrow(/finite/i);
  });

  it('rejects non-elliptic or non-finite SGP4 summary elements instead of clamping angular momentum', () => {
    const tracking = { satrec: { no_kozai: 0.05, ecco: 1.2, inclo: 0.5 } } as unknown as Tracking;
    expect(() => sgp4Summary(tracking)).toThrow(/eccentricity/i);
  });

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
    expect(tracking.operationMode).toBe('IMPROVED');
    expect(tracking.propagationRegime).toBe('NEAR_EARTH');
    expect(epochState.operationMode).toBe('IMPROVED');
  });
});

describe('expanded Vallado/CelesTrak SGP4 reference regimes', () => {
  it('matches the deep-space object 04632 ephemeris at epoch and -3.6 days', () => {
    // CelesTrak fundamentals-of-astrodynamics SGP4-VER.TLE and 04632.e.
    const tracking = parseTle(
      'Vallado deep-space verification object 04632',
      '1 04632U 70093B   04031.91070959 -.00000084  00000-0  10000-3 0  9955',
      '2 04632  11.4628 273.1101 1450506 207.6000 143.9350  1.20231981 44145',
    );
    expect(tracking.operationMode).toBe('IMPROVED');
    expect(tracking.propagationRegime).toBe('DEEP_SPACE');
    const epoch = propagateSgp4(tracking, tracking.epoch);
    const minusThreePointSixDays = propagateSgp4(
      tracking, new Date(tracking.epoch.getTime() - 311040000),
    );
    const expected = [
      { r: [2334.11450085, -41920.44035349, -0.03867437], v: [2.826321032, -0.065091664, 0.570936053] },
      { r: [-29020.02587128, 13819.84419063, -5713.33679183], v: [-1.768068390, -3.235371192, -0.395206135] },
    ];
    for (const [index, actual] of [epoch, minusThreePointSixDays].entries()) {
      expect(actual.frame).toBe('TEME');
      expect(actual.timeScale).toBe('UTC');
      expect(Math.max(...actual.r.map((value, axis) => Math.abs(value - expected[index].r[axis])))).toBeLessThan(0.05);
      expect(Math.max(...actual.v.map((value, axis) => Math.abs(value - expected[index].v[axis])))).toBeLessThan(1e-4);
    }
    expect(tracking.catalogNumber).toBe('04632');
  });

  it('matches the moderate-drag near-Earth object 06251 ephemeris at epoch and +2 hours', () => {
    // CelesTrak fundamentals-of-astrodynamics SGP4-VER.TLE and 06251.e.
    const tracking = parseTle(
      'Vallado moderate-drag verification object 06251',
      '1 06251U 62025E   06176.82412014  .00008885  00000-0  12808-3 0  3985',
      '2 06251  58.0579  54.0425 0030035 139.1568 221.1854 15.56387291  6774',
    );
    const epoch = propagateSgp4(tracking, tracking.epoch);
    const plusTwoHours = propagateSgp4(
      tracking, new Date(tracking.epoch.getTime() + 7200000),
    );
    const expected = [
      { r: [3988.31022699, 5498.96657235, 0.90055879], v: [-3.290032738, 2.357652820, 6.496623475] },
      { r: [-3935.69800083, 409.10980837, 5471.33577327], v: [-3.374784183, -6.635211043, -1.942056221] },
    ];
    for (const [index, actual] of [epoch, plusTwoHours].entries()) {
      expect(actual.frame).toBe('TEME');
      expect(actual.timeScale).toBe('UTC');
      expect(Math.max(...actual.r.map((value, axis) => Math.abs(value - expected[index].r[axis])))).toBeLessThan(0.01);
      expect(Math.max(...actual.v.map((value, axis) => Math.abs(value - expected[index].v[axis])))).toBeLessThan(2e-5);
    }
    expect(tracking.catalogNumber).toBe('06251');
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

  it('records the SGP4 gravity constant model in tracking and propagated-state provenance', () => {
    const tracking = parseTle('ISS fixture', line1, line2);
    const state = propagateSgp4(tracking, tracking.epoch);
    expect(tracking.sourceIdentity).toContain('gravity WGS72');
    expect(state).toHaveProperty('gravityModel', 'WGS72');
  });

  it('surfaces real SGP4 propagation-time errors instead of returning states', () => {
    const invalidEccentricity = parseTle('ISS eccentricity error fixture', line1, line2);
    invalidEccentricity.satrec.ecco = 1.2;
    expect(() => propagateSgp4(invalidEccentricity, invalidEccentricity.epoch)).toThrow(
      'SGP4 propagation failed (code 1): Mean eccentricity is outside the supported range [0, 1).',
    );
    expect(invalidEccentricity.satrec.error).toBe(1);

    const nonPositiveMeanMotion = parseTle('ISS mean-motion error fixture', line1, line2);
    nonPositiveMeanMotion.satrec.no = 0;
    expect(() => propagateSgp4(nonPositiveMeanMotion, nonPositiveMeanMotion.epoch)).toThrow(
      'SGP4 propagation failed (code 2): Mean motion is less than or equal to zero.',
    );
    expect(nonPositiveMeanMotion.satrec.error).toBe(2);

    const subOrbital = parseTle('ISS sub-orbital error fixture', line1, line2);
    subOrbital.satrec.no = 1000;
    expect(() => propagateSgp4(subOrbital, subOrbital.epoch)).toThrow(
      /SGP4 propagation failed \\(code 5\\).*sub-orbital/i,
    );
    expect(subOrbital.satrec.error).toBe(5);
  });

  it('rejects a checksum mismatch and mismatched catalog numbers', () => {
    expect(() => parseTle('bad checksum', line1.slice(0, 68) + (line1[68] === '9' ? '8' : '9'), line2)).toThrow(/checksum/i);
    const mismatched = checksum('2 43013  51.6461 211.2001 0002185  95.3861  23.3182 15.4930262925635');
    expect(() => parseTle('mismatched pair', line1, mismatched)).toThrow(/catalog/i);
  });
  it('treats a zero-duration SGP4 request as one epoch sample', () => {
    const tracking = { name: 'fixture', source: 'test fixture', epoch: new Date('2026-01-01T00:00:00.000Z'), satrec: { error: 0 } } as unknown as Tracking;
    const result = sampleSgp4Detailed(tracking, 0, 60);
    expect(result.requestedSamples).toBe(1);
    expect(result.successfulSamples + result.failedSamples).toBe(1);
  });

  it('rejects SGP4 sampling requests that exceed the documented sample budget', () => {
    const tracking = {
      name: 'fixture', source: 'test fixture', epoch: new Date('2026-01-01T00:00:00.000Z'), satrec: { error: 0 },
    } as unknown as Tracking;
    expect(() => sampleSgp4Detailed(tracking, 100_000, 1)).toThrow(/sample budget/i);
  });

});

describe('SGP4 error-code contract', () => {
  it('maps all standard Vallado SGP4 error codes to deterministic descriptions', async () => {
    const { sgp4ErrorDescription } = await import('../src/tracking');
    expect(sgp4ErrorDescription(1)).toMatch(/eccentricity/i);
    expect(sgp4ErrorDescription(2)).toMatch(/mean motion/i);
    expect(sgp4ErrorDescription(3)).toMatch(/perturbed eccentricity/i);
    expect(sgp4ErrorDescription(4)).toMatch(/semi-latus rectum/i);
    expect(sgp4ErrorDescription(5)).toMatch(/sub-orbital/i);
    expect(sgp4ErrorDescription(6)).toMatch(/decayed/i);
    expect(sgp4ErrorDescription(0)).toMatch(/no error/i);
    expect(sgp4ErrorDescription(99)).toMatch(/unknown/i);
  });
});
