import { describe, expect, it } from 'vitest';
import { detectHiddenThresholdWindows, refineThresholdCrossing } from '../src/engineering';

describe('access-event input and numerical guardrails', () => {
  it('rejects non-finite event sample epochs and margins', () => {
    const invalidSamples = [
      [{ timeSeconds: Number.NaN, margin: -1 }, { timeSeconds: 10, margin: -1 }],
      [{ timeSeconds: 0, margin: -1 }, { timeSeconds: 10, margin: Number.POSITIVE_INFINITY }],
    ];
    for (const samples of invalidSamples) {
      expect(() => detectHiddenThresholdWindows(
        samples,
        () => -1,
        0.1,
      )).toThrow(/ordered finite times and margins/i);
    }
  });

  it('rejects duplicate or descending event sample epochs', () => {
    const invalidSamples = [
      [{ timeSeconds: 10, margin: -1 }, { timeSeconds: 10, margin: -1 }],
      [{ timeSeconds: 20, margin: -1 }, { timeSeconds: 10, margin: -1 }],
    ];
    for (const samples of invalidSamples) {
      expect(() => detectHiddenThresholdWindows(
        samples,
        () => -1,
        0.1,
      )).toThrow(/ordered finite times and margins/i);
    }
  });

  it('rejects non-finite values returned by the hidden-event evaluator', () => {
    expect(() => detectHiddenThresholdWindows(
      [{ timeSeconds: 0, margin: -1 }, { timeSeconds: 10, margin: -1 }],
      () => Number.NaN,
      0.1,
    )).toThrow(/evaluator must return finite margins/i);
  });

  it('rejects invalid event tolerances before searching for hidden windows', () => {
    const samples = [{ timeSeconds: 0, margin: -1 }, { timeSeconds: 10, margin: -1 }];
    for (const tolerance of [0, -0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => detectHiddenThresholdWindows(samples, () => -1, tolerance))
        .toThrow(/positive finite event tolerance/i);
    }
  });

  it('returns exact bracket endpoints without unnecessary bisection', () => {
    const lower = refineThresholdCrossing(time => time, 0, 10, 0.01);
    const upper = refineThresholdCrossing(time => time - 10, 0, 10, 0.01);
    expect(lower).toMatchObject({ timeSeconds: 0, iterations: 0, converged: true });
    expect(upper).toMatchObject({ timeSeconds: 10, iterations: 0, converged: true });
  });
});
