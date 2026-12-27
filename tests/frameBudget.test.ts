import { describe, expect, it } from 'vitest';
import { createFrameBudget } from '../src/earth3d/frameBudget';

const run = (budget: ReturnType<typeof createFrameBudget>, ms: number, frames: number) => {
  let changes = 0;
  for (let i = 0; i < frames; i++) if (budget.record(ms)) changes++;
  return changes;
};

describe('3D frame budget', () => {
  it('keeps full sharpness when frames arrive on time', () => {
    const budget = createFrameBudget();
    expect(run(budget, 34, 200)).toBe(0);
    expect(budget.scale).toBe(1);
  });

  it('lowers sharpness step by step when drawing is slow, and stops at half', () => {
    const budget = createFrameBudget();
    expect(run(budget, 160, 8)).toBe(1);
    expect(budget.scale).toBeCloseTo(0.7);
    expect(run(budget, 160, 200)).toBe(1);
    expect(budget.scale).toBe(0.5);
  });

  it('ignores a single slow frame and time spent in a hidden tab', () => {
    const budget = createFrameBudget();
    run(budget, 34, 7);
    expect(budget.record(400)).toBe(false);
    run(budget, 34, 4);
    expect(budget.record(60_000)).toBe(false);
    run(budget, 34, 40);
    expect(budget.scale).toBe(1);
  });
});
