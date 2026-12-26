import type { Motion } from './burns';
import { MU_EARTH_KM3_S2, type OrbitState, type Vec3 } from '../orbitalLabDynamics';
import { combine, cross, dot, MEASUREMENT_KINDS, norm, normalisedDifference, type Noise, type Observation, type Tracker } from './observations';
import { propagate, trajectory } from './trajectory';

const angleBetween = (a: Vec3, b: Vec3) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / norm(a) / norm(b))));
const sum3 = (a: Vec3, b: Vec3, c: Vec3): Vec3 => combine(combine(a, 1, b, 1), 1, c, 1);

/** Velocity at the middle of three positions, from geometry alone (Gibbs). Best when they are well apart. */
export function gibbs(r1: Vec3, r2: Vec3, r3: Vec3, mu = MU_EARTH_KM3_S2): Vec3 {
  const n1 = norm(r1), n2 = norm(r2), n3 = norm(r3);
  const z12 = cross(r1, r2), z23 = cross(r2, r3), z31 = cross(r3, r1);
  const n = combine(combine(z23, n1, z31, n2), 1, z12, n3), d = sum3(z12, z23, z31);
  const s = combine(combine(r1, n2 - n3, r2, n3 - n1), 1, r3, n1 - n2);
  const scale = Math.sqrt(mu / (norm(n) * norm(d)));
  if (!Number.isFinite(scale) || dot(n, d) <= 0) throw new Error('The three positions do not define an orbit.');
  return combine(cross(d, r2), scale / n2, s, scale);
}

/** Velocity at the middle of three timed positions (Herrick-Gibbs). Best when they are close together. */
export function herrickGibbs(r1: Vec3, r2: Vec3, r3: Vec3, t1: number, t2: number, t3: number, mu = MU_EARTH_KM3_S2): Vec3 {
  const d21 = t2 - t1, d32 = t3 - t2, d31 = t3 - t1;
  const term = (r: Vec3) => mu / (12 * norm(r) ** 3);
  return sum3(
    combine(r1, -d32 * (1 / (d21 * d31) + term(r1)), [0, 0, 0], 0),
    combine(r2, (d32 - d21) * (1 / (d21 * d32) + term(r2)), [0, 0, 0], 0),
    combine(r3, d21 * (1 / (d32 * d31) + term(r3)), [0, 0, 0], 0)
  );
}

export type Pass = { station: string; observations: Observation[] };

/** Groups complete position fixes (range, azimuth and elevation) from one station without a long gap. */
export function findPasses(observations: Observation[], maxGapS = 600): Pass[] {
  const passes: Pass[] = [], latest = new Map<string, Pass>();
  for (const o of observations) {
    if (o.range === undefined || o.azimuth === undefined || o.elevation === undefined) continue;
    const open = latest.get(o.station);
    if (open && o.timeMs - open.observations[open.observations.length - 1].timeMs <= maxGapS * 1000) open.observations.push(o);
    else {
      const pass = { station: o.station, observations: [o] };
      latest.set(o.station, pass);
      passes.push(pass);
    }
  }
  return passes.filter(pass => pass.observations.length >= 3);
}

export type InitialOrbit = { state: OrbitState; timeS: number; method: 'Gibbs' | 'Herrick-Gibbs'; pass: Pass };

/**
 * First orbit from three position fixes in one pass. Several triples are tried and the one that best
 * matches the whole pass is kept, so a single bad measurement cannot spoil the start.
 */
export function initialOrbit(observations: Observation[], tracker: Tracker, forces: Motion, noise: Noise): InitialOrbit {
  // Half an hour is plenty for a first guess, even when a high satellite never sets.
  const passes = findPasses(observations).map(pass => ({ ...pass, observations: pass.observations.filter(o => o.timeMs - pass.observations[0].timeMs <= 1_800_000) }))
    .filter(pass => pass.observations.length >= 3);
  if (!passes.length) throw new Error('No first orbit could be found. One station needs at least three range, azimuth and elevation fixes within a pass, or enter a starting position and velocity.');
  // The earliest long pass comes first, so the filter that starts from it sees as much of the arc as possible.
  const long = 0.6 * Math.max(...passes.map(span));
  passes.sort((a, b) => Number(span(b) >= long) - Number(span(a) >= long) || a.observations[0].timeMs - b.observations[0].timeMs);

  let best: InitialOrbit | undefined, bestScore = Infinity;
  for (const pass of passes.slice(0, 4)) {
    const last = pass.observations.length - 1;
    const at = (fraction: number) => Math.round(fraction * last);
    for (const [a, b, c] of [[0, .5, 1], [.1, .5, .9], [.2, .5, .8], [0, .4, .8], [.2, .6, 1], [.05, .55, .95], [.15, .45, .85], [.3, .6, .9]].map(f => f.map(at))) {
      if (!(a < b && b < c)) continue;
      const fixes = [a, b, c].map(i => {
        const o = pass.observations[i], t = (o.timeMs - tracker.epochMs) / 1000;
        return { t, r: tracker.locate(o.station, t, o.range!, o.azimuth!, o.elevation!) };
      });
      const [f1, f2, f3] = fixes;
      try {
        const wide = Math.min(angleBetween(f1.r, f2.r), angleBetween(f2.r, f3.r)) > 3 * Math.PI / 180;
        const velocity = wide ? gibbs(f1.r, f2.r, f3.r) : herrickGibbs(f1.r, f2.r, f3.r, f1.t, f2.t, f3.t);
        const startT = (pass.observations[0].timeMs - tracker.epochMs) / 1000;
        const start = propagate({ positionKm: f2.r, velocityKmS: velocity }, startT - f2.t, forces, tracker.epochMs + f2.t * 1000);
        const times = pass.observations.map(o => (o.timeMs - tracker.epochMs) / 1000);
        const misses = trajectory(start, times.map(t => t - startT), forces, tracker.epochMs + startT * 1000).flatMap((state, i) => {
          const o = pass.observations[i], predicted = tracker.measure(state, o.station, times[i]);
          return MEASUREMENT_KINDS.filter(kind => o[kind] !== undefined).map(kind => Math.abs(normalisedDifference(kind, o[kind]!, predicted[kind], predicted.elevation, noise)));
        }).sort((x, y) => x - y);
        const score = misses[Math.floor(misses.length / 2)];
        if (score < bestScore) { bestScore = score; best = { state: start, timeS: startT, method: wide ? 'Gibbs' : 'Herrick-Gibbs', pass }; }
      } catch {
        // This triple does not describe an orbit above Earth; the others may.
      }
    }
    // A good match on one long pass is enough.
    if (bestScore < 20) break;
  }
  if (!best) throw new Error('The position fixes do not describe an orbit around Earth. Check the station locations, units and timestamps.');
  return best;
}

const span = (pass: Pass) => pass.observations[pass.observations.length - 1].timeMs - pass.observations[0].timeMs;
