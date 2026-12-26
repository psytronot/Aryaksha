import type { OrbitState } from '../orbitalLabDynamics';
import { fitBatch, reducedChiSquareLimits, type EstimationSetup } from './batch';
import { addMatrix, congruence, identity, type Matrix } from './linalg';
import { MEASUREMENT_KINDS, normalisedDifference, type Observation } from './observations';
import { OFFSETS, propagateWithTransition, shifted, toState, toVector } from './trajectory';

export type FilterPoint = { timeMs: number; state: OrbitState; covariance: Matrix; sigmaM: number; accepted: number; rejected: number };
export type FilterRun = {
  points: FilterPoint[]; acceptedCount: number; rejectedCount: number;
  /** Mean squared normalised innovation. Near 1 when the filter is consistent. */
  innovationRatio: number | null;
  /** The filter turned away so many measurements that its orbit no longer follows the data. */
  lost: boolean;
};

/** Used when the opening observations cannot fix an orbit alone: 10 km and 20 m/s. */
const WIDE_START_SIGMAS = [10, 10, 10, 0.02, 0.02, 0.02];
const MAX_STEP_S = 300;
const CORRELATION_S = 60;

export const positionSigmaM = (p: Matrix) => Math.sqrt(p[0][0] + p[1][1] + p[2][2]) * 1000;

type FilterStart = { state: OrbitState; covariance: Matrix; timeS: number; observations: Observation[] };

const PASS_GAP_MS = 600_000;
/** With a larger uncertainty a bad measurement looks plausible, and one accepted by mistake is not undone later. */
const HANDOVER_SIGMA_M = 200;

/**
 * Fits the opening passes, then leaves those observations out of the filter so that none is counted
 * twice. Passes are added until the fit can predict the next one to within 200 m and agrees with its own noise level.
 */
function openingFit(start: OrbitState, startS: number, setup: EstimationSetup): FilterStart {
  const { tracker, forces } = setup, startMs = tracker.epochMs + startS * 1000;
  const available = setup.observations.filter(o => o.timeMs >= startMs - 1e-3);
  const wide = { state: start, covariance: identity(6).map((row, i) => row.map(v => v * WIDE_START_SIGMAS[i] ** 2)), timeS: startS, observations: available };
  const breaks = available.flatMap((o, i) => (i > 0 && o.timeMs - available[i - 1].timeMs > PASS_GAP_MS ? [i] : []));
  // One long pass: half opens the filter and half is left for it to process.
  const half = available.findIndex(o => o.timeMs >= available[Math.floor(available.length / 2)].timeMs);
  let best: FilterStart = wide, state = start;
  for (const count of breaks.length ? breaks : [half]) {
    const opening = available.slice(0, count);
    if (opening.length < 3) continue;
    try {
      const fit = fitBatch(state, { ...setup, observations: opening, tracker: tracker.startingAt(startMs) });
      state = fit.state;
      const lastMs = opening[opening.length - 1].timeMs, atLast = propagateWithTransition(fit.state, (lastMs - startMs) / 1000, forces, [], startMs);
      const covariance = congruence(atLast.transition, fit.covariance);
      best = { state: atLast.state, covariance, timeS: (lastMs - tracker.epochMs) / 1000, observations: available.slice(count) };
      const ahead = propagateWithTransition(atLast.state, (available[count].timeMs - lastMs) / 1000, forces, [], lastMs);
      if (positionSigmaM(congruence(ahead.transition, covariance)) <= HANDOVER_SIGMA_M && fit.reducedChiSquare <= reducedChiSquareLimits(fit.degreesOfFreedom)[1]) break;
    } catch {
      // Not enough to fix an orbit yet; the next pass may be.
    }
  }
  return best;
}

/**
 * Extended Kalman filter: starts from a fit to the opening passes, predicts to each later observation
 * time, then corrects with each measured value in turn.
 */
export function runFilter(start: OrbitState, startS: number, setup: EstimationSetup, processNoiseUmS2: number): FilterRun {
  const { tracker, forces, noise, rejectSigma } = setup;
  const opening = openingFit(start, startS, setup);
  let state = opening.state, t = opening.timeS, p = opening.covariance;
  const density = (processNoiseUmS2 * 1e-9) ** 2 * CORRELATION_S;
  const points: FilterPoint[] = [{ timeMs: tracker.epochMs + t * 1000, state, covariance: p, sigmaM: positionSigmaM(p), accepted: 0, rejected: 0 }];
  let ratioSum = 0, ratioCount = 0;

  const groups = new Map<number, Observation[]>();
  for (const o of opening.observations) groups.set(o.timeMs, [...(groups.get(o.timeMs) ?? []), o]);

  for (const [timeMs, group] of groups) {
    const target = (timeMs - tracker.epochMs) / 1000;
    while (target - t > 1e-9) {
      const dt = Math.min(MAX_STEP_S, target - t), moved = propagateWithTransition(state, dt, forces, [], tracker.epochMs + t * 1000);
      const process = Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (_, j) => (i % 3 !== j % 3 ? 0
        : density * (i < 3 && j < 3 ? dt ** 3 / 3 : i >= 3 && j >= 3 ? dt : dt ** 2 / 2))));
      state = moved.state;
      p = addMatrix(congruence(moved.transition, p), process);
      t = target - t <= MAX_STEP_S ? target : t + dt;
    }

    let accepted = 0, rejected = 0;
    for (const o of group) for (const kind of MEASUREMENT_KINDS) {
      if (o[kind] === undefined) continue;
      const linearise = (at: OrbitState) => {
        const predicted = tracker.measure(at, o.station, t);
        const h = OFFSETS.map((offset, k) => normalisedDifference(kind,
          tracker.measure(shifted(at, k, offset), o.station, t)[kind], tracker.measure(shifted(at, k, -offset), o.station, t)[kind], predicted.elevation, noise) / (2 * offset));
        const ph = p.map(row => row.reduce((sum, v, k) => sum + v * h[k], 0));
        return { h, ph, s: h.reduce((sum, v, k) => sum + v * ph[k], 0) + 1, miss: normalisedDifference(kind, o[kind]!, predicted[kind], predicted.elevation, noise) };
      };
      const prior = toVector(state);
      let line = linearise(state);
      const ratio = line.miss ** 2 / line.s;
      if (ratio > rejectSigma ** 2) { rejected++; continue; }
      // Repeat the linearisation about the corrected state while the start is still far off.
      let corrected = prior;
      for (let pass = 0; pass < 4; pass++) {
        const offset = line.h.reduce((sum, v, k) => sum + v * (prior[k] - corrected[k]), 0);
        const next = prior.map((v, k) => v + line.ph[k] / line.s * (line.miss - offset));
        const moved = Math.hypot(next[0] - corrected[0], next[1] - corrected[1], next[2] - corrected[2]);
        corrected = next;
        if (moved < 1e-4) break;
        line = linearise(toState(corrected));
      }
      state = toState(corrected);
      const gain = line.ph.map(v => v / line.s);
      // Joseph form keeps the covariance symmetric and positive.
      const reduce = identity(6).map((row, i) => row.map((v, j) => v - gain[i] * line.h[j]));
      p = addMatrix(congruence(reduce, p), gain.map(a => gain.map(b => a * b)));
      accepted++;
      ratioSum += ratio; ratioCount++;
    }
    points.push({ timeMs, state, covariance: p, sigmaM: positionSigmaM(p), accepted, rejected });
  }
  const acceptedCount = points.reduce((sum, x) => sum + x.accepted, 0), rejectedCount = points.reduce((sum, x) => sum + x.rejected, 0);
  return { points, innovationRatio: ratioCount ? ratioSum / ratioCount : null, acceptedCount, rejectedCount, lost: rejectedCount > 0.2 * (acceptedCount + rejectedCount) };
}
