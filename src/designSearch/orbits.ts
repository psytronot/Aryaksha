import { driftedState, opsDate, DAY_S } from '../access';
import { orbitFromAltitude, type OrbitDesign } from '../engineering';
import { secularRates } from '../fleet/walker';
import { sunElevationDeg, MIN_SUN_ELEVATION_DEG } from '../missionOperations';
import { EARTH_E2, EARTH_RADIUS, ecefToLla, eciToEcef } from '../orbit';

const RAD = Math.PI / 180, TWO_PI = 2 * Math.PI;
/** Earth's turning rate against the stars, in rad/s. */
const EARTH_RATE = 7.2921158553e-5;
const SUN_RATE = TWO_PI / (365.2422 * DAY_S);

export type Place = { lat: number; lon: number };
/** One time the satellite comes near a place. */
export type Approach = { t: number; missDeg: number; sunlit: boolean };

const turn = (angle: number) => ((angle % TWO_PI) + TWO_PI) % TWO_PI;
const round = (value: number, digits: number) => Number(value.toFixed(digits));

function meanFromTrue(nu: number, e: number) {
  const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
  return E - e * Math.sin(E);
}
function trueFromMean(mean: number, e: number) {
  let E = mean;
  for (let k = 0; k < 20; k++) E -= (E - e * Math.sin(E) - mean) / (1 - e * Math.cos(E));
  return 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
}

/** The place along the orbit, measured from the equator, where a satellite going north crosses this latitude. */
function crossingAngle(latDeg: number, inclinationDeg: number) {
  const geocentric = Math.atan((1 - EARTH_E2) * Math.tan(latDeg * RAD));
  return Math.asin(Math.max(-1, Math.min(1, Math.sin(geocentric) / Math.max(1e-9, Math.sin(inclinationDeg * RAD)))));
}

/** The inclination whose plane turns once a year at this altitude, or null when no inclination does. */
export function sunSynchronousInclination(altitudeKm: number): number | null {
  // At 180° the node turns forward as fast as it can, so the ratio is the negative cosine.
  const cosine = -SUN_RATE / secularRates(EARTH_RADIUS + altitudeKm, Math.PI).raan;
  return cosine < -1 ? null : round(Math.acos(cosine) / RAD, 3);
}

/** The altitude at which the satellite makes this many orbits in exactly one day and then repeats its ground track. */
export function dailyRepeatAltitude(orbitsPerDay: number, inclinationAt: (altitudeKm: number) => number | null): number | null {
  const excess = (altitudeKm: number) => {
    const inclination = inclinationAt(altitudeKm);
    if (inclination === null) return NaN;
    const rates = secularRates(EARTH_RADIUS + altitudeKm, inclination * RAD);
    return rates.argLat / (EARTH_RATE - rates.raan) - orbitsPerDay;
  };
  let low = 150, high = 2000;
  if (!(excess(low) > 0 && excess(high) < 0)) return null;
  while (high - low > 0.001) { const middle = (low + high) / 2; if (excess(middle) > 0) low = middle; else high = middle; }
  return round((low + high) / 2, 2);
}

/** The orbit started so that it first passes over the place, going north, at this local solar hour. */
export function timedOrbit(altitudeKm: number, inclinationDeg: number, place: Place, localHour: number): OrbitDesign {
  const orbit = orbitFromAltitude(altitudeKm, inclinationDeg), rates = secularRates(orbit.a, inclinationDeg * RAD, orbit.e);
  const u = crossingAngle(place.lat, inclinationDeg), i = inclinationDeg * RAD;
  const t = (((localHour - place.lon / 15) % 24 + 24) % 24) * 3600;
  const fixed = eciToEcef([1, 0, 0], opsDate(t)), siderealAngle = -Math.atan2(fixed[1], fixed[0]);
  const raan = place.lon * RAD + siderealAngle - Math.atan2(Math.cos(i) * Math.sin(u), Math.cos(u)) - rates.raan * t;
  const mean = meanFromTrue(u - rates.argPerigee * t, orbit.e) - (rates.argLat - rates.argPerigee) * t;
  return { ...orbit, raan: round(turn(raan) / RAD, 2), nu: round(turn(trueFromMean(turn(mean), orbit.e)) / RAD, 2) };
}

/**
 * How close the satellite's ground track comes to a place on every pass, for as many days as asked. Each orbit crosses
 * the place's latitude twice, so the search starts at those crossings. That is far fewer points than stepping
 * through time, which lets a design search look months ahead.
 */
export function approaches(orbit: OrbitDesign, place: Place, days: number, withinDeg: number): Approach[] {
  const rates = secularRates(orbit.a, orbit.i * RAD, orbit.e), along = rates.argLat - rates.argPerigee;
  const u = crossingAngle(place.lat, orbit.i), start = meanFromTrue(orbit.nu * RAD, orbit.e), end = days * DAY_S;
  const cosLat = Math.cos(place.lat * RAD), sinLat = Math.sin(place.lat * RAD);
  const miss = (t: number) => {
    const below = ecefToLla(eciToEcef(driftedState(orbit, t).r, opsDate(t)));
    const cosine = Math.sin(below.lat * RAD) * sinLat + Math.cos(below.lat * RAD) * cosLat * Math.cos((below.lon - place.lon) * RAD);
    return Math.acos(Math.max(-1, Math.min(1, cosine))) / RAD;
  };
  const period = TWO_PI / along, reach = period / 18;
  const found: Approach[] = [];
  for (let lap = -1; lap * period <= end + period; lap++) {
    for (const angle of [u, Math.PI - u]) {
      let t = lap * period;
      for (let k = 0; k < 4; k++) t = (turn(meanFromTrue(angle - orbit.argp * RAD - rates.argPerigee * t, orbit.e)) + lap * TWO_PI - start) / along;
      if (t < -reach || t > end + reach) continue;
      // The track moves 20° along the orbit within the search below, so a pass this far off cannot come close.
      if (miss(t) > withinDeg + 21) continue;
      let low = t - reach, high = t + reach;
      while (high - low > 0.5) { const a = low + (high - low) / 3, b = high - (high - low) / 3; if (miss(a) < miss(b)) high = b; else low = a; }
      const at = (low + high) / 2, missDeg = miss(at);
      if (at < 0 || at > end || missDeg > withinDeg) continue;
      found.push({ t: at, missDeg, sunlit: sunElevationDeg(place.lat, place.lon, opsDate(at)) >= MIN_SUN_ELEVATION_DEG });
    }
  }
  found.sort((a, b) => a.t - b.t);
  // Near the top of an orbit both crossings lead to the same pass.
  return found.filter((pass, k) => k === 0 || pass.t - found[k - 1].t > period / 4);
}

/** The longest time between passes, counting the waits at the start and end. Infinite when there is no pass. */
export function longestWaitDays(passes: Approach[], limitDeg: number, days: number, daylightOnly: boolean): number {
  let last = 0, longest = 0, any = false;
  for (const pass of passes) {
    if (pass.missDeg > limitDeg || (daylightOnly && !pass.sunlit)) continue;
    longest = Math.max(longest, pass.t - last); last = pass.t; any = true;
  }
  return any ? Math.max(longest, days * DAY_S - last) / DAY_S : Infinity;
}
