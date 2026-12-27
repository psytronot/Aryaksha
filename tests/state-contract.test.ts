import { describe, expect, it } from 'vitest';
import { assertCompatibleStateVectors, validateStateVector, type CartesianStateVector } from '../src/stateContract';

const classical: CartesianStateVector = {
  positionKm: [7000, 0, 0],
  velocityKmS: [0, 7.5, 0],
  frame: 'KEPLERIAN_ECI_APPROX',
  timeScale: 'UTC',
  epoch: '2026-01-01T00:00:00.000Z',
};

const sgp4: CartesianStateVector = {
  positionKm: [7000, 0, 0],
  velocityKmS: [0, 7.5, 0],
  frame: 'TEME',
  timeScale: 'UTC',
  epoch: '2026-01-01T00:00:00.000Z',
};

describe('explicit Cartesian state-vector contracts', () => {
  it('accepts a well-formed classical Keplerian state with UTC epoch metadata', () => {
    expect(validateStateVector(classical, 'classicalKeplerian')).toEqual(classical);
  });

  it('rejects frame relabelling and incompatible frame/time-scale pairs', () => {
    expect(() => validateStateVector({ ...sgp4, frame: 'EME2000' }, 'sgp4')).toThrow(/frame/i);
    expect(() => validateStateVector({ ...classical, timeScale: 'TAI' }, 'classicalKeplerian')).toThrow(/time scale/i);
  });

  it('rejects non-finite vectors and epochs without an explicit UTC designator', () => {
    expect(() => validateStateVector({ ...classical, positionKm: [7000, NaN, 0] })).toThrow(/finite/i);
    expect(() => validateStateVector({ ...classical, epoch: '2026-01-01T00:00:00' })).toThrow(/UTC/i);
  });

  it('does not permit arithmetic across TEME and the Keplerian inertial approximation', () => {
    expect(() => assertCompatibleStateVectors(classical, sgp4)).toThrow(/frame/i);
  });
});
