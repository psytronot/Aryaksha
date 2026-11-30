import { describe, expect, it } from 'vitest';
import { aggregateMassProperties } from '../src/engineering';

describe('spacecraft component mass-property aggregation', () => {
  it('computes total mass, centre of mass and inertia about the assembly centre', () => {
    const result = aggregateMassProperties([
      { name: 'Bus', massKg: 10, positionM: [0, 0, 0], inertiaKgM2: [2, 3, 4, 0, 0, 0] },
      { name: 'Payload', massKg: 2, positionM: [1, 0, 0], inertiaKgM2: [0.2, 0.3, 0.4, 0, 0, 0] },
    ]);

    expect(result.totalMassKg).toBe(12);
    expect(result.centerOfMassM).toEqual([1 / 6, 0, 0]);
    expect(result.inertiaKgM2[0]).toBeCloseTo(2.3333333333, 9);
    expect(result.inertiaKgM2[1]).toBeCloseTo(4.6666666667, 9);
    expect(result.inertiaKgM2[2]).toBeCloseTo(5.6666666667, 9);
    expect(result.inertiaKgM2[3]).toBeCloseTo(0, 10);
  });

  it('rejects empty assemblies and non-physical component data', () => {
    expect(() => aggregateMassProperties([])).toThrow(/component/i);
    expect(() => aggregateMassProperties([
      { name: 'Invalid', massKg: -1, positionM: [0, 0, 0], inertiaKgM2: [1, 1, 1, 0, 0, 0] },
    ])).toThrow(/mass/i);
  });
});
