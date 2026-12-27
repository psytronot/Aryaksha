import { opsDate } from './access';
import type { Mission, OrbitDesign, Payload, Spacecraft } from './engineering';
import { EARTH_RADIUS, MU } from './orbit';
import { activityIndex, atmosphericDensity, EARTH_FLATTENING, EARTH_ROTATION_RAD_S } from './orbitalLabDynamics';
import solarCycle from './solarCycle.json';
import pastCycles from './solarCycles.json';

/**
 * When a satellite that nobody steers any more falls back to Earth. Air drag is averaged over one orbit at a time,
 * and the orbit is stepped forward with the Sun's activity month by month. Method, tests and limits: docs/REENTRY.md.
 */

const DAY_S = 86400, YEAR_DAYS = 365.25, RAD = Math.PI / 180;
export const LIFETIME_DRAG_COEFFICIENT = 2.2;
/** Below this height an orbit lasts less than a day or so. */
const REENTRY_HEIGHT_KM = 120;
/** Give up here. Air this thin, or a time this long, says nothing useful about a date. */
export const LONGEST_YEARS = 200;
/** The early and late dates use 1.5 times more or less drag. Real satellites tested in docs/REENTRY.md fall inside it. */
export const DRAG_UNCERTAINTY = 1.5;

const CYCLE_MONTHS = 132, [startYear, startMonth] = solarCycle.start.split('-').map(Number);
export const MEASURED_TO = solarCycle.measuredTo;
/** The last month with a published prediction. After it, the last five measured solar cycles are played again. */
export const PREDICTED_TO = new Date(Date.UTC(startYear, startMonth - 1 + solarCycle.months.length - 1, 1)).toISOString().slice(0, 7);

const monthIndex = (date: Date) => (date.getUTCFullYear() - startYear) * 12 + date.getUTCMonth() - (startMonth - 1);
/** How many measured solar cycles can come first after the prediction. Nobody knows which one the future will look like. */
export const PAST_CYCLES = pastCycles.startMonths.length;
/**
 * Monthly mean solar flux F10.7 and magnetic index Ap: measured, then predicted, then cycles 20 to 24 (1964 to 2019)
 * as they were measured, over and over. `firstCycle` picks which of them comes first.
 */
export function solarMonth(index: number, firstCycle = 0): [number, number] {
  const after = index - solarCycle.months.length;
  if (after >= 0) return pastCycles.months[(pastCycles.startMonths[firstCycle] + after) % pastCycles.months.length] as [number, number];
  return solarCycle.months[index < 0 ? (index % CYCLE_MONTHS + CYCLE_MONTHS) % CYCLE_MONTHS : index] as [number, number];
}

/** Average area a tumbling body shows the wind. Any box shows a quarter of its surface (Cauchy), a thin panel half of one side. */
export function tumblingAreaM2(body: { busWidthM: number; busHeightM: number; busDepthM: number; panelAreaM2: number }): number {
  const { busWidthM: w, busHeightM: h, busDepthM: d } = body;
  return (w * h + w * d + h * d) / 2 + Math.max(0, body.panelAreaM2) / 2;
}

/** The area a dead satellite shows the wind: the known one, or tumbling when nobody knows it. */
export const fallingAreaM2 = (spacecraft: Spacecraft) => spacecraft.dragAreaM2 > 0 ? spacecraft.dragAreaM2 : tumblingAreaM2(spacecraft);

export type DecayInput = {
  /** Mean distance from Earth's centre in km, eccentricity, and inclination in degrees. */
  a: number; e: number; i: number;
  start: Date; massKg: number; areaM2: number; cd?: number;
  /** Multiplies the drag, to see how much the date depends on it. */
  dragFactor?: number;
  /** Which measured solar cycle comes first once the prediction ends, from 0 to PAST_CYCLES − 1. */
  firstCycle?: number;
  /** Stop looking after this many years. */
  stopAfterYears?: number;
};
export type DecayPoint = { time: number; perigeeKm: number; apogeeKm: number };
export type Decay = { reentry: Date | null; years: number; path: DecayPoint[] };

const SAMPLES = 24;
/** Change of a (km/s) and e (1/s) from drag, averaged over one orbit. */
function ratesPerSecond(a: number, e: number, i: number, areaPerMass: number, activity: number): [number, number] {
  const n = Math.sqrt(MU / a ** 3), sin2 = Math.sin(i) ** 2;
  let da = 0, de = 0;
  for (let k = 0; k < SAMPLES; k++) {
    const E = (k + 0.5) / SAMPLES * 2 * Math.PI, cosE = Math.cos(E), r = a * (1 - e * cosE), v = Math.sqrt(MU * (2 / r - 1 / a));
    // The perigee turns round the orbit in weeks, so the ground below is at its average height.
    const height = r - EARTH_RADIUS * (1 - EARTH_FLATTENING * sin2 / 2);
    // The air turns with Earth, so a satellite moving east meets less wind.
    const wind = 1 - EARTH_ROTATION_RAD_S * r / v * Math.cos(i);
    const slowing = 0.5 * atmosphericDensity(Math.max(0, height), activity) * (v * wind) ** 2 * areaPerMass * 1000;
    const weight = (1 - e * cosE) / SAMPLES, cosNu = (cosE - e) / (1 - e * cosE);
    da -= 2 * v / (n * n * a) * slowing * weight;
    de -= 2 * (e + cosNu) / v * slowing * weight;
  }
  return [da, de];
}

export function decay({ a, e, i, start, massKg, areaM2, cd = LIFETIME_DRAG_COEFFICIENT, dragFactor = 1, firstCycle = 0, stopAfterYears = LONGEST_YEARS }: DecayInput): Decay {
  const perigee = (a: number, e: number) => a * (1 - e) - EARTH_RADIUS, apogee = (a: number, e: number) => a * (1 + e) - EARTH_RADIUS;
  const inclination = i * RAD, areaPerMass = cd * areaM2 / massKg * dragFactor, began = start.getTime(), limit = began + stopAfterYears * YEAR_DAYS * DAY_S * 1000;
  let time = began;
  const path: DecayPoint[] = [{ time, perigeeKm: perigee(a, e), apogeeKm: apogee(a, e) }];
  if (!(areaPerMass > 0)) return { reentry: null, years: Infinity, path };
  while (perigee(a, e) > REENTRY_HEIGHT_KM) {
    if (time >= limit) return { reentry: null, years: Infinity, path };
    const now = new Date(time), [f107, ap] = solarMonth(monthIndex(now), firstCycle), activity = activityIndex({ f107, f107Average: f107, ap });
    const monthEnd = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
    const [da, de] = ratesPerSecond(a, e, inclination, areaPerMass, activity);
    // Half a kilometre of perigee or two of apogee at most in one step, so density barely changes within it.
    const perigeeRate = Math.abs(da * (1 - e) - a * de), apogeeRate = Math.abs(da * (1 + e) + a * de);
    const seconds = Math.min((monthEnd - time) / 1000, 0.5 / Math.max(perigeeRate, 1e-30), 2 / Math.max(apogeeRate, 1e-30));
    const [da2, de2] = ratesPerSecond(a + da * seconds / 2, Math.max(0, e + de * seconds / 2), inclination, areaPerMass, activity);
    a += da2 * seconds; e = Math.max(0, e + de2 * seconds); time += seconds * 1000;
    const last = path[path.length - 1];
    if (time - last.time > 20 * DAY_S * 1000 || perigee(a, e) <= REENTRY_HEIGHT_KM) path.push({ time, perigeeKm: perigee(a, e), apogeeKm: apogee(a, e) });
  }
  return { reentry: new Date(time), years: (time - began) / (YEAR_DAYS * DAY_S * 1000), path };
}

export type ReentryWindow = { likely: Decay; early: Decay; late: Decay };
const PREDICTION_ENDS = Date.UTC(startYear, startMonth - 1 + solarCycle.months.length, 1);
/** The same fall under every order of future solar cycles, soonest first. One run is enough if it ends before the prediction does. */
function falls(input: DecayInput): Decay[] {
  const first = decay(input), stopped = first.path[first.path.length - 1].time;
  if (stopped < PREDICTION_ENDS) return [first];
  const rest = Array.from({ length: PAST_CYCLES - 1 }, (_, k) => decay({ ...input, firstCycle: k + 1 }));
  return [first, ...rest].sort((a, b) => a.years === b.years ? 0 : a.years - b.years);
}
const latest = (input: DecayInput) => falls({ ...input, dragFactor: 1 / DRAG_UNCERTAINTY }).at(-1)!;
/** The middle date, and the earliest and latest with more or less drag and a more or less active Sun. */
export function reentryWindow(input: DecayInput): ReentryWindow {
  const likely = falls(input);
  return { likely: likely[Math.floor(likely.length / 2)], early: falls({ ...input, dragFactor: DRAG_UNCERTAINTY })[0], late: latest(input) };
}

/** An orbit with this apogee radius and perigee height, reached with one burn at the top. */
export const loweredOrbit = (apogeeRadiusKm: number, perigeeKm: number) => {
  const perigee = EARTH_RADIUS + perigeeKm, a = (apogeeRadiusKm + perigee) / 2;
  return { a, e: (apogeeRadiusKm - perigee) / (apogeeRadiusKm + perigee) };
};

/** The highest perigee, in km, from which even the late date falls within `years`. Null when 150 km is not low enough. */
export function highestPerigeeFor(years: number, input: DecayInput): number | null {
  const apogee = input.a * (1 + input.e), start = input.a * (1 - input.e) - EARTH_RADIUS;
  const meets = (perigeeKm: number) => latest({ ...input, ...loweredOrbit(apogee, perigeeKm), stopAfterYears: years }).reentry !== null;
  if (meets(start)) return start;
  let low = 150, high = start;
  if (!(high > low) || !meets(low)) return null;
  while (high - low > 1) { const middle = (low + high) / 2; if (meets(middle)) low = middle; else high = middle; }
  return low;
}

/** The US rule for low orbits: 47 CFR 25.283(e), five years after the mission ends. */
export const RULE_YEARS = 5;
/** The rule covers orbits up to here. Above it, the Sun and Moon also change the orbit, which this method leaves out. */
export const RULE_CEILING_KM = 2000;

export type DisposalForecast = {
  end: Date; massKg: number; areaM2: number;
  /** Left where it is when the mission ends, and after the planned burn. `lowered` is null when no burn lowers the perigee. */
  left: ReentryWindow; lowered: ReentryWindow | null;
  /** PASS when even the late date is in time, CLOSE when only the likely one is. */
  rule: 'PASS' | 'CLOSE' | 'FAIL';
  /** The highest perigee that passes, and the ΔV to reach it from the mission orbit. Null when lowering the perigee is not enough. */
  enough: { perigeeKm: number; deltaVms: number } | null;
};

/** What happens to the design after its last day. Null above the rule's ceiling, or when the design has no mass. */
export function disposalForecast(mission: Mission, payload: Payload, spacecraft: Spacecraft, orbit: OrbitDesign, disposalPerigeeKm: number): DisposalForecast | null {
  const apogee = orbit.a * (1 + orbit.e), perigeeKm = orbit.a * (1 - orbit.e) - EARTH_RADIUS;
  const massKg = spacecraft.dryMassKg + payload.massKg, areaM2 = fallingAreaM2(spacecraft);
  const end = opsDate(Math.max(0, mission.lifetimeYears) * YEAR_DAYS * DAY_S);
  if (!(apogee - EARTH_RADIUS <= RULE_CEILING_KM) || !(massKg > 0) || !(areaM2 > 0) || !Number.isFinite(end.getTime())) return null;
  const input: DecayInput = { a: orbit.a, e: orbit.e, i: orbit.i, start: end, massKg, areaM2 };
  const left = reentryWindow(input), lowered = disposalPerigeeKm < perigeeKm ? reentryWindow({ ...input, ...loweredOrbit(apogee, disposalPerigeeKm) }) : null;
  const planned = lowered ?? left, highest = highestPerigeeFor(RULE_YEARS, input);
  const speedAtTop = (a: number) => Math.sqrt(MU * (2 / apogee - 1 / a)) * 1000;
  return {
    end, massKg, areaM2, left, lowered,
    rule: planned.late.years <= RULE_YEARS ? 'PASS' : planned.likely.years <= RULE_YEARS ? 'CLOSE' : 'FAIL',
    enough: highest === null ? null : { perigeeKm: highest, deltaVms: speedAtTop(orbit.a) - speedAtTop(loweredOrbit(apogee, highest).a) }
  };
}
