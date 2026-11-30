import { describe, expect, it } from 'vitest';
import { sampleSgp4Detailed, type Tracking } from '../src/tracking';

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
