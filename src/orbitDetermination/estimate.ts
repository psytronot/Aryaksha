import { EARTH_RADIUS_KM, MU_EARTH_KM3_S2, type DynamicsConfig, type OrbitState, type Vec3 } from '../orbitalLabDynamics';
import { fitBatch, reducedChiSquareLimits, type BatchFit, type EstimationSetup } from './batch';
import { runFilter, type FilterRun } from './filter';
import { initialOrbit } from './initialOrbit';
import { congruence, type Matrix } from './linalg';
import { cross, dot, MAX_ARC_HOURS, norm, Tracker, type Noise, type Observation, type Station } from './observations';
import { positionDifferenceM, positionSigmasM, propagate, propagateWithTransition } from './trajectory';

export type EstimationInput = {
  observations: Observation[]; stations: Station[]; forces: DynamicsConfig; noise: Noise;
  rejectSigma: number; processNoiseUmS2: number;
  /** Used instead of the three-position method. Applies at the first observation. */
  startState?: OrbitState;
  truth?: { state: OrbitState; epochMs: number; forces: DynamicsConfig };
};
export type OrbitalElements = { semiMajorAxisKm: number; eccentricity: number; inclinationDeg: number; raanDeg: number; periapsisAltitudeKm: number; apoapsisAltitudeKm: number; periodMin: number };
export type Prediction = { hoursAfterLast: number; sigmasM: [number, number, number]; errorM?: [number, number, number] };
export type Consistency = 'consistent' | 'larger' | 'smaller';
export type Estimate = {
  epochMs: number; startMethod: 'Gibbs' | 'Herrick-Gibbs' | 'Entered state'; startStation?: string;
  batch: BatchFit; chiSquareLimits: [number, number]; consistency: Consistency; elements: OrbitalElements;
  sigmasM: [number, number, number]; truthErrorM?: [number, number, number];
  predictions: Prediction[]; filter: FilterRun; filterErrorsM?: number[]; filterMinusBatchM: number;
};

export function elementsOf({ positionKm: r, velocityKmS: v }: OrbitState): OrbitalElements {
  const mu = MU_EARTH_KM3_S2, radius = norm(r), h = cross(r, v), a = 1 / (2 / radius - dot(v, v) / mu);
  const vh = cross(v, h), e = norm(r.map((x, i) => vh[i] / mu - x / radius) as Vec3);
  return {
    semiMajorAxisKm: a, eccentricity: e, inclinationDeg: Math.acos(h[2] / norm(h)) * 180 / Math.PI,
    raanDeg: (Math.atan2(h[0], -h[1]) * 180 / Math.PI + 360) % 360,
    periapsisAltitudeKm: a * (1 - e) - EARTH_RADIUS_KM, apoapsisAltitudeKm: a * (1 + e) - EARTH_RADIUS_KM,
    periodMin: 2 * Math.PI * Math.sqrt(a ** 3 / mu) / 60
  };
}

/** Fits a short stretch first and lets it grow, so the first guess never has to predict far ahead. */
function fitGrowing(start: OrbitState, fromMs: number, toMs: number, setup: EstimationSetup): BatchFit {
  const all = setup.observations, firstMs = all[0].timeMs, lastMs = all[all.length - 1].timeMs;
  let low = fromMs, high = toMs, state = start;
  for (;;) {
    const window = all.filter(o => o.timeMs >= low && o.timeMs <= high), whole = window.length === all.length;
    const fit = fitBatch(state, { ...setup, observations: window });
    if (whole) return fit;
    state = fit.state;
    const reach = Math.max(high - low, 1_200_000) * 2;
    low = Math.max(firstMs, low - reach);
    high = Math.min(lastMs, high + reach);
  }
}

export function estimateOrbit(input: EstimationInput): Estimate {
  const observations = [...input.observations].sort((a, b) => a.timeMs - b.timeMs);
  if (!observations.length) throw new Error('There are no observations to process.');
  const { rangeM, angleDeg, rangeRateMS } = input.noise;
  if (![rangeM, angleDeg, rangeRateMS].every(v => Number.isFinite(v) && v > 0)) throw new Error('Each measurement noise must be greater than zero.');
  if (!(input.rejectSigma >= 3 && input.rejectSigma <= 100)) throw new Error('The rejection limit must be between 3 and 100 sigma.');
  if (!(input.processNoiseUmS2 >= 0 && input.processNoiseUmS2 <= 1000)) throw new Error('The unmodelled acceleration must be between 0 and 1,000 µm/s².');
  const epochMs = observations[0].timeMs, lastMs = observations[observations.length - 1].timeMs;
  if (lastMs - epochMs > MAX_ARC_HOURS * 3_600_000) throw new Error(`The observations span more than ${MAX_ARC_HOURS} hours. Split them into shorter arcs.`);

  const tracker = new Tracker(epochMs, input.stations);
  const setup: EstimationSetup = { observations, tracker, forces: input.forces, noise: input.noise, rejectSigma: input.rejectSigma };
  const first = input.startState ? undefined : initialOrbit(observations, tracker, input.forces, input.noise);
  const filterStart = input.startState ?? first!.state, filterStartS = first?.timeS ?? 0;
  const passTimes = first?.pass.observations;
  const batch = fitGrowing(
    propagate(filterStart, -filterStartS, input.forces),
    passTimes ? passTimes[0].timeMs : epochMs,
    passTimes ? passTimes[passTimes.length - 1].timeMs : lastMs, setup);
  const filter = runFilter(filterStart, filterStartS, setup, input.processNoiseUmS2);

  const truthAt = (timeMs: number) => propagate(input.truth!.state, (timeMs - input.truth!.epochMs) / 1000, input.truth!.forces);
  const chiSquareLimits = reducedChiSquareLimits(batch.degreesOfFreedom);

  const predictions: Prediction[] = [];
  let state = batch.state, covariance: Matrix = batch.covariance, atMs = epochMs;
  let atLast = state;
  for (const hoursAfterLast of [0, 6, 24]) {
    const target = lastMs + hoursAfterLast * 3_600_000;
    const moved = propagateWithTransition(state, (target - atMs) / 1000, input.forces);
    state = moved.state; covariance = congruence(moved.transition, covariance); atMs = target;
    if (hoursAfterLast === 0) atLast = state;
    predictions.push({ hoursAfterLast, sigmasM: positionSigmasM(state, covariance), errorM: input.truth && positionDifferenceM(state, truthAt(target)) });
  }

  let filterErrorsM: number[] | undefined;
  if (input.truth) {
    let truth = truthAt(filter.points[0].timeMs), truthMs = filter.points[0].timeMs;
    filterErrorsM = filter.points.map(point => {
      truth = propagate(truth, (point.timeMs - truthMs) / 1000, input.truth!.forces);
      truthMs = point.timeMs;
      return norm(positionDifferenceM(point.state, truth));
    });
  }

  return {
    epochMs, startMethod: first?.method ?? 'Entered state', startStation: first?.pass.station,
    batch, chiSquareLimits,
    consistency: batch.reducedChiSquare > chiSquareLimits[1] ? 'larger' : batch.reducedChiSquare < chiSquareLimits[0] ? 'smaller' : 'consistent',
    elements: elementsOf(batch.state), sigmasM: positionSigmasM(batch.state, batch.covariance),
    truthErrorM: input.truth && positionDifferenceM(batch.state, truthAt(epochMs)),
    predictions, filter, filterErrorsM,
    filterMinusBatchM: norm(positionDifferenceM(filter.points[filter.points.length - 1].state, atLast))
  };
}
