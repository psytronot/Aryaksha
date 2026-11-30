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
