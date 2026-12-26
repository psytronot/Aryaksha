import { propagatePerturbed, type DynamicsConfig, type OrbitState, type Vec3 } from '../orbitalLabDynamics';
import { congruence, type Matrix } from './linalg';
import { combine, cross, dot, norm } from './observations';

// Looser settings drift by metres over two days, more than the uncertainty of a good fit.
const TOLERANCE = 1e-12;
/** Derivatives need far less accuracy, because the same error cancels between the two shifted orbits. */
export const DERIVATIVE_TOLERANCE = 1e-9;
/** Offsets used for numerical derivatives: 100 m and 10 cm/s. */
export const OFFSETS = [0.1, 0.1, 0.1, 1e-4, 1e-4, 1e-4];

export const toVector = (s: OrbitState) => [...s.positionKm, ...s.velocityKmS];
export const toState = (y: number[]): OrbitState => ({ positionKm: [y[0], y[1], y[2]], velocityKmS: [y[3], y[4], y[5]] });
export const shifted = (s: OrbitState, index: number, amount: number) => toState(toVector(s).map((v, i) => (i === index ? v + amount : v)));

export function propagate(state: OrbitState, seconds: number, forces: DynamicsConfig, tolerance = TOLERANCE): OrbitState {
  if (seconds >= 0) return seconds === 0 ? state : propagatePerturbed(state, seconds, forces, tolerance).finalState;
  // Backwards by reversing the velocity. Exact for gravity and a steady push; drag is left out, so use this for first guesses only.
  const reversed = (s: OrbitState): OrbitState => ({ positionKm: s.positionKm, velocityKmS: s.velocityKmS.map(v => -v) as Vec3 });
  return reversed(propagatePerturbed(reversed(state), -seconds, { j2: forces.j2, constantAccelerationMS2: forces.constantAccelerationMS2 }, tolerance).finalState);
}

/** States at each of the given times, which must not decrease. */
export function trajectory(start: OrbitState, times: number[], forces: DynamicsConfig, tolerance = TOLERANCE): OrbitState[] {
  let state = start, t = 0;
  return times.map(time => {
    state = propagate(state, time - t, forces, tolerance);
    t = time;
    return state;
  });
}

/** A force value that can be estimated with the orbit. `apply` changes the forces by an amount in the parameter's own unit. */
export type ForceParameter = { offset: number; apply: (forces: DynamicsConfig, amount: number) => DynamicsConfig };

/**
 * Moves the state forward and returns the matrix that maps small changes at the start to the end.
 * Force parameters add rows and columns after the six state values; they do not change with time.
 */
export function propagateWithTransition(state: OrbitState, seconds: number, forces: DynamicsConfig, parameters: ForceParameter[] = []): { state: OrbitState; transition: Matrix } {
  const columns = OFFSETS.map((offset, i) => {
    const plus = toVector(propagate(shifted(state, i, offset), seconds, forces, DERIVATIVE_TOLERANCE));
    const minus = toVector(propagate(shifted(state, i, -offset), seconds, forces, DERIVATIVE_TOLERANCE));
    return plus.map((value, k) => (value - minus[k]) / (2 * offset));
  });
  parameters.forEach(({ offset, apply }, i) => {
    const plus = toVector(propagate(state, seconds, apply(forces, offset), DERIVATIVE_TOLERANCE)), minus = toVector(propagate(state, seconds, apply(forces, -offset), DERIVATIVE_TOLERANCE));
    columns.push(plus.map((value, k) => (value - minus[k]) / (2 * offset)));
    columns.forEach((column, j) => column.push(j === 6 + i ? 1 : 0));
  });
  return { state: propagate(state, seconds, forces), transition: columns[0].map((_, row) => columns.map(column => column[row])) };
}

/** Unit vectors away from Earth, along the motion, and across the orbit plane. */
export function radialFrame(state: OrbitState): Vec3[] {
  const radial = combine(state.positionKm, 1 / norm(state.positionKm), [0, 0, 0], 0);
  const h = cross(state.positionKm, state.velocityKmS), across = combine(h, 1 / norm(h), [0, 0, 0], 0);
  return [radial, cross(across, radial), across];
}

/** One-sigma position uncertainty in metres: radial, along-track, cross-track. */
export function positionSigmasM(state: OrbitState, covariance: Matrix): [number, number, number] {
  const block = covariance.slice(0, 3).map(row => row.slice(0, 3));
  const rotated = congruence(radialFrame(state), block);
  return [0, 1, 2].map(i => Math.sqrt(Math.max(0, rotated[i][i])) * 1000) as [number, number, number];
}

export function positionDifferenceM(state: OrbitState, reference: OrbitState): [number, number, number] {
  const difference = combine(state.positionKm, 1, reference.positionKm, -1);
  return radialFrame(reference).map(axis => dot(axis, difference) * 1000) as [number, number, number];
}
