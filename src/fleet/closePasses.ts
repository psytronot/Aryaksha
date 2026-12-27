import { json2satrec, sgp4 } from 'satellite.js';
import { toTracking, type OrbitElements } from '../orbitElements';
import { EARTH_RADIUS, type Elements } from '../orbit';

const RAD = Math.PI / 180, DAY_MIN = 1440, DAY_MS = 86400_000;
/** The gravity constant SGP4 itself uses (WGS-72), so equal orbits give equal positions. */
const MU_SGP4 = 398600.8;
/** Average heights leave out the wobble within each orbit and the fall since the data was made. */
const HEIGHT_MARGIN_KM = 40;
/** Older data says little about where a satellite is. */
export const MAX_AGE_DAYS = 14;
/** Close to another satellite, positions are compared this often. The closest moment is then solved exactly. */
const NEAR_STEP_MIN = 10 / 60;

export type ClosePass = { id: string; name: string; timeMs: number; km: number; relativeKmS: number; dataAgeDays: number };
export type SearchRequest = { orbit: Elements; rows: OrbitElements[]; startMs: number; days: number; limitKm: number };
export type SearchResult = { passes: ClosePass[]; compared: number; skippedOld: number; startMs: number; days: number; limitKm: number };

type Satrec = Parameters<typeof sgp4>[0];
type Vector = { x: number; y: number; z: number };

const axisKm = (radPerMin: number) => Math.cbrt(MU_SGP4 / (radPerMin / 60) ** 2);

/** Satellites whose lowest and highest points overlap the design's, so they are able to come within the limit. */
export function reachableFrom(orbit: Elements, rows: OrbitElements[], limitKm: number): OrbitElements[] {
  const margin = limitKm + HEIGHT_MARGIN_KM, low = orbit.a * (1 - orbit.e) - margin, high = orbit.a * (1 + orbit.e) + margin;
  return rows.filter(row => {
    let a: number, e: number;
    if ('omm' in row) { a = axisKm(Number(row.omm.MEAN_MOTION) * 2 * Math.PI / DAY_MIN); e = Number(row.omm.ECCENTRICITY); }
    else { try { const { satrec } = toTracking(row); a = axisKm(Number(satrec.no)); e = Number(satrec.ecco); } catch { return false; } }
    return a * (1 - e) <= high && a * (1 + e) >= low;
  });
}

/**
 * The design as an SGP4 satellite without drag, placed on its orbit at startMs. Both sides then use the same
 * model and the same axes, so the wobble within each orbit is treated alike.
 */
export function designSatrec(orbit: Elements, startMs: number): Satrec {
  const nu = orbit.nu * RAD, e = orbit.e;
  const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
  const wrap = (deg: number) => ((deg % 360) + 360) % 360;
  const wanted = 60 * Math.sqrt(MU_SGP4 / orbit.a ** 3);
  const build = (radPerMin: number) => json2satrec({
    OBJECT_NAME: 'DESIGN', OBJECT_ID: '', EPOCH: new Date(startMs).toISOString().replace('Z', ''),
    MEAN_MOTION: radPerMin * DAY_MIN / (2 * Math.PI), ECCENTRICITY: e, INCLINATION: orbit.i,
    RA_OF_ASC_NODE: wrap(orbit.raan), ARG_OF_PERICENTER: wrap(orbit.argp), MEAN_ANOMALY: wrap((E - e * Math.sin(E)) / RAD),
    EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', NORAD_CAT_ID: 0, ELEMENT_SET_NO: 0, REV_AT_EPOCH: 0,
    BSTAR: 0, MEAN_MOTION_DOT: 0, MEAN_MOTION_DDOT: 0
  } as unknown as Parameters<typeof json2satrec>[0]);
  // The catalogue's mean motion includes part of the bulge's effect, so solve for the value that gives this size of orbit.
  let motion = wanted, satrec = build(motion);
  for (let k = 0; k < 4 && !satrec.error; k++) { motion *= wanted / Number(satrec.no); satrec = build(motion); }
  if (satrec.error) throw new Error('This orbit cannot be compared with real satellites.');
  return satrec;
}

function fastestKmS(aKm: number, e: number) {
  const perigee = Math.max(EARTH_RADIUS, aKm * (1 - e));
  return Math.sqrt(MU_SGP4 * Math.max(0, 2 / perigee - 1 / aKm)) * 1.01;
}

/**
 * Every pass within limitKm. Two satellites cannot close a gap faster than their top speeds added together, so
 * the search jumps ahead by the time the present gap needs, and no pass inside the limit can fall between two steps.
 * Yields progress from 0 to 1. ownOffsetMin is the time from own's element set to startMs.
 */
export function* passesNear(own: Satrec, ownOffsetMin: number, { rows, startMs, days, limitKm }: Omit<SearchRequest, 'orbit'>): Generator<number, SearchResult> {
  const endMin = days * DAY_MIN, ownSpeed = fastestKmS(axisKm(Number(own.no)), Number(own.ecco));
  const passes: ClosePass[] = [];
  let compared = 0, skippedOld = 0;

  for (let index = 0; index < rows.length; index++) {
    if (index % 20 === 0) yield index / rows.length;
    let other;
    try { other = toTracking(rows[index]); } catch { continue; }
    const ageMs = startMs - other.epoch.getTime();
    if (Math.abs(ageMs) > MAX_AGE_DAYS * DAY_MS) { skippedOld++; continue; }
    const satrec = other.satrec as Satrec, offsetMin = ageMs / 60_000;
    const topKmPerMin = 60 * (ownSpeed + fastestKmS(axisKm(Number(satrec.no)), Number(satrec.ecco)));

    const at = (t: number) => {
      const a = sgp4(own, t + ownOffsetMin), b = sgp4(satrec, t + offsetMin);
      if (!a?.position || !b?.position || !a.velocity || !b.velocity) return null;
      const p = a.position as Vector, q = b.position as Vector, v = a.velocity as Vector, w = b.velocity as Vector;
      const x = p.x - q.x, y = p.y - q.y, z = p.z - q.z, vx = v.x - w.x, vy = v.y - w.y, vz = v.z - w.z;
      return { km: Math.sqrt(x * x + y * y + z * z), closing: x * vx + y * vy + z * vz, speed: Math.sqrt(vx * vx + vy * vy + vz * vz) };
    };
    const keep = (t: number, state: NonNullable<ReturnType<typeof at>>) => {
      if (state.km > limitKm) return;
      const timeMs = startMs + t * 60_000;
      passes.push({ id: rows[index].id, name: rows[index].name, timeMs, km: state.km, relativeKmS: state.speed, dataAgeDays: Math.abs(timeMs - other.epoch.getTime()) / DAY_MS });
    };

    let t = 0, state = at(0);
    if (!state) continue;
    compared++;
    // Already near and moving apart: the closest moment of this study is its start.
    if (state.closing >= 0) keep(0, state);
    while (t < endMin) {
      const next = Math.min(endMin, t + Math.max(NEAR_STEP_MIN, (state.km - limitKm) / topKmPerMin));
      const after = at(next);
      if (!after) break;
      if (state.closing < 0 && after.closing >= 0 && next - t <= NEAR_STEP_MIN * 1.0001) {
        let low = t, high = next;
        for (let k = 0; k < 24; k++) {
          const middle = (low + high) / 2, here = at(middle);
          if (!here) break;
          if (here.closing < 0) low = middle; else high = middle;
        }
        const closest = at(high);
        if (closest) keep(high, closest);
      } else if (next >= endMin && after.closing < 0) keep(next, after);
      t = next; state = after;
    }
  }
  passes.sort((a, b) => a.km - b.km);
  return { passes, compared, skippedOld, startMs, days, limitKm };
}

export const findClosePasses = ({ orbit, ...search }: SearchRequest) => passesNear(designSatrec(orbit, search.startMs), 0, search);

export type SatellitePasses = { closest: ClosePass; count: number };

/** One entry per satellite, nearest first, because a neighbour on a similar orbit can come close many times. */
export function bySatellite(passes: ClosePass[]): SatellitePasses[] {
  const found = new Map<string, SatellitePasses>();
  for (const pass of passes) {
    const entry = found.get(pass.id);
    if (!entry) found.set(pass.id, { closest: pass, count: 1 });
    else { entry.count++; if (pass.km < entry.closest.km) entry.closest = pass; }
  }
  return [...found.values()].sort((a, b) => a.closest.km - b.closest.km);
}
