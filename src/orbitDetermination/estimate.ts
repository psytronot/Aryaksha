import { EARTH_RADIUS_KM, MU_EARTH_KM3_S2, type OrbitState, type Vec3 } from '../orbitalLabDynamics';
import { fitBatch, reducedChiSquareLimits, type BatchFit, type EstimationSetup } from './batch';
import type { Burn, Motion } from './burns';
import { searchForBurn, type BurnSearch } from './burnSearch';
import { runFilter, type FilterRun } from './filter';
import { initialOrbit } from './initialOrbit';
import { congruence, type Matrix } from './linalg';
import { forceParameter, removeBiases, type Biases, type ForceUnknown, type SolveFor } from './unknowns';
import { cross, type MeasurementKind, dot, MAX_ARC_HOURS, norm, Tracker, type Noise, type Observation, type Station } from './observations';
import { positionDifferenceM, positionSigmasM, propagate, propagateWithTransition } from './trajectory';

export type EstimationInput = {
  observations: Observation[]; stations: Station[]; forces: Motion; noise: Noise;
  rejectSigma: number; processNoiseUmS2: number;
  /** Used instead of the three-position method. Applies at the first observation. */
  startState?: OrbitState;
  /** Values to estimate besides the orbit. */
  solveFor?: SolveFor;
  /** Look for one engine burn that is not in the forces. */
  findBurn?: boolean;
  /** Allow for signal travel time and the bending and delay in the air. */
  signalEffects?: boolean;
  truth?: { state: OrbitState; epochMs: number; forces: Motion; biases?: Biases };
};
/** Units: Cd has none, push is m/s², burns are m/s (radial, along, across), biases are km, degrees or km/s. */
export type SolvedValue = { value: number; sigma: number; truth?: number; determined: boolean } & (
  { type: 'bias'; station: string; kind: MeasurementKind } | { type: 'drag' } | { type: 'push'; axis: number } | { type: 'burn'; timeMs: number; axis: number }
);
export type OrbitalElements = { semiMajorAxisKm: number; eccentricity: number; inclinationDeg: number; raanDeg: number; periapsisAltitudeKm: number; apoapsisAltitudeKm: number; periodMin: number };
export type Prediction = { hoursAfterLast: number; sigmasM: [number, number, number]; errorM?: [number, number, number] };
export type Consistency = 'consistent' | 'larger' | 'smaller';
export type Estimate = {
  solved: SolvedValue[];
  /** Manoeuvres that were to be estimated but have no tracking on both sides. */
  unseenBurnsMs: number[];
  /** Present when an unplanned burn was looked for. One that was found is part of the fit. `truth` is the nearest simulated burn that was not entered. */
  burnSearch?: BurnSearch & { truth?: Burn };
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

function solvedValues({ unknowns, values, fullCovariance, forces }: BatchFit, truth: EstimationInput['truth']): SolvedValue[] {
  return unknowns.flatMap((unknown, i): SolvedValue[] | SolvedValue => {
    // A burn that was looked for is reported by the search, with its time.
    if (unknown.type === 'burnDelay' || (unknown.type === 'burn' && unknowns.some(u => u.type === 'burnDelay' && u.timeMs === unknown.timeMs))) return [];
    const sigma = Math.sqrt(fullCovariance[6 + i][6 + i]), determined = sigma < 0.5 * unknown.startSigma;
    if (unknown.type === 'drag') {
      const cd = forces.drag!.cd, real = truth?.forces.drag, model = forces.drag!;
      // Only Cd × area ÷ mass matters, so the true value is put in the estimator's area and mass.
      return { type: 'drag', value: cd, sigma: cd * sigma, determined, truth: truth && (real ? real.cd * real.areaM2 / real.massKg * model.massKg / model.areaM2 : 0) };
    }
    if (unknown.type === 'burn') {
      const { timeMs, axis } = unknown, whole = forces.burns!.find(b => b.timeMs === timeMs)!.deltaVMS[axis];
      // The time entered may differ a little from the true one, so the nearest true burn is compared.
      const real = [...truth?.forces.burns ?? []].sort((a, b) => Math.abs(a.timeMs - timeMs) - Math.abs(b.timeMs - timeMs))[0];
      return { type: 'burn', timeMs, axis, value: whole, sigma, determined, truth: truth && (real && Math.abs(real.timeMs - timeMs) <= PASS_GAP_MS ? real.deltaVMS[axis] : 0) };
    }
    if (unknown.type !== 'bias') return { type: 'push', axis: unknown.axis, value: values[i], sigma, determined, truth: truth && (truth.forces.constantAccelerationMS2?.[unknown.axis] ?? 0) };
    return { type: 'bias', station: unknown.station, kind: unknown.kind, value: values[i], sigma, determined, truth: truth && (truth.biases?.[unknown.station]?.[unknown.kind] ?? 0) };
  });
}

const PASS_GAP_MS = 600_000, CLOSE_PASSES = 4;

/**
 * Fits a short stretch first and lets it grow, so the first guess never has to predict far ahead. The first
 * passes join one at a time, nearest first, because an orbit from one or two passes is still a poor predictor.
 * Each stretch is solved for the orbit at its own first observation: a state hours outside the data is far
 * harder to pin down. The start applies at `startMs`.
 */
function fitGrowing(start: OrbitState, startMs: number, fromMs: number, toMs: number, setup: EstimationSetup): BatchFit {
  const all = setup.observations, firstMs = all[0].timeMs, lastMs = all[all.length - 1].timeMs;
  let low = fromMs, high = toMs, earlier: { fit: BatchFit; atMs: number } | undefined;
  for (;;) {
    const window = all.filter(o => o.timeMs >= low && o.timeMs <= high), whole = window.length === all.length;
    const fit: BatchFit = fitBatch(
      propagate(start, (window[0].timeMs - startMs) / 1000, setup.forces, startMs),
      { ...setup, observations: window, tracker: setup.tracker.startingAt(window[0].timeMs), cautious: !whole },
      earlier && { ...earlier.fit, state: propagate(earlier.fit.state, (window[0].timeMs - earlier.atMs) / 1000, earlier.fit.forces, earlier.atMs) });
    if (whole) return fit;
    earlier = { fit, atMs: window[0].timeMs };
    if (window.filter((o, i) => i > 0 && o.timeMs - window[i - 1].timeMs > PASS_GAP_MS).length + 1 < CLOSE_PASSES) {
      const before = all.filter(o => o.timeMs < low).length - 1, after = all.findIndex(o => o.timeMs > high);
      if (after < 0 || (before >= 0 && low - all[before].timeMs < all[after].timeMs - high)) {
        let i = before;
        while (i > 0 && all[i].timeMs - all[i - 1].timeMs <= PASS_GAP_MS) i--;
        low = all[i].timeMs;
      } else {
        let i = after;
        while (i < all.length - 1 && all[i + 1].timeMs - all[i].timeMs <= PASS_GAP_MS) i++;
        high = all[i].timeMs;
      }
    } else {
      const reach = Math.max(high - low, 1_200_000) * 2;
      low = Math.max(firstMs, low - reach);
      high = Math.min(lastMs, high + reach);
    }
  }
}

/** A large burn can stop one orbit from fitting at all, so the search still runs then. */
function fitWithSearch(fitPlain: () => BatchFit, setup: EstimationSetup, complete: boolean): { batch: BatchFit; search: BurnSearch } {
  let plain: BatchFit | undefined, problem: unknown;
  try { plain = fitPlain(); } catch (cause) { problem = cause; }
  const { search, fit } = searchForBurn(setup, plain, complete), batch = fit ?? plain;
  if (!batch) throw problem;
  return { batch, search };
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

  const tracker = new Tracker(epochMs, input.stations, input.signalEffects);
  const setup: EstimationSetup = { observations, tracker, forces: input.forces, noise: input.noise, rejectSigma: input.rejectSigma,
    solveFor: input.solveFor && Object.values(input.solveFor).some(Boolean) ? input.solveFor : undefined };
  const first = input.startState ? undefined : initialOrbit(observations, tracker, input.forces, input.noise);
  const filterStart = input.startState ?? first!.state, filterStartS = first?.timeS ?? 0;
  const passTimes = first?.pass.observations;
  const fitPlain = () => fitGrowing(
    filterStart, epochMs + filterStartS * 1000,
    passTimes ? passTimes[0].timeMs : epochMs,
    passTimes ? passTimes[passTimes.length - 1].timeMs : lastMs, setup);
  const { batch, search } = input.findBurn ? fitWithSearch(fitPlain, setup, !!input.truth) : { batch: fitPlain(), search: undefined };
  // The filter only follows the orbit, so it is given the forces and biases the full fit found.
  const filter = runFilter(filterStart, filterStartS, { ...setup, observations: removeBiases(observations, batch.biases), forces: batch.forces, solveFor: undefined }, input.processNoiseUmS2);

  const entered = input.forces.burns ?? [], foundMs = search?.burn?.timeMs;
  const missed = (input.truth?.forces.burns ?? []).filter(b => b.timeMs > epochMs && b.timeMs <= lastMs && !entered.some(e => Math.abs(e.timeMs - b.timeMs) <= PASS_GAP_MS));
  const burnSearch = search && { ...search, truth: missed.sort((a, b) => (foundMs === undefined ? a.timeMs - b.timeMs : Math.abs(a.timeMs - foundMs) - Math.abs(b.timeMs - foundMs)))[0] };

  const truthAt = (timeMs: number) => propagate(input.truth!.state, (timeMs - input.truth!.epochMs) / 1000, input.truth!.forces, input.truth!.epochMs);
  const chiSquareLimits = reducedChiSquareLimits(batch.degreesOfFreedom);

  const predictions: Prediction[] = [];
  let state = batch.state, atMs = epochMs;
  let atLast = state;
  // Force values keep their uncertainty after tracking stops, so it is carried forward with the orbit.
  const forceIndex = batch.unknowns.flatMap((u, i) => (u.type === 'bias' ? [] : [i]));
  const keep = [0, 1, 2, 3, 4, 5, ...forceIndex.map(i => 6 + i)];
  const parameters = forceIndex.map(i => forceParameter(batch.unknowns[i] as ForceUnknown));
  let covariance: Matrix = keep.map(i => keep.map(j => batch.fullCovariance[i][j]));
  for (const hoursAfterLast of [0, 6, 24]) {
    const target = lastMs + hoursAfterLast * 3_600_000;
    const moved = propagateWithTransition(state, (target - atMs) / 1000, batch.forces, parameters, atMs);
    state = moved.state; covariance = congruence(moved.transition, covariance); atMs = target;
    if (hoursAfterLast === 0) atLast = state;
    predictions.push({ hoursAfterLast, sigmasM: positionSigmasM(state, covariance), errorM: input.truth && positionDifferenceM(state, truthAt(target)) });
  }

  let filterErrorsM: number[] | undefined;
  if (input.truth) {
    let truth = truthAt(filter.points[0].timeMs), truthMs = filter.points[0].timeMs;
    filterErrorsM = filter.points.map(point => {
      truth = propagate(truth, (point.timeMs - truthMs) / 1000, input.truth!.forces, truthMs);
      truthMs = point.timeMs;
      return norm(positionDifferenceM(point.state, truth));
    });
  }

  return {
    epochMs, startMethod: first?.method ?? 'Entered state', startStation: first?.pass.station,
    batch, burnSearch, chiSquareLimits, solved: solvedValues(batch, input.truth),
    unseenBurnsMs: input.solveFor?.burns ? (input.forces.burns ?? []).map(b => b.timeMs).filter(timeMs => timeMs <= epochMs || timeMs > lastMs) : [],
    consistency: batch.reducedChiSquare > chiSquareLimits[1] ? 'larger' : batch.reducedChiSquare < chiSquareLimits[0] ? 'smaller' : 'consistent',
    elements: elementsOf(batch.state), sigmasM: positionSigmasM(batch.state, batch.covariance),
    truthErrorM: input.truth && positionDifferenceM(batch.state, truthAt(epochMs)),
    predictions, filter, filterErrorsM,
    filterMinusBatchM: norm(positionDifferenceM(filter.points[filter.points.length - 1].state, atLast))
  };
}
