import { secularRates } from './fleet/walker';
import { EARTH_E2, EARTH_RADIUS, MU, SIMULATION_EPOCH, eciToEcef, propagateState, stateToLla, type Elements } from './orbit';

/**
 * Where the satellite is, and when it can see a place on the ground. The Simulation map, Engineering Analysis,
 * Verification and Operations & Resources all use this, so they agree. Times are seconds from SIMULATION_EPOCH.
 */

export type Station = { id: string; name: string; lat: number; lon: number };
export type TimeWindow = { start: number; end: number };

export const DAY_S = 86400;
const RAD = Math.PI / 180;
const EPOCH_MS = Date.parse(SIMULATION_EPOCH);

export const opsDate = (t: number) => new Date(EPOCH_MS + t * 1000);

/** Stations the link budget picks from, by launch site. Locations are approximate. */
export const REFERENCE_STATIONS: Station[] = [
  { id: 'sriharikota', name: 'Sriharikota', lat: 13.72, lon: 80.23 },
  { id: 'bengaluru', name: 'Bengaluru', lat: 12.97, lon: 77.59 },
  { id: 'chennai', name: 'Chennai', lat: 13.08, lon: 80.27 },
  { id: 'mumbai', name: 'Mumbai', lat: 19.08, lon: 72.88 },
  { id: 'india-reference', name: 'India reference station', lat: 22.5, lon: 78.96 }
];

/** Radio contacts need at least 5 degrees of elevation, or the mission's own minimum when that is higher. */
export const stationMaskDeg = (minElevationDeg: number) => Math.max(5, minElevationDeg);

/** Contacts between the orbiting spacecraft and one station. */
export function stationContacts(orbit: Elements, station: { lat: number; lon: number }, maskDeg: number, durationS: number): TimeWindow[] {
  const { position, step } = orbitTrack(orbit), site = siteOnEllipsoid(station.lat, station.lon);
  return findWindows(t => elevationDeg(site, position(t).ecef) - maskDeg, durationS, step);
}

export const totalSeconds = (windows: TimeWindow[]) => windows.reduce((sum, window) => sum + window.end - window.start, 0);

export type Site = { position: number[]; up: number[] };

export function siteOnEllipsoid(lat: number, lon: number): Site {
  const sinLat = Math.sin(lat * RAD), cosLat = Math.cos(lat * RAD), cosLon = Math.cos(lon * RAD), sinLon = Math.sin(lon * RAD);
  const n = EARTH_RADIUS / Math.sqrt(1 - EARTH_E2 * sinLat * sinLat);
  return { position: [n * cosLat * cosLon, n * cosLat * sinLon, n * (1 - EARTH_E2) * sinLat], up: [cosLat * cosLon, cosLat * sinLon, sinLat] };
}

export function elevationDeg(site: Site, ecef: number[]): number {
  const d = [ecef[0] - site.position[0], ecef[1] - site.position[1], ecef[2] - site.position[2]];
  const range = Math.hypot(d[0], d[1], d[2]);
  return Math.asin(Math.max(-1, Math.min(1, (d[0] * site.up[0] + d[1] * site.up[1] + d[2] * site.up[2]) / range))) / RAD;
}

/**
 * Every interval in [0, duration] where margin(t) >= 0. Edges are bisected to better than 0.1 s, and a
 * window that falls between two samples is found by searching around each local maximum.
 */
export function findWindows(margin: (t: number) => number, duration: number, step: number): TimeWindow[] {
  const count = Math.max(2, Math.ceil(duration / step));
  const at = (i: number) => Math.min(duration, (i * duration) / count);
  const values = Array.from({ length: count + 1 }, (_, i) => margin(at(i)));
  const edge = (outside: number, inside: number) => {
    while (Math.abs(inside - outside) > 0.05) {
      const middle = (inside + outside) / 2;
      if (margin(middle) >= 0) inside = middle; else outside = middle;
    }
    return inside;
  };
  const windows: TimeWindow[] = [];
  let start = values[0] >= 0 ? 0 : null as number | null;
  for (let i = 1; i <= count; i++) {
    if (start === null && values[i] >= 0) start = edge(at(i - 1), at(i));
    else if (start !== null && values[i] < 0) { windows.push({ start, end: edge(at(i), at(i - 1)) }); start = null; }
    else if (start === null && i < count && values[i] > values[i - 1] && values[i] >= values[i + 1] && values[i + 1] < 0) {
      let low = at(i - 1), high = at(i + 1);
      while (high - low > 0.002) {
        const a = low + (high - low) / 3, b = high - (high - low) / 3;
        if (margin(a) < margin(b)) low = a; else high = b;
      }
      const peak = (low + high) / 2;
      if (margin(peak) >= 0) windows.push({ start: edge(at(i - 1), peak), end: edge(at(i + 1), peak) });
    }
  }
  if (start !== null) windows.push({ start, end: duration });
  return windows;
}

export type Track = (t: number) => { eci: number[]; ecef: number[] };

let latest: { key: string; track: { position: Track; step: number } } | null = null;

/**
 * The orbit after t seconds, with the steady turning that Earth's bulge (J2) causes. The elements are read as averages
 * over an orbit, so the wobble of a few kilometres within each orbit is left out, and so is drag.
 */
export function driftedState(orbit: Elements, t: number) {
  // Inside Earth the formula gives meaningless, enormous rates.
  if (!(orbit.a * (1 - orbit.e) >= EARTH_RADIUS)) return propagateState(orbit, t);
  const rates = secularRates(orbit.a, orbit.i * RAD, orbit.e), alongOrbit = rates.argLat - rates.argPerigee;
  // Moving along the orbit slightly faster or slower is the same as moving it for a slightly different time.
  return propagateState({ ...orbit, raan: orbit.raan + rates.raan * t / RAD, argp: orbit.argp + rates.argPerigee * t / RAD }, t * alongOrbit / rates.meanMotion);
}

/** The drifted orbit after t seconds, with the place on Earth below it. */
export const stateOverEarth = (orbit: Elements, t: number) => {
  const state = driftedState(orbit, t);
  return { t, ...state, ...stateToLla(state.r, opsDate(t)) };
};

/** The path the Simulation draws, from the start to the end of its timeline. */
export function sampleOrbit(orbit: Elements, duration: number, step: number) {
  const samples = [];
  for (let t = 0; t <= duration + 1e-9; t += step) samples.push(stateOverEarth(orbit, t));
  return samples;
}

/**
 * Positions along the orbit. Every search visits the same sample times, so those are kept, and pages
 * that ask about the same orbit share them. Only the latest orbit is kept.
 */
export function orbitTrack(orbit: Elements): { position: Track; step: number } {
  const key = [orbit.a, orbit.e, orbit.i, orbit.raan, orbit.argp, orbit.nu].join();
  if (latest?.key === key) return latest.track;
  const cache = new Map<number, ReturnType<Track>>();
  const position: Track = t => {
    let entry = cache.get(t);
    if (!entry) {
      const eci = driftedState(orbit, t).r;
      entry = { eci, ecef: eciToEcef(eci, opsDate(t)) };
      cache.set(t, entry);
    }
    return entry;
  };
  // 240 samples in an orbit at perigee speed. The floor keeps an impossible orbit from asking for endless samples.
  const perigee = Math.max(EARTH_RADIUS, orbit.a * (1 - orbit.e));
  const step = DAY_S / Math.ceil(DAY_S / (2 * Math.PI * Math.sqrt(perigee ** 3 / MU) / 240));
  latest = { key, track: { position, step } };
  return latest.track;
}
