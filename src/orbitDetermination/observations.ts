import { gstime } from 'satellite.js';
import type { OrbitState, Vec3 } from '../orbitalLabDynamics';

export type Station = { name: string; latDeg: number; lonDeg: number; altM: number };
export type MeasurementKind = 'range' | 'azimuth' | 'elevation' | 'rangeRate';
/** Angles are in degrees, range in km and range rate in km/s. A missing value was not measured. */
export type Observation = { timeMs: number; station: string } & Partial<Record<MeasurementKind, number>>;
export type Noise = { rangeM: number; angleDeg: number; rangeRateMS: number };

export const MEASUREMENT_KINDS: MeasurementKind[] = ['range', 'azimuth', 'elevation', 'rangeRate'];
export const MAX_OBSERVATIONS = 2000;
export const MAX_ARC_HOURS = 72;

const EARTH_ROTATION_RAD_S = 7.2921150e-5;
const LIGHT_KM_S = 299792.458, MU_KM3_S2 = 398600.4418;
const WGS84_A_KM = 6378.137, WGS84_E2 = 0.00669437999014;
const RAD = Math.PI / 180;

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const combine = (a: Vec3, ka: number, b: Vec3, kb: number): Vec3 => [a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb];

/** How much the air bends a signal upwards, in degrees, for a true elevation (Sæmundsson, standard sea-level air). */
export const refractionDeg = (elevationDeg: number) => {
  const el = Math.max(0, elevationDeg);
  return 1.02 / 60 / Math.tan((el + 10.3 / (el + 5.11)) * RAD);
};
/** Extra path through the lower air: 2.4 m overhead, more near the horizon (Chao). The ionosphere is left out. */
export const airDelayKm = (elevationDeg: number) => {
  const el = Math.max(0, elevationDeg) * RAD;
  return 0.0024 / (Math.sin(el) + 0.00143 / (Math.tan(el) + 0.0445));
};

/**
 * Turns station-relative measurements into inertial geometry. The inertial frame is the true equator
 * and mean equinox of date (TEME), reached by Earth rotation alone: no polar motion or UT1 correction.
 */
export class Tracker {
  private readonly startAngle: number;
  private readonly stations = new Map<string, { ecef: Vec3; lat: number; lon: number }>();

  /** With signal effects on, measurements include travel time and the bending and delay in the air. */
  constructor(readonly epochMs: number, private readonly list: Station[], readonly signalEffects = false) {
    this.startAngle = gstime(new Date(epochMs));
    for (const s of list) {
      const lat = s.latDeg * RAD, lon = s.lonDeg * RAD, alt = s.altM / 1000;
      const n = WGS84_A_KM / Math.sqrt(1 - WGS84_E2 * Math.sin(lat) ** 2);
      this.stations.set(s.name, {
        lat, lon,
        ecef: [(n + alt) * Math.cos(lat) * Math.cos(lon), (n + alt) * Math.cos(lat) * Math.sin(lon), (n * (1 - WGS84_E2) + alt) * Math.sin(lat)]
      });
    }
  }

  startingAt(epochMs: number) { return new Tracker(epochMs, this.list, this.signalEffects); }

  /** Station position and its local east, north and up directions in the inertial frame. */
  private site(name: string, t: number) {
    const s = this.stations.get(name);
    if (!s) throw new Error(`Station "${name}" is used by an observation but is not in the station list.`);
    const angle = this.startAngle + EARTH_ROTATION_RAD_S * t;
    const c = Math.cos(angle), k = Math.sin(angle), lst = angle + s.lon;
    const position: Vec3 = [c * s.ecef[0] - k * s.ecef[1], k * s.ecef[0] + c * s.ecef[1], s.ecef[2]];
    return {
      position,
      velocity: [-EARTH_ROTATION_RAD_S * position[1], EARTH_ROTATION_RAD_S * position[0], 0] as Vec3,
      east: [-Math.sin(lst), Math.cos(lst), 0] as Vec3,
      north: [-Math.sin(s.lat) * Math.cos(lst), -Math.sin(s.lat) * Math.sin(lst), Math.cos(s.lat)] as Vec3,
      up: [Math.cos(s.lat) * Math.cos(lst), Math.cos(s.lat) * Math.sin(lst), Math.sin(s.lat)] as Vec3
    };
  }

  /** Measurement received at t seconds after the epoch, for the state at that moment. */
  measure(state: OrbitState, station: string, t: number): Record<MeasurementKind, number> {
    return this.signalEffects ? this.measureSignal(state, station, t) : this.measureGeometry(state, station, t);
  }

  /** Two-way tracking: the signal goes up from the station, turns round at the satellite and is timed on return. */
  private measureSignal(state: OrbitState, station: string, t: number): Record<MeasurementKind, number> {
    const { positionKm: r, velocityKmS: v } = state, pull = -MU_KM3_S2 / norm(r) ** 3;
    const at = (dt: number) => {
      const position = combine(r, 1 + pull * dt * dt / 2, v, dt), velocity = combine(v, 1, r, pull * dt);
      const down = this.site(station, t + dt).position;
      let delay = norm(subtract(position, down)) / LIGHT_KM_S, there = position;
      for (let i = 0; i < 2; i++) { there = combine(position, 1, velocity, -delay); delay = norm(subtract(there, down)) / LIGHT_KM_S; }
      const up = norm(subtract(there, this.site(station, t + dt - 2 * delay).position));
      const seen = this.measureGeometry({ positionKm: there, velocityKmS: velocity }, station, t + dt);
      return { ...seen, range: (seen.range + up) / 2 + airDelayKm(seen.elevation) };
    };
    const now = at(0), step = 0.01;
    return { ...now, elevation: Math.min(90, now.elevation + refractionDeg(now.elevation)), rangeRate: (at(step).range - at(-step).range) / (2 * step) };
  }

  /** Straight-line geometry, as if the signal arrived at once and there were no air. */
  private measureGeometry(state: OrbitState, station: string, t: number): Record<MeasurementKind, number> {
    const site = this.site(station, t);
    const line = subtract(state.positionKm, site.position), range = norm(line);
    const e = dot(line, site.east), n = dot(line, site.north), u = dot(line, site.up);
    return {
      range,
      azimuth: (Math.atan2(e, n) / RAD + 360) % 360,
      elevation: Math.asin(Math.max(-1, Math.min(1, u / range))) / RAD,
      rangeRate: dot(line, subtract(state.velocityKmS, site.velocity)) / range
    };
  }

  /** Inertial position fixed by one range, azimuth and elevation. */
  locate(station: string, t: number, range: number, azimuthDeg: number, elevationDeg: number): Vec3 {
    const site = this.site(station, t), az = azimuthDeg * RAD, el = elevationDeg * RAD;
    const horizontal = combine(site.east, Math.cos(el) * Math.sin(az), site.north, Math.cos(el) * Math.cos(az));
    return combine(site.position, 1, combine(horizontal, 1, site.up, Math.sin(el)), range);
  }
}

/**
 * Difference between two measurements in units of the expected noise. Azimuth is weighted by
 * cos(elevation), since a fixed pointing error covers more azimuth as the satellite nears overhead.
 */
export function normalisedDifference(kind: MeasurementKind, measured: number, predicted: number, elevationDeg: number, noise: Noise): number {
  if (kind === 'range') return (measured - predicted) * 1000 / noise.rangeM;
  if (kind === 'rangeRate') return (measured - predicted) * 1000 / noise.rangeRateMS;
  if (kind === 'elevation') return (measured - predicted) / noise.angleDeg;
  const wrapped = ((measured - predicted + 540) % 360 + 360) % 360 - 180;
  return wrapped * Math.cos(elevationDeg * RAD) / noise.angleDeg;
}

const cells = (line: string) => line.split(',').map(cell => cell.trim().replace(/^"(.*)"$/, '$1'));
const numberFrom = (text: string | undefined) => (text === undefined || text === '' ? NaN : Number(text));

/** One station per line: name, latitude, longitude, height in metres. */
export function parseStations(text: string): Station[] {
  const lines = text.split(/\r?\n/).filter(line => line.trim());
  if (!lines.length) throw new Error('Add at least one ground station.');
  if (lines.length > 20) throw new Error('Use at most 20 ground stations.');
  const stations = lines.map((line, i) => {
    const parts = cells(line);
    const [latDeg, lonDeg, altM] = parts.slice(1).map(numberFrom);
    if (parts.length !== 4 || !parts[0] || ![latDeg, lonDeg, altM].every(Number.isFinite)) throw new Error(`Station line ${i + 1} must be: name, latitude, longitude, height in metres.`);
    if (Math.abs(latDeg) > 90 || Math.abs(lonDeg) > 180 || altM < -500 || altM > 9000) throw new Error(`Station "${parts[0]}" is outside the allowed range: latitude ±90°, longitude ±180°, height -500 to 9,000 m.`);
    return { name: parts[0], latDeg, lonDeg, altM };
  });
  if (new Set(stations.map(s => s.name)).size !== stations.length) throw new Error('Each ground station needs a different name.');
  return stations;
}

const CSV_COLUMNS: Record<MeasurementKind, string> = { range: 'range_km', azimuth: 'azimuth_deg', elevation: 'elevation_deg', rangeRate: 'range_rate_km_s' };
const LIMITS: Record<MeasurementKind, [number, number]> = { range: [0.001, 1e6], azimuth: [0, 360], elevation: [-10, 90], rangeRate: [-20, 20] };

export function parseObservationsCsv(text: string): Observation[] {
  const [headerLine, ...rows] = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
  if (!headerLine) throw new Error('The observation file is empty.');
  const header = cells(headerLine).map(name => name.toLowerCase());
  const timeColumn = header.indexOf('timestamp'), stationColumn = header.indexOf('station');
  const columns = MEASUREMENT_KINDS.map(kind => [kind, header.indexOf(CSV_COLUMNS[kind])] as const).filter(([, index]) => index >= 0);
  if (timeColumn < 0 || stationColumn < 0 || !columns.length) {
    throw new Error('The file needs the columns timestamp and station, and at least one of range_km, azimuth_deg, elevation_deg or range_rate_km_s.');
  }
  if (rows.length > MAX_OBSERVATIONS) throw new Error(`The file has ${rows.length} observations. The limit is ${MAX_OBSERVATIONS}.`);
  const seen = new Set<string>();
  const observations = rows.map((row, i) => {
    const line = i + 2, values = cells(row), stamp = values[timeColumn] ?? '';
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(stamp) || !Number.isFinite(Date.parse(stamp))) throw new Error(`Row ${line}: the timestamp must be UTC, such as 2026-12-23T10:15:00Z.`);
    const observation: Observation = { timeMs: Date.parse(stamp), station: values[stationColumn] ?? '' };
    if (!observation.station) throw new Error(`Row ${line}: the station name is missing.`);
    for (const [kind, index] of columns) {
      if (!values[index]) continue;
      const value = Number(values[index]), [low, high] = LIMITS[kind];
      if (!Number.isFinite(value) || value < low || value > high) throw new Error(`Row ${line}: ${CSV_COLUMNS[kind]} must be a number from ${low} to ${high}.`);
      observation[kind] = value;
    }
    if (!MEASUREMENT_KINDS.some(kind => observation[kind] !== undefined)) throw new Error(`Row ${line}: there is no measurement.`);
    const key = observation.timeMs + '|' + observation.station;
    if (seen.has(key)) throw new Error(`Row ${line}: there is already an observation from ${observation.station} at this time.`);
    seen.add(key);
    return observation;
  });
  return observations.sort((a, b) => a.timeMs - b.timeMs);
}

export function observationsToCsv(observations: Observation[]): string {
  const digits: Record<MeasurementKind, number> = { range: 6, azimuth: 6, elevation: 6, rangeRate: 9 };
  return ['timestamp,station,' + MEASUREMENT_KINDS.map(kind => CSV_COLUMNS[kind]).join(','),
    ...observations.map(o => [new Date(o.timeMs).toISOString(), o.station, ...MEASUREMENT_KINDS.map(kind => o[kind]?.toFixed(digits[kind]) ?? '')].join(','))].join('\n') + '\n';
}
