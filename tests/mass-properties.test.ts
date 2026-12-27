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
    expect(result.inertiaKgM2[0]).toBeCloseTo(2.2, 9);
    expect(result.inertiaKgM2[1]).toBeCloseTo(4.9666666667, 9);
    expect(result.inertiaKgM2[2]).toBeCloseTo(6.0666666667, 9);
    expect(result.inertiaKgM2[3]).toBeCloseTo(0, 10);
  });

  it('rejects empty assemblies and non-physical component data', () => {
    expect(() => aggregateMassProperties([])).toThrow(/component/i);
    expect(() => aggregateMassProperties([
      { name: 'Invalid', massKg: -1, positionM: [0, 0, 0], inertiaKgM2: [1, 1, 1, 0, 0, 0] },
    ])).toThrow(/mass/i);
  });

  it('rejects finite component values whose aggregate arithmetic overflows', () => {
    const extreme = {
      name: 'Extreme component', massKg: Number.MAX_VALUE,
      positionM: [Number.MAX_VALUE, 0, 0] as [number, number, number],
      inertiaKgM2: [1, 1, 1, 0, 0, 0] as [number, number, number, number, number, number],
    };
    expect(() => aggregateMassProperties([extreme, { ...extreme, name: 'Second extreme component' }])).toThrow(/overflow|finite aggregate/i);
    expect(() => aggregateMassProperties([{
      ...extreme, massKg: 2, positionM: [Number.MAX_VALUE, 0, 0],
    }])).toThrow(/overflow|finite aggregate/i);
  });

  it('rejects a component inertia tensor that is not positive semidefinite', () => {
    expect(() => aggregateMassProperties([{ name: 'Invalid tensor', massKg: 1, positionM: [0, 0, 0], inertiaKgM2: [1, 1, 1, 2, 0, 0] }])).toThrow(/positive semidefinite/i);
  });

  it('rejects malformed component tuple shapes with a domain error', () => {
    expect(() => aggregateMassProperties([{ name: 'Malformed', massKg: 1, positionM: [0, 0] as any, inertiaKgM2: [1, 1, 1, 0, 0, 0] }])).toThrow(/position/i);
    expect(() => aggregateMassProperties([{ name: 'Malformed', massKg: 1, positionM: [0, 0, 0], inertiaKgM2: [1, 1] as any }])).toThrow(/inertia/i);
  });
});
