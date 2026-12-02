import { describe, expect, test } from 'vitest';
import {
  EARTH_RADIUS,
  MU,
  eciToEcef,
  elementsToState,
  ecefToEci,
  ecefToLla,
  propagate,
  propagateState,
  sampleOrbitAtEpoch,
  propagateStateAtEpoch,
  stateToLla,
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
  test('rejects invalid Keplerian elements and non-finite propagation time at the public model boundary', () => {
    expect(() => elementsToState({ ...leoOrbit, a: 0 })).toThrow(/semi.major axis/i);
    expect(() => elementsToState({ ...leoOrbit, e: 1 })).toThrow(/eccentricity/i);
    expect(() => elementsToState({ ...leoOrbit, i: Number.NaN })).toThrow(/inclination/i);
    expect(() => propagate(leoOrbit, Number.NaN)).toThrow(/elapsed time/i);
  });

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


describe('epoch-explicit ground-track sampling', () => {
  test('uses the caller-supplied epoch for every Earth-fixed sample', () => {
    const epoch = new Date('2031-04-05T06:07:08.000Z');
    const samples = sampleOrbitAtEpoch(leoOrbit, 60, epoch, 30);

    expect(samples).toHaveLength(3);
    expect(samples.map(sample => sample.t)).toEqual([0, 30, 60]);
    expect(samples[0].lla).toEqual(
      expect.objectContaining({
        lat: expect.any(Number),
        lon: expect.any(Number),
        alt: expect.any(Number),
      }),
    );
    expect(samples[0].lla).toEqual(
      expect.objectContaining(
        stateToLla(propagateState(leoOrbit, 0).r, epoch).lla,
      ),
    );
  });

  test('attaches the declared frame, units-by-field and epoch to propagated states', () => {
    const epoch = new Date('2031-04-05T06:07:08.000Z');
    const state = propagateStateAtEpoch(leoOrbit, 60, epoch);
    expect(state.stateVector).toMatchObject({
      frame: 'KEPLERIAN_ECI_APPROX',
      timeScale: 'UTC',
      epoch: '2031-04-05T06:08:08.000Z',
    });
    expect(state.stateVector.positionKm).toHaveLength(3);
    expect(state.stateVector.velocityKmS).toHaveLength(3);
  });

  test('includes a non-step-aligned analysis-window endpoint', () => {
    const samples = sampleOrbitAtEpoch(leoOrbit, 45, new Date('2031-04-05T06:07:08.000Z'), 30);
    expect(samples.map(sample => sample.t)).toEqual([0, 30, 45]);
  });

  test('rejects invalid epochs, durations and sample steps', () => {
    const epoch = new Date('2031-04-05T06:07:08.000Z');
    expect(() => sampleOrbitAtEpoch(leoOrbit, 60, new Date('invalid'), 30)).toThrow(/epoch/i);
    expect(() => sampleOrbitAtEpoch(leoOrbit, -1, epoch, 30)).toThrow(/duration/i);
    expect(() => sampleOrbitAtEpoch(leoOrbit, 60, epoch, 0)).toThrow(/step/i);
  });
});

describe('inertial/Earth-fixed rotation invariants', () => {
  test('rejects malformed vectors and invalid Earth-rotation epochs', () => {
    expect(() => eciToEcef([1, 2], new Date('2026-01-01T00:00:00.000Z'))).toThrow(/three finite/i);
    expect(() => ecefToEci([1, 2, 3], new Date('invalid'))).toThrow(/epoch/i);
    expect(() => ecefToLla([1, Number.NaN, 3])).toThrow(/three finite/i);
  });

  test('matches the published J2000 GMST anchor for an inertial unit vector', () => {
    // Vallado GMST polynomial anchor at 2000-01-01 12:00:00 UTC.
    const epoch = new Date('2000-01-01T12:00:00.000Z');
    const [x, y, z] = eciToEcef([1, 0, 0], epoch);
    const measuredGmstDeg = (Math.atan2(-y, x) * 180 / Math.PI + 360) % 360;
    expect(measuredGmstDeg).toBeCloseTo(280.46061837, 8);
    expect(z).toBe(0);
  });

  test('preserves vector norm and round-trips through the same epoch rotation', () => {
    const epoch = new Date('2026-01-01T12:00:00.000Z');
    const inertial: [number, number, number] = [6524.834, 6862.875, 6448.296];
    const earthFixed = eciToEcef(inertial, epoch);
    const recovered = ecefToEci(earthFixed, epoch);

    expect(Math.hypot(...earthFixed)).toBeCloseTo(Math.hypot(...inertial), 10);
    recovered.forEach((component, index) => {
      expect(component).toBeCloseTo(inertial[index], 10);
    });
  });
  test('treats a zero-duration sample request as one epoch sample', () => {
    const samples = sampleOrbitAtEpoch(leoOrbit, 0, new Date('2031-04-05T06:07:08.000Z'), 30);
    expect(samples).toHaveLength(1);
    expect(samples[0].t).toBe(0);
  });

  test('rejects sampling requests that exceed the documented sample budget', () => {
    const epoch = new Date('2031-04-05T06:07:08.000Z');
    expect(() => sampleOrbitAtEpoch(leoOrbit, 100_000, epoch, 1)).toThrow(/sample budget/i);
  });

});
