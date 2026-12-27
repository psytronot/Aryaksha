import type { OrbitState, Vec3 } from '../orbitalLabDynamics';
import { burnsBetween, type Motion } from './burns';
import { MEASUREMENT_KINDS, type MeasurementKind, type Observation } from './observations';
import { toState, type ForceParameter } from './trajectory';

/** What to estimate besides the six orbit values. */
export type SolveFor = { stationBias?: boolean; drag?: boolean; push?: boolean; burns?: boolean;
  /** One of the burns, by its timeMs, whose size and time are both estimated. */
  unplannedBurnMs?: number;
  /** Keeps the time of that burn as given and estimates only its size. */
  holdBurnTime?: boolean };
/** A constant error in what one station reports: km, degrees or km/s, measured minus true. */
export type StationBias = Partial<Record<MeasurementKind, number>>;
export type Biases = Record<string, StationBias>;

/**
 * One value estimated with the orbit. All start at zero with a wide starting uncertainty, so a value the
 * data say nothing about stays near zero with a large uncertainty instead of breaking the fit.
 * Plain data only: the page receives it from a worker.
 */
export type Unknown = { startSigma: number } & (
  | { type: 'bias'; station: string; kind: MeasurementKind }
  | { type: 'drag' | 'push'; axis: number }
  /** A change to the entered size of a burn, in m/s. */
  | { type: 'burn'; timeMs: number; axis: number }
  /** Seconds between the given and the real time of a burn. */
  | { type: 'burnDelay'; timeMs: number; axis: 0 }
);
export type ForceUnknown = Extract<Unknown, { axis: number }>;

/** Drag is estimated as the logarithm of its strength, which keeps it positive. This allows about 10 times either way at 2 sigma. */
const DRAG_START_SIGMA = Math.log(10) / 2;
/** m/s². Far above any leak or steady thrust that would still leave a recognisable orbit. */
const PUSH_START_SIGMA = 1e-4;
/** m/s in each direction. Larger burns are possible but rarely leave an orbit that the next pass can follow. */
const BURN_START_SIGMA = 100;
/** Seconds. Wide enough to say nothing about the time within the gap between two passes. */
const DELAY_START_SIGMA = 36_000;
const BIAS_START_SIGMA: Record<MeasurementKind, number> = { range: 100, azimuth: 5, elevation: 5, rangeRate: 1 };

const scaleDrag = (forces: Motion, amount: number): Motion => ({ ...forces, drag: forces.drag && { ...forces.drag, cd: forces.drag.cd * Math.exp(amount) } });
const addPush = (axis: number) => (forces: Motion, amount: number): Motion => ({
  ...forces, constantAccelerationMS2: (forces.constantAccelerationMS2 ?? [0, 0, 0]).map((v, i) => (i === axis ? v + amount : v)) as Vec3
});

const changeBurn = (timeMs: number, axis: number) => (forces: Motion, amount: number): Motion => ({
  ...forces, burns: forces.burns?.map(burn => (burn.timeMs === timeMs ? { ...burn, deltaVMS: burn.deltaVMS.map((v, i) => (i === axis ? v + amount : v)) as Vec3 } : burn))
});

const delayBurn = (timeMs: number) => (forces: Motion, amount: number): Motion => ({
  ...forces, burns: forces.burns?.map(burn => (burn.timeMs === timeMs ? { ...burn, delayS: (burn.delayS ?? 0) + amount } : burn))
});

/** How an estimated force value changes the forces, and the step used for its numerical derivative. */
export const forceParameter = (unknown: ForceUnknown): ForceParameter => {
  if (unknown.type === 'drag') return { offset: 0.1, apply: scaleDrag };
  if (unknown.type === 'burn') return { offset: 0.1, apply: changeBurn(unknown.timeMs, unknown.axis) };
  if (unknown.type === 'burnDelay') return { offset: 5, apply: delayBurn(unknown.timeMs) };
  return { offset: 1e-7, apply: addPush(unknown.axis) };
};

export function listUnknowns(solveFor: SolveFor, forces: Motion, observations: Observation[], cautious = false): Unknown[] {
  const list: Unknown[] = [];
  if (solveFor.drag) {
    if (!forces.drag || !(forces.drag.cd > 0)) throw new Error('To estimate drag, turn on air drag in the estimator and enter a drag coefficient above zero.');
    list.push({ type: 'drag', axis: 0, startSigma: DRAG_START_SIGMA });
  }
  if (solveFor.push) for (const axis of [0, 1, 2]) list.push({ type: 'push', axis, startSigma: PUSH_START_SIGMA });
  if (observations.length) {
    // Only a burn with tracking on both sides changes what the stations see.
    for (const { timeMs } of burnsBetween(forces.burns ?? [], observations[0].timeMs, observations[observations.length - 1].timeMs)) {
      if (!solveFor.burns && timeMs !== solveFor.unplannedBurnMs) continue;
      for (const axis of [0, 1, 2]) list.push({ type: 'burn', timeMs, axis, startSigma: BURN_START_SIGMA });
      if (timeMs === solveFor.unplannedBurnMs && !solveFor.holdBurnTime) list.push({ type: 'burnDelay', timeMs, axis: 0, startSigma: DELAY_START_SIGMA });
    }
  }
  if (solveFor.stationBias) {
    for (const station of [...new Set(observations.map(o => o.station))].sort()) for (const kind of MEASUREMENT_KINDS) {
      if (observations.some(o => o.station === station && o[kind] !== undefined)) list.push({ type: 'bias', station, kind, startSigma: BIAS_START_SIGMA[kind] });
    }
  }
  return cautious ? list.map(u => (u.type === 'burn' || u.type === 'burnDelay' ? u : { ...u, startSigma: u.startSigma / (u.type === 'drag' ? 4 : 100) })) : list;
}

export const sameUnknown = (a: Unknown, b: Unknown) => a.type === b.type
  && (a.type === 'bias' ? b.type === 'bias' && a.station === b.station && a.kind === b.kind : b.type !== 'bias' && a.axis === b.axis && (!('timeMs' in a) || ('timeMs' in b && a.timeMs === b.timeMs)));

/** Splits a solution vector into the orbit, the forces it moves under and the station biases. */
export function unpack(vector: number[], unknowns: Unknown[], forces: Motion) {
  const biases: Biases = {};
  let applied = forces;
  unknowns.forEach((unknown, i) => {
    const value = vector[6 + i];
    if (unknown.type === 'bias') (biases[unknown.station] ??= {})[unknown.kind] = value;
    else applied = forceParameter(unknown).apply(applied, value);
  });
  return { state: toState(vector) as OrbitState, forces: applied, biases };
}

/** The observations as the stations would have reported them without their biases. */
export const removeBiases = (observations: Observation[], biases: Biases): Observation[] => observations.map(o => {
  const bias = biases[o.station];
  if (!bias) return o;
  const out = { ...o };
  for (const kind of MEASUREMENT_KINDS) if (o[kind] !== undefined && bias[kind] !== undefined) out[kind] = kind === 'azimuth' ? ((o[kind]! - bias[kind]!) % 360 + 360) % 360 : o[kind]! - bias[kind]!;
  return out;
});
