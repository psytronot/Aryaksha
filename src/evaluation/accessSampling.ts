import { EARTH_E2, EARTH_RADIUS, SIMULATION_EPOCH, stateToLla, type Elements } from '../orbit';
import { driftedState } from '../access';

export type Station = { lat: number; lon: number };
export type Window = { start: number; end: number };

const RAD = Math.PI / 180;
const EPOCH_MS = Date.parse(SIMULATION_EPOCH);

/** Counts passes with a target inside a circular footprint centred on the ground track, over all targets. */
export function countAccessPasses(orbit: Elements, targets: Station[], footprintDeg: number, durationS: number, stepS: number) {
  const limit = Math.cos(footprintDeg * RAD);
  const sites = targets.map(({ lat, lon }) => ({
    x: Math.cos(lat * RAD) * Math.cos(lon * RAD), y: Math.cos(lat * RAD) * Math.sin(lon * RAD), z: Math.sin(lat * RAD), inside: false
  }));
  let passes = 0;
  for (let t = 0; t <= durationS; t += stepS) {
    const { lla } = stateToLla(driftedState(orbit, t).r, new Date(EPOCH_MS + t * 1000));
    const c = Math.cos(lla.lat * RAD), x = c * Math.cos(lla.lon * RAD), y = c * Math.sin(lla.lon * RAD), z = Math.sin(lla.lat * RAD);
    for (const site of sites) {
      const inside = x * site.x + y * site.y + z * site.z >= limit;
      if (inside && !site.inside) passes++;
      site.inside = inside;
    }
  }
  return passes;
}

/** Times when the satellite is above a minimum elevation, seen from a station on the WGS84 ellipsoid. */
export function contactWindows(orbit: Elements, station: Station, minElevationDeg: number, durationS: number, stepS: number) {
  const lat = station.lat * RAD, lon = station.lon * RAD;
  const up = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  const n = EARTH_RADIUS / Math.sqrt(1 - EARTH_E2 * Math.sin(lat) ** 2);
  const site = [n * up[0], n * up[1], n * (1 - EARTH_E2) * up[2]];
  const limit = Math.sin(minElevationDeg * RAD);
  const windows: Window[] = [];
  let open: Window | null = null;
  for (let t = 0; t <= durationS; t += stepS) {
    const { ecef } = stateToLla(driftedState(orbit, t).r, new Date(EPOCH_MS + t * 1000));
    const line = ecef.map((value, axis) => value - site[axis]);
    if ((line[0] * up[0] + line[1] * up[1] + line[2] * up[2]) / Math.hypot(...line) >= limit) {
      if (open) open.end = t;
      else windows.push(open = { start: t, end: t });
    } else open = null;
  }
  return windows;
}
