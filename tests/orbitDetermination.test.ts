import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { propagate as sgp4, twoline2satrec } from 'satellite.js';
import { estimateOrbit, type EstimationInput } from '../src/orbitDetermination/estimate';
import { gibbs, herrickGibbs } from '../src/orbitDetermination/initialOrbit';
import { invertSpd, multiply } from '../src/orbitDetermination/linalg';
import { airDelayKm, observationsToCsv, refractionDeg, parseObservationsCsv, parseStations, Tracker, type Observation } from '../src/orbitDetermination/observations';
import { simulateTracking, truthState, type Scenario } from '../src/orbitDetermination/simulate';
import { propagate } from '../src/orbitDetermination/trajectory';
import type { OrbitState, Vec3 } from '../src/orbitalLabDynamics';

const stations = parseStations('Bengaluru, 13.034, 77.512, 840\nSvalbard, 78.230, 15.390, 450\nSantiago, -33.150, -70.670, 730');
const noise = { rangeM: 20, angleDeg: 0.02, rangeRateMS: 0.05 };
const scenario: Scenario = { altitudeKm: 550, inclinationDeg: 97.6, eccentricity: 0.001, raanDeg: 40, epochMs: Date.parse('2026-12-23T00:00:00Z'), arcHours: 6, intervalS: 30, minElevationDeg: 10, badMeasurements: 0, seed: 7 };
const j2 = { j2: true };

function run(change: Partial<Scenario> = {}, extra: Partial<EstimationInput> = {}, truthForces: EstimationInput['forces'] = j2) {
  const s = { ...scenario, ...change }, simulated = simulateTracking(s, stations, truthForces, noise);
  return { simulated, estimate: estimateOrbit({ observations: simulated.observations, stations, forces: j2, noise, rejectSigma: 5, processNoiseUmS2: 0.1, truth: { state: simulated.truthAtEpoch, epochMs: s.epochMs, forces: truthForces, biases: simulated.biases }, ...extra }) };
}
const size = (v: number[]) => Math.hypot(...v);

describe('first orbit from three positions', () => {
  it('matches the published Gibbs example (Vallado, example 7-3)', () => {
    const v = gibbs([0, 0, 6378.137], [0, -4464.696, -5102.509], [0, 5740.323, 3189.068]);
    [0, 5.5311472, -5.1918063].forEach((x, i) => expect(v[i]).toBeCloseTo(x, 4));
  });
  it('matches the published Herrick-Gibbs example (Vallado, example 7-4)', () => {
    const v = herrickGibbs([3419.85564, 6019.82602, 2784.60022], [2935.91195, 6326.18324, 2660.59584], [2434.95202, 6597.38674, 2521.52311], 0, 76.48, 153.04);
    [-6.441557, 3.777559, -1.720567].forEach((x, i) => expect(v[i]).toBeCloseTo(x, 3));
  });
});

describe('measurement geometry', () => {
  it('turns range, azimuth and elevation back into the same position', () => {
    const tracker = new Tracker(scenario.epochMs, stations), state = truthState(scenario);
    for (const s of stations) {
      const m = tracker.measure(state, s.name, 100);
      const r = tracker.locate(s.name, 100, m.range, m.azimuth, m.elevation);
      expect(size(r.map((x, i) => x - state.positionKm[i]))).toBeLessThan(1e-8);
    }
  });
  it('gives a range rate that matches the change of range', () => {
    const tracker = new Tracker(scenario.epochMs, stations), at = (t: number) => tracker.measure(propagate(truthState(scenario), t, j2), 'Bengaluru', t);
    expect(at(600).rangeRate).toBeCloseTo((at(600.5).range - at(599.5).range), 6);
  });
});

describe('orbit estimation', { timeout: 30_000 }, () => {
  it('recovers the true orbit within the uncertainty it reports', () => {
    // Over many noise samples the normalised squared error averages 3 for three position axes.
    let total = 0;
    const seeds = Array.from({ length: 20 }, (_, i) => i + 1);
    for (const seed of seeds) {
      const { estimate } = run({ seed, arcHours: 3, intervalS: 60 });
      expect(estimate.batch.converged).toBe(true);
      total += estimate.truthErrorM!.reduce((sum, e, i) => sum + (e / estimate.sigmasM[i]) ** 2, 0);
    }
    expect(total / seeds.length).toBeGreaterThan(1.5);
    expect(total / seeds.length).toBeLessThan(5);
  });
  it('keeps the filter consistent and in agreement with the batch fit', () => {
    const { estimate } = run();
    const last = estimate.filter.points.length - 1;
    expect(estimate.filterErrorsM![last]).toBeLessThan(3 * estimate.filter.points[last].sigmaM);
    expect(estimate.filter.innovationRatio).toBeGreaterThan(0.8);
    expect(estimate.filter.innovationRatio).toBeLessThan(1.2);
    expect(estimate.filterMinusBatchM).toBeLessThan(3 * estimate.filter.points[last].sigmaM);
  });
  it('sets bad ranges aside without losing the orbit', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { estimate } = run({ badMeasurements: 8, seed });
      expect(estimate.batch.rejectedCount).toBeGreaterThanOrEqual(8);
      expect(estimate.batch.rejectedCount).toBeLessThanOrEqual(10);
      expect(size(estimate.truthErrorM!)).toBeLessThan(4 * size(estimate.sigmasM));
    }
  });
  it('reports a model that does not match the satellite', () => {
    expect(run().estimate.consistency).toBe('consistent');
    const wrong = run({}, { forces: {} }).estimate;
    expect(wrong.consistency).toBe('larger');
    expect(wrong.batch.reducedChiSquare).toBeGreaterThan(100);
  });
  it('works for eccentric and high orbits, and for a single pass', () => {
    for (const change of [{ altitudeKm: 8000, eccentricity: 0.3 }, { altitudeKm: 20200, inclinationDeg: 55, arcHours: 12, intervalS: 300 }, { arcHours: 1.6 }]) {
      const { estimate } = run(change);
      expect(estimate.batch.converged).toBe(true);
      expect(size(estimate.truthErrorM!)).toBeLessThan(4 * size(estimate.sigmasM));
    }
  });
  it('needs a starting state when position fixes are missing, and works with one', () => {
    const { simulated } = run();
    const rangesOnly = simulated.observations.map(({ timeMs, station, range, rangeRate }) => ({ timeMs, station, range, rangeRate }));
    const input = { observations: rangesOnly, stations, forces: j2, noise, rejectSigma: 5, processNoiseUmS2: 0.1 };
    expect(() => estimateOrbit(input)).toThrow(/starting position/);
    const truth = propagate(simulated.truthAtEpoch, (rangesOnly[0].timeMs - scenario.epochMs) / 1000, j2);
    const startState: OrbitState = { positionKm: truth.positionKm.map(x => x + 5) as Vec3, velocityKmS: truth.velocityKmS.map(x => x + 0.005) as Vec3 };
    const estimate = estimateOrbit({ ...input, startState });
    expect(size(estimate.batch.state.positionKm.map((x, i) => (x - truth.positionKm[i]) * 1000))).toBeLessThan(4 * size(estimate.sigmasM));
  });
  it('refuses observations that cannot fix an orbit', () => {
    const { simulated } = run();
    const observations = simulated.observations.slice(0, 10).map(({ timeMs, station, elevation }) => ({ timeMs, station, elevation }));
    expect(() => estimateOrbit({ observations, stations, forces: j2, noise, rejectSigma: 5, processNoiseUmS2: 0.1, startState: simulated.truthAtEpoch })).toThrow();
  });
});

describe('estimating more than the orbit', { timeout: 60_000 }, () => {
  const biased = { biasRangeM: 300, biasAngleDeg: 0.1, arcHours: 12, intervalS: 60 };
  const dragOn = (cd: number) => ({ j2: true, drag: { cd, areaM2: 2, massKg: 500 } });

  it('finds the bias of every station, which would otherwise spoil the orbit', () => {
    const without = run(biased).estimate, { estimate } = run(biased, { solveFor: { stationBias: true } });
    expect(without.consistency).toBe('larger');
    expect(estimate.consistency).toBe('consistent');
    expect(estimate.solved).toHaveLength(12);
    // Squared error over variance averages 1 per value when the uncertainties are honest.
    const score = estimate.solved.reduce((sum, s) => sum + ((s.value - s.truth!) / s.sigma) ** 2, 0) / estimate.solved.length;
    expect(score).toBeLessThan(2.5);
    expect(estimate.solved.every(s => s.determined)).toBe(true);
    expect(size(estimate.truthErrorM!)).toBeLessThan(4 * size(estimate.sigmasM));
    expect(size(estimate.truthErrorM!)).toBeLessThan(size(without.truthErrorM!) / 3);
    expect(estimate.filter.lost).toBe(false);
  });

  it('finds the drag coefficient and predicts better with it', () => {
    const low = { altitudeKm: 350, arcHours: 12, intervalS: 60 };
    const fixed = run(low, { forces: dragOn(1.5) }, dragOn(3)).estimate, { estimate } = run(low, { forces: dragOn(1.5), solveFor: { drag: true } }, dragOn(3));
    const [drag] = estimate.solved;
    expect(drag).toMatchObject({ type: 'drag', truth: 3, determined: true });
    expect(Math.abs(drag.value - 3)).toBeLessThan(4 * drag.sigma);
    expect(drag.sigma).toBeLessThan(0.1);
    const day = (e: typeof estimate) => size(e.predictions[2].errorM!);
    expect(day(estimate)).toBeLessThan(day(fixed) / 5);
    expect(day(estimate)).toBeLessThan(4 * size(estimate.predictions[2].sigmasM));
  });

  it('says when the data cannot show drag, and keeps the orbit', () => {
    const { estimate } = run({ altitudeKm: 1500, arcHours: 6, intervalS: 60 }, { forces: dragOn(2.2), solveFor: { drag: true } }, dragOn(2.2));
    expect(estimate.solved[0].determined).toBe(false);
    expect(estimate.consistency).toBe('consistent');
    expect(size(estimate.truthErrorM!)).toBeLessThan(4 * size(estimate.sigmasM));
  });

  it('finds a steady push', () => {
    const push: Vec3 = [3e-6, -2e-6, 1e-6];
    const { estimate } = run({ arcHours: 12, intervalS: 60 }, { solveFor: { push: true } }, { j2: true, constantAccelerationMS2: push });
    // The page gets the estimate from a worker, which can only send plain data.
    expect(structuredClone(estimate)).toEqual(estimate);
    estimate.solved.forEach((s, i) => expect(Math.abs(s.value - push[i])).toBeLessThan(4 * s.sigma));
    expect(estimate.consistency).toBe('consistent');
    // The three values of the push each add to the uncertainty ahead.
    for (const p of estimate.predictions) {
      expect(size(p.sigmasM)).toBeGreaterThan(0);
      expect(size(p.errorM!)).toBeLessThan(4 * size(p.sigmasM));
    }
  });

  it('refuses to estimate drag that the estimator does not model', () => {
    expect(() => run({}, { solveFor: { drag: true } })).toThrow(/turn on air drag/);
  });
});

describe('signal effects', { timeout: 30_000 }, () => {
  it('bend and delay the signal by the published amounts', () => {
    // About half a degree at the horizon and one arcminute at 45°; about 2.4 m overhead and 25 m at 5° (Chao).
    expect(refractionDeg(0) * 60).toBeCloseTo(29, 0);
    expect(refractionDeg(45) * 60).toBeCloseTo(1, 1);
    expect(airDelayKm(90) * 1000).toBeCloseTo(2.4, 1);
    expect(airDelayKm(5) * 1000).toBeGreaterThan(22);
    expect(airDelayKm(5) * 1000).toBeLessThan(28);
  });
  it('move the measured satellite back by the travel time', () => {
    const state = truthState(scenario), tracker = new Tracker(scenario.epochMs, stations, true), plain = new Tracker(scenario.epochMs, stations);
    const t = 600, at = propagate(state, t, j2), m = tracker.measure(at, 'Bengaluru', t), g = plain.measure(at, 'Bengaluru', t);
    // To first order the range is short by travel time × range rate, before the air delay.
    expect(m.range - g.range - airDelayKm(g.elevation)).toBeCloseTo(-g.range / 299792.458 * g.rangeRate, 3);
    const range = (s: number) => tracker.measure(propagate(state, s, j2), 'Bengaluru', s).range;
    expect(m.rangeRate).toBeCloseTo(range(t + 0.5) - range(t - 0.5), 5);
  });
  it('are recovered when simulated, and noticed when left out', () => {
    const precise = { rangeM: 2, angleDeg: 0.002, rangeRateMS: 0.005 };
    const { observations, truthAtEpoch } = simulateTracking({ ...scenario, signalEffects: true }, stations, j2, precise);
    const fit = (signalEffects: boolean) => estimateOrbit({ observations, stations, forces: j2, noise: precise, rejectSigma: 5, processNoiseUmS2: 0.1, signalEffects, truth: { state: truthAtEpoch, epochMs: scenario.epochMs, forces: j2 } });
    expect(fit(true).consistency).toBe('consistent');
    expect(fit(false).consistency).toBe('larger');
  });
});

describe('independent check', { timeout: 30_000 }, () => {
  it('matches a separate SciPy fit of the same observations', () => {
    // Made by tools/orbit-determination/reference.py, which shares no code with the app.
    const observations = parseObservationsCsv(readFileSync('tests/fixtures/orbit-determination-observations.csv', 'utf8'));
    const reference = JSON.parse(readFileSync('tests/fixtures/orbit-determination-reference.json', 'utf8'));
    const { batch, epochMs } = estimateOrbit({ observations, stations, forces: j2, noise, rejectSigma: 100, processNoiseUmS2: 0.1 });
    expect(epochMs).toBe(Date.parse(reference.epoch));
    const difference = [...batch.state.positionKm, ...batch.state.velocityKmS].map((x, i) => x - [...reference.positionKm, ...reference.velocityKmS][i]);
    expect(size(difference.slice(0, 3)) * 1000).toBeLessThan(0.2);
    expect(size(difference.slice(3)) * 1e6).toBeLessThan(0.2);
    batch.covariance.forEach((row, i) => expect(Math.sqrt(row[i]) / reference.sigmas[i]).toBeCloseTo(1, 2));
    expect(batch.reducedChiSquare).toBeCloseTo(reference.reducedChiSquare, 4);
  });

  it('fits observations of an orbit propagated by SGP4', () => {
    const satrec = twoline2satrec(
      '1 25544U 98067A   19156.50900463  .00003075  00000-0  59442-4 0  9992',
      '2 25544  51.6433  59.2583 0008217  16.4489 347.6017 15.51174618173442');
    const epochMs = Math.round((satrec.jdsatepoch - 2440587.5) * 86400) * 1000, tracker = new Tracker(epochMs, stations);
    const reference = (timeMs: number): OrbitState => {
      const { position: r, velocity: v } = sgp4(satrec, new Date(timeMs))!;
      return { positionKm: [r.x, r.y, r.z], velocityKmS: [v.x, v.y, v.z] };
    };
    const observations: Observation[] = [];
    for (let t = 0; t < 12 * 3600; t += 30) for (const s of stations) {
      const m = tracker.measure(reference(epochMs + t * 1000), s.name, t);
      if (m.elevation > 10) observations.push({ timeMs: epochMs + t * 1000, station: s.name, ...m });
    }
    const estimate = estimateOrbit({ observations, stations, forces: j2, noise: { rangeM: 500, angleDeg: 0.05, rangeRateMS: 1 }, rejectSigma: 10, processNoiseUmS2: 10 });
    const truth = reference(estimate.epochMs);
    // SGP4 also models drag and higher gravity terms, so kilometres apart is a match; the frame or time being wrong would give hundreds.
    expect(size(estimate.batch.state.positionKm.map((x, i) => x - truth.positionKm[i]))).toBeLessThan(5);
  });
});

describe('inputs', () => {
  it('writes and reads the same observations', () => {
    const { simulated } = run();
    const again = parseObservationsCsv(observationsToCsv(simulated.observations));
    expect(again).toHaveLength(simulated.observations.length);
    expect(again[5].range).toBeCloseTo(simulated.observations[5].range!, 5);
  });
  it('explains what is wrong with a file', () => {
    const head = 'timestamp,station,range_km,azimuth_deg\n';
    expect(() => parseObservationsCsv('')).toThrow(/empty/);
    expect(() => parseObservationsCsv('a,b\n1,2')).toThrow(/columns/);
    expect(() => parseObservationsCsv(head + '2026-12-23 10:00,A,1000,20')).toThrow(/Row 2: the timestamp must be UTC/);
    expect(() => parseObservationsCsv(head + '2026-12-23T10:00:00Z,A,abc,20')).toThrow(/Row 2: range_km/);
    expect(() => parseObservationsCsv(head + '2026-12-23T10:00:00Z,A,,')).toThrow(/no measurement/);
    expect(() => parseObservationsCsv(head + '2026-12-23T10:00:00Z,A,900,20\n2026-12-23T10:00:00Z,A,901,21')).toThrow(/already an observation/);
    expect(parseObservationsCsv(head + '2026-12-23T10:00:00Z,A,900,')[0]).not.toHaveProperty('azimuth');
    expect(() => parseStations('A, 95, 0, 0')).toThrow(/allowed range/);
    expect(() => parseStations('A, , 0, 0')).toThrow(/must be/);
  });
  it('names a station that is missing from the list', () => {
    const observations = [0, 1, 2].map(i => ({ timeMs: scenario.epochMs + i * 30000, station: 'Nowhere', range: 1000, azimuth: 10, elevation: 20 }));
    expect(() => estimateOrbit({ observations, stations, forces: j2, noise, rejectSigma: 5, processNoiseUmS2: 0.1 })).toThrow(/"Nowhere"/);
  });
  it('inverts positive-definite matrices and refuses singular ones', () => {
    const a = [[4, 1], [1, 3]];
    multiply(a, invertSpd(a)!).flat().forEach((v, i) => expect(v).toBeCloseTo([1, 0, 0, 1][i], 12));
    expect(invertSpd([[1, 1], [1, 1]])).toBeNull();
  });
});
