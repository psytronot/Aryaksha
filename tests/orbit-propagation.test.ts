import { describe, expect, test } from 'vitest';
import {
  EARTH_RADIUS,
  MU,
  propagate,
  propagateState,
  orbitalSummary,
  type Elements,
} from '../src/orbit';

const leoOrbit: Elements = {
  a: EARTH_RADIUS + 550,
  e: 0.001,
  i: 97.6,
  raan: 0,
  argp: 0,
  nu: 0,
};

describe('two-body Kepler propagation', () => {
  test('advances true anomaly and position with elapsed time', () => {
    const next = propagate(leoOrbit, 20);
    const initialState = propagateState(leoOrbit, 0);
    const laterState = propagateState(leoOrbit, 20);
    const displacementKm = Math.hypot(
      laterState.r[0] - initialState.r[0],
      laterState.r[1] - initialState.r[1],
      laterState.r[2] - initialState.r[2],
    );

    expect(next.nu).toBeGreaterThan(1);
    expect(next.nu).toBeLessThan(1.5);
    expect(displacementKm).toBeGreaterThan(100);
  });

  test('preserves orbital radius to the expected eccentric two-body tolerance', () => {
    const initial = propagateState(leoOrbit, 0);
    const later = propagateState(leoOrbit, 20);
    const initialRadiusKm = Math.hypot(...initial.r);
    const laterRadiusKm = Math.hypot(...later.r);

    expect(Math.abs(laterRadiusKm - initialRadiusKm)).toBeLessThan(0.1);
  });

  test('matches independent circular-orbit analytical reference values at 7000 km', () => {
    const a = 7000;
    const circular: Elements = { a, e: 0, i: 0, raan: 0, argp: 0, nu: 0 };
    const state = propagateState(circular, 0);
    const periodSeconds = 2 * Math.PI * Math.sqrt(a ** 3 / MU);
    const speedKmS = Math.sqrt(MU / a);
    const summary = orbitalSummary(circular);

    expect(Math.hypot(...state.r)).toBeCloseTo(a, 10);
    expect(Math.hypot(...state.v)).toBeCloseTo(speedKmS, 10);
    expect(summary.period).toBeCloseTo(periodSeconds, 8);
    expect(summary.energy).toBeCloseTo(-MU / (2 * a), 10);
    expect(summary.h).toBeCloseTo(Math.sqrt(MU * a), 8);
    expect(summary.rp).toBe(a);
    expect(summary.ra).toBe(a);
  });

  test('preserves specific orbital energy and angular momentum during two-body propagation', () => {
    const initial = propagateState(leoOrbit, 0);
    const later = propagateState(leoOrbit, 1800);
    const energy = (state: typeof initial) =>
      Math.hypot(...state.v) ** 2 / 2 - MU / Math.hypot(...state.r);
    const angularMomentum = (state: typeof initial) => {
      const [x, y, z] = state.r;
      const [vx, vy, vz] = state.v;
      return Math.hypot(y * vz - z * vy, z * vx - x * vz, x * vy - y * vx);
    };

    expect(energy(later)).toBeCloseTo(energy(initial), 9);
    expect(angularMomentum(later)).toBeCloseTo(angularMomentum(initial), 8);
  });

  test('returns to the initial anomaly after one orbital period', () => {
    const periodSeconds = 2 * Math.PI * Math.sqrt(leoOrbit.a ** 3 / MU);
    expect(propagate(leoOrbit, periodSeconds).nu).toBeCloseTo(leoOrbit.nu, 4);
  });
});
