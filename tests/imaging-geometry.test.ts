import { describe, expect, it } from 'vitest';
import { nadirGroundSampleDistanceM } from '../src/engineering';

describe('nadir geometric GSD model', () => {
  it('computes nadir pinhole GSD with explicit SI conversion boundaries', () => {
    expect(nadirGroundSampleDistanceM(500, 500, 5)).toBeCloseTo(5, 12);
  });

  it('rejects non-finite and non-positive imaging geometry inputs', () => {
    expect(() => nadirGroundSampleDistanceM(0, 500, 5)).toThrow(/altitude/i);
    expect(() => nadirGroundSampleDistanceM(500, 0, 5)).toThrow(/focal length/i);
    expect(() => nadirGroundSampleDistanceM(500, 500, -1)).toThrow(/detector pitch/i);
  });
});
