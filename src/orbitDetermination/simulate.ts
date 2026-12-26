import { EARTH_RADIUS_KM, type OrbitState, type Vec3 } from '../orbitalLabDynamics';
import { elementsToState } from '../orbit';
import { MAX_OBSERVATIONS, Tracker, type Noise, type Observation, type Station } from './observations';
import { propagate } from './trajectory';
import type { Motion } from './burns';
import type { Biases } from './unknowns';

export type Scenario = {
  altitudeKm: number; inclinationDeg: number; eccentricity: number; raanDeg: number;
  epochMs: number; arcHours: number; intervalS: number; minElevationDeg: number;
  badMeasurements: number; seed: number;
  /** Largest constant error given to each station. Zero or absent means none. */
  biasRangeM?: number; biasAngleDeg?: number;
  /** Include signal travel time and the effect of the air. */
  signalEffects?: boolean;
};
export type SimulatedTracking = { observations: Observation[]; truthAtEpoch: OrbitState; biases: Biases };

/** Repeatable random numbers with a normal distribution (mulberry32 and Box-Muller). */
export function normalRandom(seed: number) {
  let a = seed >>> 0;
  const uniform = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return { uniform, normal: () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform()) };
}

export function truthState(s: Scenario): OrbitState {
  const { r, v } = elementsToState({ a: EARTH_RADIUS_KM + s.altitudeKm, e: s.eccentricity, i: s.inclinationDeg, raan: s.raanDeg, argp: 0, nu: 0 });
  return { positionKm: r as Vec3, velocityKmS: v as Vec3 };
}

/** Tracks a known orbit from the ground and adds noise, so the estimate can be compared with the truth. */
export function simulateTracking(scenario: Scenario, stations: Station[], forces: Motion, noise: Noise): SimulatedTracking {
  const { uniform, normal } = normalRandom(scenario.seed);
  const tracker = new Tracker(scenario.epochMs, stations, scenario.signalEffects), observations: Observation[] = [];
  const truthAtEpoch = truthState(scenario);
  // Drawn separately, so adding biases leaves the noise of a given sample unchanged.
  const draw = normalRandom(scenario.seed + 7919).uniform, between = (limit = 0) => (2 * draw() - 1) * limit;
  const biases: Biases = scenario.biasRangeM || scenario.biasAngleDeg
    ? Object.fromEntries(stations.map(s => [s.name, { range: between(scenario.biasRangeM) / 1000, azimuth: between(scenario.biasAngleDeg), elevation: between(scenario.biasAngleDeg) }])) : {};
  let state = truthAtEpoch, last = 0;
  for (let t = 0; t <= scenario.arcHours * 3600 + 1e-9; t += scenario.intervalS) {
    state = propagate(state, t - last, forces, scenario.epochMs + last * 1000);
    last = t;
    for (const station of stations) {
      const truth = tracker.measure(state, station.name, t);
      if (truth.elevation < scenario.minElevationDeg) continue;
      if (observations.length >= MAX_OBSERVATIONS) throw new Error(`This setup produces more than ${MAX_OBSERVATIONS} observations. Use a longer interval or a shorter arc.`);
      const bias = biases[station.name] ?? {};
      observations.push({
        timeMs: scenario.epochMs + t * 1000, station: station.name,
        range: truth.range + (bias.range ?? 0) + normal() * noise.rangeM / 1000,
        azimuth: ((truth.azimuth + (bias.azimuth ?? 0) + normal() * noise.angleDeg / Math.max(0.02, Math.cos(truth.elevation * Math.PI / 180))) % 360 + 360) % 360,
        elevation: Math.min(90, truth.elevation + (bias.elevation ?? 0) + normal() * noise.angleDeg),
        rangeRate: truth.rangeRate + normal() * noise.rangeRateMS / 1000
      });
    }
  }
  if (!observations.length) throw new Error('No station sees the satellite during this arc. Add a station, lengthen the arc or lower the minimum elevation.');
  const spoiled = new Set<number>();
  while (spoiled.size < Math.min(scenario.badMeasurements, Math.floor(observations.length / 4))) spoiled.add(Math.floor(uniform() * observations.length));
  for (const index of spoiled) observations[index].range! += (uniform() < 0.5 ? -1 : 1) * noise.rangeM / 1000 * (50 + 150 * uniform());
  return { observations: observations.filter(o => o.range! > 0), truthAtEpoch, biases };
}
