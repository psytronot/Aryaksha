import { DAY_S } from '../access';
import { footprintCentralAngleDeg, G0, maneuverDeltaV, orbitFromAltitude, powerAnalysis, systemVerification } from '../engineering';
import type { MissionDesign } from '../missionFile';
import { computeAccess, LIFETIME_DEFAULTS, lifetimeBudget } from '../missionOperations';
import { EARTH_RADIUS, elementsToState } from '../orbit';
import { activityIndex, propagatePerturbed, type Vec3 } from '../orbitalLabDynamics';
import { decay, solarMonth, tumblingAreaM2 } from '../reentry';
import { compareRow, type Comparison } from './comparison';
import solarBefore2000 from './trmmSolar.json';

/**
 * NASA and JAXA's rain satellite TRMM (1997 to 2015), rebuilt from published figures and run through the app's own
 * functions. It was picked because it is unlike EO-1: low, tilted 35°, and pushed down by thick air all its life.
 * Nothing in the app is tuned to it. docs/SECOND_MISSION_TRMM.md explains every figure.
 */

export const TRMM_SOURCES = {
  power: { label: 'Moran and others, TRMM power subsystem, 1998', url: 'https://ntrs.nasa.gov/api/citations/19980236695/downloads/19980236695.pdf' },
  summary: { label: 'Nio and others, TRMM operation summary, 2015', url: 'https://ntrs.nasa.gov/api/citations/20150022471/downloads/20150022471.pdf' },
  sensors: { label: 'Kummerow and others, TRMM sensor package, 1998', url: 'https://core.ac.uk/download/193531027.pdf' },
  virs: { label: 'NASA, VIRS', url: 'https://gpm.nasa.gov/TRMM/VIRS' },
  sampling: { label: 'Negri and others, 2002', url: 'https://ntrs.nasa.gov/api/citations/20020043137/downloads/20020043137.pdf' },
  thruster: { label: 'Hamilton Standard, thruster study for TRMM, 1992', url: 'https://ntrs.nasa.gov/api/citations/19920017292/downloads/19920017292.pdf' },
  fuelEnd: { label: 'NASA, TRMM out of station-keeping fuel, 2014', url: 'https://gpm.nasa.gov/mission-updates/gpm-news/trmm-satellite-out-station-keeping-fuel' },
  reentry: { label: 'NASA, TRMM re-entry, 2015', url: 'https://gpm.nasa.gov/missions/trmm/trmm-spacecraft-re-enters-over-tropics' },
  parked: { label: 'GPM orbit upkeep paper, 2018', url: 'https://ntrs.nasa.gov/api/citations/20180003357/downloads/20180003357.pdf' },
  solar: { label: 'CelesTrak space weather data', url: 'https://celestrak.org/SpaceData/' }
} as const;
export type TrmmSourceId = keyof typeof TRMM_SOURCES;

const LAUNCH_MASS_KG = 3523, FUEL_KG = 890, DRY_MASS_KG = LAUNCH_MASS_KG - FUEL_KG;
/** Our split: no figure for the instruments alone was found. Every result uses only the total. */
const PAYLOAD_KG = 500;
/** Middle of the thruster's measured 224.32 to 230.97 s. */
const ISP_S = 227.6;
const FIRST_KM = 350, SECOND_KM = 402.5, INCLINATION_DEG = 35;
const LAUNCH = Date.UTC(1997, 10, 27), RAISED = Date.UTC(2001, 7, 24), FUEL_OUT = Date.UTC(2014, 6, 8);
/** Switched off for good at 335 km. */
const PASSIVATED = Date.UTC(2015, 3, 15), PASSIVATED_KM = 335;
const REENTRY = Date.parse('2015-06-16T03:55:00Z');
/** About 1 kg was left when the pressure showed the tank was empty. */
const FUEL_USED_KG = FUEL_KG - 1;
const YEAR_MS = 365.25 * DAY_S * 1000;

export const TRMM: MissionDesign = {
  mission: { name: 'TRMM (rebuilt)', type: 'Weather & Climate', target: '0, 100', revisitDays: 2, lifetimeYears: 3, minElevationDeg: 5, maxMassKg: 3620, launchSite: 'Tanegashima, Japan' },
  // One pixel is 6.02 mrad: a 602 µm detector behind 100 mm, which stand for the real optics.
  payload: { name: 'VIRS and rain instruments', massKg: PAYLOAD_KG, powerW: 0, dataRateMbps: 0.17, fovDeg: 90, resolutionM: 2200, dutyCyclePct: 100, focalLengthMm: 100, detectorPitchUm: 602 },
  spacecraft: {
    busWidthM: 3.6, busHeightM: 5.1, busDepthM: 3.6, dryMassKg: DRY_MASS_KG - PAYLOAD_KG, panelAreaM2: 18.1, solarEfficiency: 0.181,
    batteryWh: 2 * 50 * 28, basePowerW: 700, txPowerW: 0, frequencyMHz: 2255, bandwidthMHz: 5, txGainDb: 25, rxGainDb: 50, codingGainDb: 0, pointingLossDb: 0, downlinkMbps: 2, dataStorageGb: 0.3,
    thrustN: 4 * 21.59, ispS: ISP_S, propellantKg: FUEL_KG, inertiaX: 5000, inertiaY: 5000, inertiaZ: 5000, pointingAccuracyDeg: 0.2, settlingTimeS: 120,
    thermalAreaM2: 60, absorptivity: 0.3, emissivity: 0.8, batteryEfficiencyPct: 90, batteryDoDPct: 25, solarDegradationPct: 0, solarLossPct: 28, dragAreaM2: 0, thermalHotFactor: 1.25, thermalColdFactor: 0.9
  },
  orbit: orbitFromAltitude(FIRST_KM, INCLINATION_DEG, 0.0005),
  maneuver: { altitudeKm: SECOND_KM, inclinationDeg: INCLINATION_DEG }
};
export const TRMM_ASSUMED = 'how the mass splits between instruments and the rest, the battery’s voltage (28 V, the middle of the published range), radio and antenna figures, turning inertia, settling time and all thermal values';

export const TRMM_NOT_COMPARED: [string, string][] = [
  ['Radio and ground contact', 'TRMM sent its data through NASA’s relay satellites. The app only models ground stations.'],
  ['Fuel for the 2001 climb', 'The dates and heights are published, but we found no clear figure for the fuel each burn used.'],
  ['Temperature', 'Only battery temperatures are published. The app gives one average for the whole satellite.'],
  ['Tilt and local time upkeep', 'TRMM’s orbit was meant to drift through all times of day, so there was nothing to hold.']
];

/** Monthly mean F10.7 and Ap since November 1997. The app's own file starts in January 2000. */
const sunIn = (month: number) => (month < solarBefore2000.length ? solarBefore2000[month] : solarMonth(month - solarBefore2000.length)) as [number, number];
/** The body's largest side and the turning panels, as Operations & Resources works them out. */
export const boxAreaM2 = () => lifetimeBudget(TRMM.mission, TRMM.payload, TRMM.spacecraft, TRMM.orbit, LIFETIME_DEFAULTS).dragAreaM2;

export type FuelPoint = { time: number; leftKg: number };
/**
 * Fuel left while holding 350 km, climbing in August 2001, and then holding 402.5 km. It steps month by month with the
 * measured Sun until the fuel is gone. The mass is the real one on the day, which is kinder to the app than its own
 * budget: that uses the empty mass throughout.
 */
export function fuelHistory(areaM2 = boxAreaM2()): FuelPoint[] {
  const points: FuelPoint[] = [{ time: LAUNCH, leftKg: FUEL_KG }], share = areaM2 / boxAreaM2();
  let used = 0;
  const spend = (ms: number) => { used += (LAUNCH_MASS_KG - used) * (1 - Math.exp(-ms / (ISP_S * G0))); };
  for (let month = 0; month < 360 && used < FUEL_USED_KG; month++) {
    const start = Math.max(LAUNCH, Date.UTC(1997, 10 + month, 1)), end = Date.UTC(1997, 11 + month, 1), [f107, ap] = sunIn(month);
    const hold = (from: number, to: number, km: number) => {
      if (to <= from) return;
      const spacecraft = { ...TRMM.spacecraft, dryMassKg: LAUNCH_MASS_KG - used - PAYLOAD_KG };
      const { dragMsPerYear } = lifetimeBudget(TRMM.mission, TRMM.payload, spacecraft, orbitFromAltitude(km, INCLINATION_DEG, 0.0005), LIFETIME_DEFAULTS, activityIndex({ f107, f107Average: f107, ap }));
      spend(dragMsPerYear * share * (to - from) / YEAR_MS);
    };
    hold(start, Math.min(end, RAISED), FIRST_KM);
    if (start <= RAISED && RAISED < end) spend(maneuverDeltaV(orbitFromAltitude(FIRST_KM, INCLINATION_DEG, 0), SECOND_KM, INCLINATION_DEG).totalDvMs);
    hold(Math.max(start, RAISED), end, SECOND_KM);
    const before = points[points.length - 1];
    // The day the tank ran out, by a straight line through the last month.
    const after = FUEL_KG - used, time = after > FUEL_KG - FUEL_USED_KG ? end : start + (end - start) * (before.leftKg - (FUEL_KG - FUEL_USED_KG)) / (before.leftKg - after);
    points.push({ time, leftKg: Math.max(after, FUEL_KG - FUEL_USED_KG) });
  }
  return points;
}

/** Falling with nobody holding the height. */
export const fallFrom = (start: number, heightKm: number, areaM2 = tumblingAreaM2(TRMM.spacecraft)) =>
  decay({ a: EARTH_RADIUS + heightKm, e: 0.0005, i: INCLINATION_DEG, start: new Date(start), massKg: DRY_MASS_KG, areaM2 });
const daysTo = (end: number, start: number) => (end - start) / (DAY_S * 1000);

/** Days until the orbit passes over a place at the same time of day again, from the step-by-step orbit with Earth's bulge. */
function localTimeCycleDays(heightKm: number) {
  const orbit = orbitFromAltitude(heightKm, INCLINATION_DEG, 0.0005), state = elementsToState(orbit), days = 5;
  const node = (r: readonly number[], v: readonly number[]) => Math.atan2(r[1] * v[2] - r[2] * v[1], r[0] * v[2] - r[2] * v[0]);
  const last = propagatePerturbed({ positionKm: state.r as Vec3, velocityKmS: state.v as Vec3 }, days * DAY_S, { j2: true }).finalState;
  const turn = node(last.positionKm, last.velocityKmS) - node(state.r, state.v), perDay = Math.atan2(Math.sin(turn), Math.cos(turn)) * 180 / Math.PI / days;
  return 360 / (360 / 365.2422 - perDay);
}

/** On the simulation's date, 1 January, this plane puts the Sun as far to the side as it gets: 58°. */
export const SIDE_ON_RAAN_DEG = 191;
export function shadowMin(raan: number) {
  const { eclipses } = computeAccess(TRMM.mission, { ...TRMM.orbit, raan }, { days: 0.5, stations: [], maxOffNadirDeg: 1 });
  const whole = eclipses.slice(1, -1).map(window => (window.end - window.start) / 60);
  return whole.reduce((sum, minutes) => sum + minutes, 0) / whole.length;
}

export function compareTrmm() {
  const { mission, payload, spacecraft, orbit } = TRMM;
  const power = powerAnalysis(mission, payload, spacecraft, orbit), verification = systemVerification(mission, payload, spacecraft, orbit);
  const swathKm = (km: number) => 2 * EARTH_RADIUS * footprintCentralAngleDeg(km, payload.fovDeg) * Math.PI / 180;
  const fuel = fuelHistory(), empty = fuel[fuel.length - 1].time;
  const fall = fallFrom(FUEL_OUT, SECOND_KM), lastFall = fallFrom(PASSIVATED, PASSIVATED_KM);

  const rows: Comparison<TrmmSourceId>[] = [
    compareRow('TR-PERIOD', 'Orbit', 'Time for one orbit', 'min', 91.5, power.periodMin, 'At 350 km, its first height.', ['power', 'summary']),
    compareRow('TR-CYCLE', 'Orbit', 'Days to return to the same time of day, at 350 km', 'days', 46.4, localTimeCycleDays(FIRST_KM),
      'Earth’s bulge turns the orbit plane backwards by almost 7° a day. TRMM used that to see rain at every hour.', ['sampling']),
    compareRow('TR-CYCLE2', 'Orbit', 'The same, at 402.5 km', 'days', 47.5, localTimeCycleDays(SECOND_KM), 'After it was raised in August 2001.', ['sampling']),
    compareRow('TR-SHADOW', 'Orbit', 'Longest time in shadow', 'min', 36, power.eclipseMin, 'With the Sun in the plane of the orbit.', ['power']),
    compareRow('TR-SHADOW2', 'Orbit', 'Shortest time in shadow', 'min', 26, shadowMin(SIDE_ON_RAAN_DEG),
      'With the Sun 58.5° to the side of the orbit. On the date the app simulates, 58° is as far as it goes, and that explains part of the gap.', ['power']),
    compareRow('TR-SWATH', 'Camera', 'Width of the strip VIRS sees, at 350 km', 'km', 720, swathKm(FIRST_KM), 'From its scan of 45° to each side and the height.', ['sensors']),
    compareRow('TR-SWATH2', 'Camera', 'The same, at 402.5 km', 'km', 833, swathKm(SECOND_KM), 'Only the height was changed.', ['virs']),
    compareRow('TR-PIXEL', 'Camera', 'Size of one VIRS pixel on the ground', 'km', 2.11, verification.performance.gsdM / 1000, 'From its 6.02 mrad pixel and the height.', ['sensors'], 2),
    compareRow('TR-POWER', 'Power', 'Solar panel output in flight', 'W', 3833, power.sunlitGenerationW,
      'TRMM’s electronics kept the panels at their best voltage, which the app also assumes. The app’s one factor for heat, angle and wiring, 0.72, takes off too much here. For EO-1 it took off too little.', ['power']),
    compareRow('TR-BATTERY', 'Power', 'Battery used in the longest shadow', '%', 16, power.eclipseEnergyWh / spacecraft.batteryWh * 100,
      'From the 700 W average load in flight. We took the battery at 28 V. At the 26.4 V its 22 cells would usually give, the app says 16%.', ['power']),
    compareRow('TR-FUEL', 'Air drag', 'Years of holding its height from 890 kg of fuel', 'years', (FUEL_OUT - LAUNCH) / YEAR_MS, (empty - LAUNCH) / YEAR_MS,
      'The app takes the body as a solid box of its published outer size, 5.1 × 3.6 m, and both solar wings as turning. NASA parked one wing for part of the mission. See below.', ['summary', 'power', 'fuelEnd', 'thruster', 'parked', 'solar']),
    compareRow('TR-FALL', 'Air drag', 'Days from running out of fuel to re-entry', 'days', daysTo(REENTRY, FUEL_OUT), daysTo(fall.reentry!.getTime(), FUEL_OUT),
      'From 402.5 km on 8 July 2014. The app takes it to tumble as a solid box. Really it was still held steady until April 2015.', ['fuelEnd', 'reentry', 'solar'], 0),
    compareRow('TR-LAST', 'Air drag', 'Days from the final switch-off to re-entry', 'days', daysTo(REENTRY, PASSIVATED), daysTo(lastFall.reentry!.getTime(), PASSIVATED),
      'From 335 km on 15 April 2015, when nothing held it steady any more. The solid box is still too large.', ['summary', 'reentry', 'solar'], 0)
  ];
  return {
    rows, fuel, boxAreaM2: boxAreaM2(), tumblingAreaM2: tumblingAreaM2(spacecraft),
    checksFailed: verification.checks.filter(check => !check.pass).map(check => check.id)
  };
}

/** The date `leftKg` remains. */
const dateWithFuel = (points: FuelPoint[], leftKg: number) => {
  const k = points.findIndex(point => point.leftKg <= leftKg);
  if (k < 1) return Infinity;
  const a = points[k - 1], b = points[k];
  return a.time + (b.time - a.time) * (a.leftKg - leftKg) / (a.leftKg - b.leftKg);
};
const heightOn = (area: number, time: number) => {
  const { path } = fallFrom(FUEL_OUT, SECOND_KM, area), k = path.findIndex(point => point.time >= time);
  if (k < 1) return 0;
  const a = path[k - 1], b = path[k], middle = (point: typeof a) => (point.perigeeKm + point.apogeeKm) / 2;
  return middle(a) + (middle(b) - middle(a)) * (time - a.time) / (b.time - a.time);
};
/**
 * The area that would make the app agree with each published fact on its own. If one area suits them all, the
 * method is sound and the box is the wrong input. This is a diagnosis: no result above uses it.
 */
export function areasThatFit() {
  const solve = (tooMuch: (area: number) => boolean) => {
    let low = 2, high = 60;
    for (let k = 0; k < 14; k++) { const middle = (low + high) / 2; if (tooMuch(middle)) high = middle; else low = middle; }
    return (low + high) / 2;
  };
  return {
    fuelGone: solve(area => dateWithFuel(fuelHistory(area), FUEL_KG - FUEL_USED_KG) < FUEL_OUT),
    /** NASA expected 138 kg to be left "in late 2005 to early 2006", so 1 January 2006. */
    fuelForReturn: solve(area => dateWithFuel(fuelHistory(area), 138) < Date.UTC(2006, 0, 1)),
    /** "Around 350 km on February 12, 2015". */
    backAt350: solve(area => heightOn(area, Date.UTC(2015, 1, 12)) < 350),
    reentry: solve(area => fallFrom(FUEL_OUT, SECOND_KM, area).reentry!.getTime() < REENTRY),
    lastFall: solve(area => fallFrom(PASSIVATED, PASSIVATED_KM, area).reentry!.getTime() < REENTRY)
  };
}
