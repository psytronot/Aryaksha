import { burnMs, burnsBetween, type Burn, type Motion } from './burns';
import { propagateBackwards, propagatePerturbed, type OrbitState, type Vec3 } from '../orbitalLabDynamics';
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

/**
 * Moves a state forward, or back if seconds is negative. Burns happen at fixed times, so when there are any
 * the time of the state, `startMs`, is needed. A state at the exact time of a burn is the one after it.
 */
export function propagate(state: OrbitState, seconds: number, forces: Motion, startMs?: number, tolerance = TOLERANCE): OrbitState {
  if (!forces.burns?.length) return coast(state, seconds, forces, tolerance);
  if (startMs === undefined) throw new Error('A start time is needed to apply manoeuvres.');
  const forward = seconds >= 0;
  let at = state, done = 0;
  for (const burn of burnsBetween(forces.burns, startMs, startMs + seconds * 1000)) {
    const when = (burnMs(burn) - startMs) / 1000;
    at = coast(at, when - done, forces, tolerance);
    at = forward ? applyBurn(at, burn) : undoBurn(at, burn);
    done = when;
  }
  return coast(at, seconds - done, forces, tolerance);
}

function coast(state: OrbitState, seconds: number, forces: Motion, tolerance: number): OrbitState {
  if (seconds === 0) return state;
  return seconds > 0 ? propagatePerturbed(state, seconds, forces, tolerance).finalState : propagateBackwards(state, -seconds, forces, tolerance);
}

/** States at each of the given times, in seconds after the start, which must not decrease. */
export function trajectory(start: OrbitState, times: number[], forces: Motion, startMs?: number, tolerance = TOLERANCE): OrbitState[] {
  let state = start, t = 0;
  return times.map(time => {
    state = propagate(state, time - t, forces, startMs === undefined ? undefined : startMs + t * 1000, tolerance);
    t = time;
    return state;
  });
}

/** A force value that can be estimated with the orbit. `apply` changes the forces by an amount in the parameter's own unit. */
export type ForceParameter = { offset: number; apply: (forces: Motion, amount: number) => Motion };

/**
 * Moves the state forward and returns the matrix that maps small changes at the start to the end.
 * Force parameters add rows and columns after the six state values; they do not change with time.
 */
export function propagateWithTransition(state: OrbitState, seconds: number, forces: Motion, parameters: ForceParameter[] = [], startMs?: number): { state: OrbitState; transition: Matrix } {
  const columns = OFFSETS.map((offset, i) => {
    const plus = toVector(propagate(shifted(state, i, offset), seconds, forces, startMs, DERIVATIVE_TOLERANCE));
    const minus = toVector(propagate(shifted(state, i, -offset), seconds, forces, startMs, DERIVATIVE_TOLERANCE));
    return plus.map((value, k) => (value - minus[k]) / (2 * offset));
  });
  parameters.forEach(({ offset, apply }) => {
    const plus = toVector(propagate(state, seconds, apply(forces, offset), startMs, DERIVATIVE_TOLERANCE)), minus = toVector(propagate(state, seconds, apply(forces, -offset), startMs, DERIVATIVE_TOLERANCE));
    columns.push(plus.map((value, k) => (value - minus[k]) / (2 * offset)));
  });
  columns.forEach((column, j) => parameters.forEach((_, i) => column.push(j === 6 + i ? 1 : 0)));
  return { state: propagate(state, seconds, forces, startMs), transition: columns[0].map((_, row) => columns.map(column => column[row])) };
}

/** Unit vectors away from Earth, along the motion, and across the orbit plane. */
export function radialFrame(state: OrbitState): Vec3[] {
  const radial = combine(state.positionKm, 1 / norm(state.positionKm), [0, 0, 0], 0);
  const h = cross(state.positionKm, state.velocityKmS), across = combine(h, 1 / norm(h), [0, 0, 0], 0);
  return [radial, cross(across, radial), across];
}

/** Velocity in km/s given by a burn, for the motion just before it. */
const burnVelocity = (before: OrbitState, burn: Burn): Vec3 => {
  const [radial, along, across] = radialFrame(before), [a, b, c] = burn.deltaVMS.map(v => v / 1000);
  return combine(combine(radial, a, along, b), 1, across, c);
};
const applyBurn = (before: OrbitState, burn: Burn): OrbitState => ({ positionKm: before.positionKm, velocityKmS: combine(before.velocityKmS, 1, burnVelocity(before, burn), 1) });

/** The burn's directions follow the motion before it, which is not known yet, so it is found by repetition. */
function undoBurn(after: OrbitState, burn: Burn): OrbitState {
  let before = after;
  for (let i = 0; i < 60; i++) {
    const velocityKmS = combine(after.velocityKmS, 1, burnVelocity(before, burn), -1), moved = norm(combine(velocityKmS, 1, before.velocityKmS, -1));
    before = { positionKm: after.positionKm, velocityKmS };
    if (moved < 1e-14) break;
  }
  return before;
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
