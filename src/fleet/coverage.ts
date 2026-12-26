import { EARTH_E2, EARTH_RADIUS, eciToEcef, SIMULATION_EPOCH } from '../orbit';
import { footprintCentralAngleDeg, horizonCentralAngleDeg } from '../engineering';
import { secularRates, walkerSlots, type WalkerDesign } from './walker';

const RAD = Math.PI / 180;
const EARTH_RATE = 7.2921158553e-5;

/** antenna: satellite above the minimum elevation. camera: target also inside the downward-looking field of view. */
export type Sensor = { mode: 'antenna' | 'camera'; minElevationDeg: number; fovDeg: number };
export type GroundPoint = { lat: number; lon: number };

type Site = { x: number; y: number; z: number; nx: number; ny: number; nz: number };
export type Gap = { startS: number; endS: number };
export type PointCoverage = {
  coveredFraction: number;
  passes: number;
  /** Longest time without a satellite, including the part of a gap cut off by the study window. */
  longestGapS: number;
  minInView: number;
  meanInView: number;
};
export type SingleLoss = { satellite: string; longestGapS: number; coveredFraction: number };
export type TargetCoverage = PointCoverage & { timeline: { startS: number; endS: number }[]; losses: SingleLoss[] };
export type GridCell = GroundPoint & PointCoverage;
export type CoverageResult = {
  durationS: number;
  stepS: number;
  target: TargetCoverage;
  grid: GridCell[];
  globalFraction: number;
};

export const GRID_LAT_STEP = 10;
export const GRID_LON_STEP = 15;

export function sensorError(sensor: Sensor): string | null {
  if (!Number.isFinite(sensor.minElevationDeg) || sensor.minElevationDeg < 0 || sensor.minElevationDeg >= 90) return 'Minimum elevation must be at least 0 and less than 90 degrees.';
  if (sensor.mode === 'camera' && !(sensor.fovDeg > 0 && sensor.fovDeg <= 180)) return 'Camera field of view must be more than 0 and at most 180 degrees.';
  return null;
}

export function coverageAngleDeg(altitudeKm: number, sensor: Sensor): number {
  const horizon = horizonCentralAngleDeg(altitudeKm, sensor.minElevationDeg);
  return sensor.mode === 'camera' ? Math.min(horizon, footprintCentralAngleDeg(altitudeKm, sensor.fovDeg)) : horizon;
}

/** A step short enough that a satellite cannot cross a typical chord of its own footprint between two samples. */
export function coverageStepS(altitudeKm: number, sensor: Sensor): number {
  const rate = secularRates(EARTH_RADIUS + altitudeKm, 0).meanMotion;
  const crossing = 2 * coverageAngleDeg(altitudeKm, sensor) * RAD / rate;
  return Math.max(2, Math.min(60, Math.floor(crossing / 4)));
}

export function geodeticToEcef(lat: number, lon: number, heightKm: number): [number, number, number] {
  const sl = Math.sin(lat * RAD), cl = Math.cos(lat * RAD), N = EARTH_RADIUS / Math.sqrt(1 - EARTH_E2 * sl * sl);
  return [(N + heightKm) * cl * Math.cos(lon * RAD), (N + heightKm) * cl * Math.sin(lon * RAD), (N * (1 - EARTH_E2) + heightKm) * sl];
}

function site({ lat, lon }: GroundPoint): Site {
  const [x, y, z] = geodeticToEcef(lat, lon, 0), cl = Math.cos(lat * RAD);
  return { x, y, z, nx: cl * Math.cos(lon * RAD), ny: cl * Math.sin(lon * RAD), nz: Math.sin(lat * RAD) };
}

/** Earth-fixed satellite positions at a time after the simulation epoch. */
export class Constellation {
  readonly radius: number;
  readonly count: number;
  readonly ids: string[];
  private readonly slots;
  private readonly rates;
  private readonly inclination: number;
  private readonly theta0: number;

  constructor(readonly design: WalkerDesign, lost: ReadonlySet<string> = new Set()) {
    this.radius = EARTH_RADIUS + design.altitudeKm;
    this.inclination = design.inclinationDeg * RAD;
    this.rates = secularRates(this.radius, this.inclination);
    this.slots = walkerSlots(design).filter(slot => !lost.has(slot.id));
    this.count = this.slots.length;
    this.ids = this.slots.map(slot => slot.id);
    const [c, s] = eciToEcef([1, 0, 0], new Date(SIMULATION_EPOCH));
    this.theta0 = Math.atan2(-s, c);
  }

  positions(t: number, out = new Float64Array(this.count * 3)): Float64Array {
    const turn = this.rates.raan * t - this.theta0 - EARTH_RATE * t, ci = Math.cos(this.inclination), si = Math.sin(this.inclination), r = this.radius;
    for (let k = 0; k < this.count; k++) {
      const O = this.slots[k].raanRad + turn, u = this.slots[k].argLatRad + this.rates.argLat * t;
      const cu = Math.cos(u), su = Math.sin(u), cO = Math.cos(O), sO = Math.sin(O);
      out[3 * k] = r * (cO * cu - sO * su * ci);
      out[3 * k + 1] = r * (sO * cu + cO * su * ci);
      out[3 * k + 2] = r * su * si;
    }
    return out;
  }

  subpoints(t: number): (GroundPoint & { id: string })[] {
    const p = this.positions(t);
    return this.ids.map((id, k) => ({ id, lat: Math.asin(p[3 * k + 2] / this.radius) / RAD, lon: Math.atan2(p[3 * k + 1], p[3 * k]) / RAD }));
  }
}

function visibility(sensor: Sensor, radius: number) {
  const sinEl = Math.sin(sensor.minElevationDeg * RAD), sin2 = sinEl * sinEl;
  const cosHalf = sensor.mode === 'camera' ? Math.cos(sensor.fovDeg * RAD / 2) : -1;
  return (g: Site, x: number, y: number, z: number) => {
    const dx = x - g.x, dy = y - g.y, dz = z - g.z;
    const up = dx * g.nx + dy * g.ny + dz * g.nz;
    if (up <= 0) return false;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (up * up < sin2 * d2) return false;
    return cosHalf < 0 || dx * x + dy * y + dz * z >= cosHalf * Math.sqrt(d2) * radius;
  };
}

/** Turns samples of "how many satellites are in view" into coverage figures. */
class Tally {
  private covered = 0; private sum = 0; private min = Infinity; private gapStart = 0; private longest = 0; private inView = false;
  passes = 0;
  constructor(private readonly timeline?: Gap[]) {}
  add(t: number, count: number) {
    if (count > 0) {
      this.covered++;
      if (!this.inView) { this.passes++; this.longest = Math.max(this.longest, t - this.gapStart); this.timeline?.push({ startS: t, endS: t }); }
    } else if (this.inView) { this.gapStart = t; if (this.timeline?.length) this.timeline[this.timeline.length - 1].endS = t; }
    this.inView = count > 0;
    this.sum += count;
    this.min = Math.min(this.min, count);
  }
  finish(duration: number, samples: number): PointCoverage {
    if (!this.inView) this.longest = Math.max(this.longest, duration - this.gapStart);
    else if (this.timeline?.length) this.timeline[this.timeline.length - 1].endS = duration;
    return { coveredFraction: this.covered / samples, passes: this.passes, longestGapS: this.longest, minInView: this.min, meanInView: this.sum / samples };
  }
}

/** Target only, without the world grid. Used by the size search. */
export function targetCoverage(design: WalkerDesign, sensor: Sensor, target: GroundPoint, durationS: number, stopAfterGapS = Infinity): PointCoverage {
  const fleet = new Constellation(design), sees = visibility(sensor, fleet.radius), g = site(target);
  const step = coverageStepS(design.altitudeKm, sensor), samples = Math.floor(durationS / step);
  const buffer = new Float64Array(fleet.count * 3), tally = new Tally();
  let lastSeen = 0;
  for (let k = 0; k < samples; k++) {
    const t = k * step, p = fleet.positions(t, buffer);
    let count = 0;
    for (let s = 0; s < fleet.count; s++) if (sees(g, p[3 * s], p[3 * s + 1], p[3 * s + 2])) count++;
    if (count) lastSeen = t;
    else if (t - lastSeen > stopAfterGapS + step) return { coveredFraction: 0, passes: 0, longestGapS: Infinity, minInView: 0, meanInView: 0 };
    tally.add(t, count);
  }
  return tally.finish(samples * step, samples);
}

/** Runs the study in slices. Each yield is the fraction done, so a caller can keep the page responsive. */
export function* coverageStudy(design: WalkerDesign, sensor: Sensor, target: GroundPoint, requestedS: number, lost: ReadonlySet<string> = new Set()): Generator<number, CoverageResult> {
  const fleet = new Constellation(design, lost), sees = visibility(sensor, fleet.radius);
  const step = coverageStepS(design.altitudeKm, sensor), samples = Math.floor(requestedS / step), durationS = samples * step;
  const rows = 180 / GRID_LAT_STEP, columns = 360 / GRID_LON_STEP;
  const points: GroundPoint[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) points.push({ lat: -90 + (r + .5) * GRID_LAT_STEP, lon: -180 + (c + .5) * GRID_LON_STEP });
  const sites = points.map(site), tallies = points.map(() => new Tally()), counts = new Uint16Array(points.length);
  // Margin covers the difference between geodetic and geocentric latitude.
  const reach = coverageAngleDeg(design.altitudeKm, sensor) + .5;

  const home = site(target), timeline: Gap[] = [], targetTally = new Tally(timeline);
  const buffer = new Float64Array(fleet.count * 3), seenNow: number[] = [];
  // Losing one satellite only matters at samples where it was the only one in view.
  const soleCover: { t: number; satellite: number }[] = [];
  let slice = Date.now();

  for (let k = 0; k < samples; k++) {
    const t = k * step, p = fleet.positions(t, buffer);
    counts.fill(0);
    seenNow.length = 0;
    for (let s = 0; s < fleet.count; s++) {
      const x = p[3 * s], y = p[3 * s + 1], z = p[3 * s + 2], lat = Math.asin(z / fleet.radius) / RAD;
      if (sees(home, x, y, z)) seenNow.push(s);
      const from = Math.max(0, Math.ceil((lat - reach + 90) / GRID_LAT_STEP - .5)), to = Math.min(rows - 1, Math.floor((lat + reach + 90) / GRID_LAT_STEP - .5));
      for (let r = from; r <= to; r++) for (let c = 0; c < columns; c++) {
        const index = r * columns + c;
        if (sees(sites[index], x, y, z)) counts[index]++;
      }
    }
    targetTally.add(t, seenNow.length);
    if (seenNow.length === 1) soleCover.push({ t, satellite: seenNow[0] });
    for (let j = 0; j < points.length; j++) tallies[j].add(t, counts[j]);
    if (k % 50 === 0 && Date.now() - slice > 30) { yield k / samples; slice = Date.now(); }
  }

  const base = targetTally.finish(durationS, samples);
  const losses = singleLosses(fleet.ids, base, timeline, soleCover, durationS, step, samples);
  const grid = points.map((point, j) => ({ ...point, ...tallies[j].finish(durationS, samples) }));
  const weights = grid.map(cell => Math.cos(cell.lat * RAD)), area = weights.reduce((sum, w) => sum + w, 0);
  const globalFraction = grid.reduce((sum, cell, j) => sum + weights[j] * cell.coveredFraction, 0) / area;
  return { durationS, stepS: step, target: { ...base, timeline, losses }, grid, globalFraction };
}

function singleLosses(ids: string[], base: PointCoverage, covered: Gap[], sole: { t: number; satellite: number }[], durationS: number, step: number, samples: number): SingleLoss[] {
  const bySatellite: number[][] = ids.map(() => []);
  for (const { t, satellite } of sole) bySatellite[satellite].push(t);
  return ids.map((satellite, k) => {
    const times = bySatellite[k];
    if (!times.length) return { satellite, longestGapS: base.longestGapS, coveredFraction: base.coveredFraction };
    // Cut the lost samples out of the covered intervals, then measure the gaps that remain.
    let longest = 0, gapStart = 0, next = 0;
    const cover = (from: number, to: number) => { if (to > from) { longest = Math.max(longest, from - gapStart); gapStart = to; } };
    for (const interval of covered) {
      let from = interval.startS;
      while (next < times.length && times[next] < interval.endS) { cover(from, times[next]); from = times[next] + step; next++; }
      cover(from, interval.endS);
    }
    return { satellite, longestGapS: Math.max(longest, durationS - gapStart), coveredFraction: base.coveredFraction - times.length / samples };
  }).sort((a, b) => b.longestGapS - a.longestGapS || a.coveredFraction - b.coveredFraction);
}

/** Drives a study to completion while handing control back to the page between slices. */
export async function runInSlices<T>(study: Generator<number, T>, onProgress: (fraction: number) => void, cancelled: () => boolean): Promise<T | null> {
  for (;;) {
    const next = study.next();
    if (next.done) return next.value;
    onProgress(next.value);
    await new Promise(resolve => setTimeout(resolve, 0));
    if (cancelled()) return null;
  }
}
