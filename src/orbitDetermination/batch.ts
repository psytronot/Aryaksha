import type { OrbitState } from '../orbitalLabDynamics';
import type { Motion } from './burns';
import { applyMatrix, invertSpd, type Matrix } from './linalg';
import { MEASUREMENT_KINDS, normalisedDifference, type MeasurementKind, type Noise, type Observation, type Tracker } from './observations';
import { DERIVATIVE_TOLERANCE, OFFSETS, shifted, toVector, trajectory } from './trajectory';
import { forceParameter, listUnknowns, sameUnknown, unpack, type Biases, type SolveFor, type Unknown } from './unknowns';

/** Measured minus predicted, divided by the expected noise. */
export type Residual = { timeMs: number; station: string; kind: MeasurementKind; value: number; used: boolean };
export type BatchFit = {
  state: OrbitState; covariance: Matrix; residuals: Residual[];
  /** Forces and station biases with the estimated values in place. */
  forces: Motion; biases: Biases;
  /** Values estimated besides the orbit. The full covariance covers the six orbit values, then these. */
  unknowns: Unknown[]; values: number[]; fullCovariance: Matrix;
  iterations: number; converged: boolean; usedCount: number; rejectedCount: number;
  /** Sum of squared normalised residuals over degrees of freedom. Near 1 when model and noise are right. */
  reducedChiSquare: number; degreesOfFreedom: number;
};
export type EstimationSetup = { observations: Observation[]; tracker: Tracker; forces: Motion; noise: Noise; rejectSigma: number; solveFor?: SolveFor;
  /** For a short stretch: keeps the extra values close to zero unless the data insist, so the orbit cannot run away. */
  cautious?: boolean };

const MAX_ITERATIONS = 25;
const MAX_ROUNDS = 12;
/** The first rounds pull gently on large residuals, so a bad measurement cannot drag the fit before it is found. */
const ROBUST_ROUNDS = 6;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

type Problem = EstimationSetup & { unknowns: Unknown[] };

function evaluate(vector: number[], { observations, tracker, noise, unknowns, forces: entered }: Problem): Residual[] {
  const { state, forces, biases } = unpack(vector, unknowns, entered);
  const times = observations.map(o => (o.timeMs - tracker.epochMs) / 1000);
  return trajectory(state, times, forces, tracker.epochMs).flatMap((at, i) => {
    const o = observations[i], predicted = tracker.measure(at, o.station, times[i]);
    return MEASUREMENT_KINDS.filter(kind => o[kind] !== undefined).map(kind => ({
      timeMs: o.timeMs, station: o.station, kind, used: true,
      value: normalisedDifference(kind, o[kind]!, predicted[kind] + (biases[o.station]?.[kind] ?? 0), predicted.elevation, noise)
    }));
  });
}

/** Change of every normalised measurement with each estimated value: the state at the epoch, then the unknowns. */
function sensitivity(vector: number[], { observations, tracker, noise, unknowns, forces: entered }: Problem): Matrix {
  const { state, forces } = unpack(vector, unknowns, entered);
  const times = observations.map(o => (o.timeMs - tracker.epochMs) / 1000);
  const compare = (plus: OrbitState[], minus: OrbitState[], offset: number) =>
     observations.flatMap((o, i) => {
      const high = tracker.measure(plus[i], o.station, times[i]), low = tracker.measure(minus[i], o.station, times[i]);
      return MEASUREMENT_KINDS.filter(kind => o[kind] !== undefined).map(kind => normalisedDifference(kind, high[kind], low[kind], (high.elevation + low.elevation) / 2, noise) / (2 * offset));
    });
  const columns = OFFSETS.map((offset, k) => compare(
    trajectory(shifted(state, k, offset), times, forces, tracker.epochMs, DERIVATIVE_TOLERANCE), trajectory(shifted(state, k, -offset), times, forces, tracker.epochMs, DERIVATIVE_TOLERANCE), offset));
  const elevations = unknowns.some(u => u.type === 'bias') ? trajectory(state, times, forces, tracker.epochMs, DERIVATIVE_TOLERANCE).map((at, i) => tracker.measure(at, observations[i].station, times[i]).elevation) : [];
  for (const unknown of unknowns) {
    if (unknown.type === 'bias') columns.push(observations.flatMap((o, i) => MEASUREMENT_KINDS.filter(kind => o[kind] !== undefined).map(kind =>
      (o.station === unknown.station && kind === unknown.kind ? normalisedDifference(kind, 1, 0, elevations[i], noise) : 0))));
    else {
      const { offset, apply } = forceParameter(unknown);
      columns.push(compare(trajectory(state, times, apply(forces, offset), tracker.epochMs, DERIVATIVE_TOLERANCE), trajectory(state, times, apply(forces, -offset), tracker.epochMs, DERIVATIVE_TOLERANCE), offset));
    }
  }
  return columns[0].map((_, row) => columns.map(column => column[row]));
}

/** The sensitivities at a finished fit: one row for each of its residuals. */
export const sensitivityOf = (fit: BatchFit, setup: EstimationSetup): Matrix => sensitivity([...toVector(fit.state), ...fit.values], { ...setup, unknowns: fit.unknowns });

type Limits = Map<MeasurementKind, number>;

/** Typical residual size for each measurement type, never below the expected noise. */
const typicalSizes = (residuals: Residual[]): Limits => new Map(MEASUREMENT_KINDS.map(kind =>
  [kind, Math.max(1, 1.4826 * median(residuals.filter(r => r.kind === kind).map(r => Math.abs(r.value))))]));

/** Cauchy loss when limits are given, plain least squares otherwise. */
const weight = (r: Residual, limits?: Limits) => (limits ? 1 / (1 + (r.value / (3 * limits.get(r.kind)!)) ** 2) : 1);
const cost = (residuals: Residual[], limits?: Limits) => residuals.reduce((sum, r) => {
  if (!r.used) return sum;
  if (!limits) return sum + r.value ** 2;
  const c2 = (3 * limits.get(r.kind)!) ** 2;
  return sum + c2 * Math.log1p(r.value ** 2 / c2);
}, 0);

/** The starting uncertainty of each unknown counts like one extra measurement of zero. */
const startCost = (vector: number[], unknowns: Unknown[]) => unknowns.reduce((sum, u, i) => sum + (vector[6 + i] / u.startSigma) ** 2, 0);

function normalEquations(partials: Matrix, residuals: Residual[], at: number[], unknowns: Unknown[], limits?: Limits) {
  const size = at.length, matrix = Array.from({ length: size }, () => new Array<number>(size).fill(0)), vector = new Array<number>(size).fill(0);
  unknowns.forEach((u, i) => { matrix[6 + i][6 + i] = u.startSigma ** -2; vector[6 + i] = -at[6 + i] / u.startSigma ** 2; });
  partials.forEach((row, i) => {
    if (!residuals[i].used) return;
    const w = weight(residuals[i], limits);
    for (let a = 0; a < size; a++) {
      vector[a] += w * row[a] * residuals[i].value;
      for (let b = 0; b < size; b++) matrix[a][b] += w * row[a] * row[b];
    }
  });
  return { matrix, vector };
}

/**
 * Weighted least squares over the whole arc with Levenberg-Marquardt damping. Once the fit settles,
 * measurements far outside the expected noise are set aside and the fit is repeated. An earlier fit of part
 * of the arc is used as the start when it matches the measurements better: one short pass can mislead.
 */
export function fitBatch(start: OrbitState, setup: EstimationSetup, earlier?: Pick<BatchFit, 'state' | 'unknowns' | 'values'>): BatchFit {
  const unknowns = listUnknowns(setup.solveFor ?? {}, setup.forces, setup.observations, setup.cautious), problem: Problem = { ...setup, unknowns };
  const fresh = [...toVector(start), ...unknowns.map(() => 0)];
  let solution = fresh, damping = 0, converged = false, iterations = 0;
  let residuals = evaluate(fresh, problem);
  if (earlier) {
    const continued = [...toVector(earlier.state), ...unknowns.map(unknown => earlier.values[earlier.unknowns.findIndex(other => sameUnknown(other, unknown))] ?? 0)];
    try {
      const other = evaluate(continued, problem), miss = (list: Residual[]) => median(list.map(r => Math.abs(r.value)));
      if (miss(other) <= miss(residuals)) { solution = continued; residuals = other; }
    } catch {
      // The earlier orbit hits Earth on the way. Keep the first guess.
    }
  }
  if (residuals.length < 7) throw new Error('At least seven measured values are needed to estimate six orbit values and check the fit.');
  let used = residuals.map(() => true);
  const mark = (list: Residual[]) => list.map((r, i) => ({ ...r, used: used[i] }));

  // Sensitivities are the slow part, so they are only worked out again when the state has moved.
  let partials: Matrix = [], partialsAt: number[] | undefined;
  const currentPartials = () => {
    if (partialsAt !== solution) { partials = sensitivity(solution, problem); partialsAt = solution; }
    return partials;
  };

  let robust = true;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    residuals = mark(residuals);
    converged = false;
    const limits = robust ? typicalSizes(residuals) : undefined;
    for (let inner = 0; inner < MAX_ITERATIONS && !converged; inner++) {
      iterations++;
      const { matrix, vector } = normalEquations(currentPartials(), residuals, solution, unknowns, limits);
      const before = cost(residuals, limits) + startCost(solution, unknowns);
      let accepted = false;
      for (let attempt = 0; attempt < 12 && !accepted; attempt++) {
        const inverse = invertSpd(matrix.map((row, i) => row.map((v, j) => (i === j ? v * (1 + damping) : v))));
        if (!inverse) {
          damping = Math.max(damping * 10, 1e-6);
          continue;
        }
        const step = applyMatrix(inverse, vector), candidate = solution.map((v, i) => v + step[i]);
        try {
          const next = mark(evaluate(candidate, problem)), after = cost(next, limits) + startCost(candidate, unknowns);
          const settled = damping < 1 && Math.abs(before - after) <= (limits ? 1e-4 : 1e-6) * before;
          if (after <= before) { solution = candidate; residuals = next; }
          if (after <= before || settled) {
            accepted = true;
            converged = settled || (damping < 1e-3 && step.every((s, i) => Math.abs(s) <= 0.01 * Math.sqrt(inverse[i][i])));
            damping = damping < 1e-7 ? 0 : damping / 10;
          }
        } catch {
          // The trial orbit hits Earth. Take a shorter step.
        }
        if (!accepted) damping = Math.max(damping * 10, 1e-4);
      }
      if (!accepted) break;
    }
    if (limits && round < ROBUST_ROUNDS - 1) {
      const now = typicalSizes(residuals);
      if ([...limits].some(([kind, size]) => now.get(kind)! < 0.8 * size)) continue;
    }
    robust = false;
    if (round === MAX_ROUNDS - 1) break;
    // Each measurement type is judged against its own middle residual, so a poor force model shows
    // up as large residuals instead of being hidden by setting good measurements aside.
    const scales = typicalSizes(residuals);
    const next = residuals.map(r => Math.abs(r.value) <= setup.rejectSigma * scales.get(r.kind)!);
    if (!limits && next.every((keep, i) => keep === used[i])) break;
    if (next.filter(Boolean).length < 7) throw new Error('Too few measurements agree with one orbit. Check the noise settings, station locations and timestamps.');
    used = next;
    residuals = mark(residuals);
    converged = false;
  }

  const fullCovariance = invertSpd(normalEquations(currentPartials(), residuals, solution, unknowns).matrix);
  if (!fullCovariance) throw new Error('These observations do not fix all six orbit values. Add another pass, station or measurement type.');
  const usedCount = residuals.filter(r => r.used).length, values = solution.slice(6);
  // An unknown the data barely touch does not use up a measurement, so it counts only in part.
  const learned = unknowns.reduce((sum, u, i) => sum + 1 - fullCovariance[6 + i][6 + i] / u.startSigma ** 2, 0);
  const degreesOfFreedom = usedCount - 6 - Math.round(learned);
  if (degreesOfFreedom < 1) throw new Error('Too few measurements remain after bad ones were set aside.');
  return {
    ...unpack(solution, unknowns, setup.forces), covariance: fullCovariance.slice(0, 6).map(row => row.slice(0, 6)), unknowns, values, fullCovariance, residuals, iterations, converged, usedCount, rejectedCount: residuals.length - usedCount,
    reducedChiSquare: cost(residuals) / degreesOfFreedom, degreesOfFreedom
  };
}

/** Range the reduced chi-square stays within 99% of the time if model and noise are right (Wilson-Hilferty). */
export function reducedChiSquareLimits(degreesOfFreedom: number): [number, number] {
  const spread = 2 / (9 * degreesOfFreedom);
  return [-2.5758, 2.5758].map(z => Math.max(0, 1 - spread + z * Math.sqrt(spread)) ** 3) as [number, number];
}
