import { DAY_S, stationContacts, totalSeconds } from '../access';
import {
  adcsAnalysis, footprintCentralAngleDeg, G0, maneuverDeltaV, orbitFromAltitude, powerAnalysis, propulsionAnalysis, systemVerification
} from '../engineering';
import type { MissionDesign } from '../missionFile';
import { lifetimeBudget, raanForAscendingHour, STATION_PRESETS, sunSynchronous } from '../missionOperations';
import { EARTH_RADIUS, elementsToState, MU } from '../orbit';
import { activityIndex, propagatePerturbed, type Vec3 } from '../orbitalLabDynamics';
import solarByMonth from './realMissionSolar.json';

/**
 * NASA's EO-1 satellite (2000 to 2017), rebuilt from published figures and run through the app's own functions.
 * Nothing in the app is tuned to it. docs/REAL_MISSION_COMPARISON.md explains every figure.
 */

export const SOURCES = {
  eoportal: { label: 'eoPortal, EO-1', url: 'https://www.eoportal.org/satellite-missions/eo-1' },
  bus: { label: 'EO-1 spacecraft bus report', url: 'https://corpora.tika.apache.org/base/docs/govdocs1/111/111134.pdf' },
  decommission: { label: 'NASA, EO-1 decommissioning overview, 2017', url: 'https://ntrs.nasa.gov/api/citations/20170005649/downloads/20170005649.pdf' },
  history: { label: 'NASA, EO-1 mission history, 2016', url: 'https://ntrs.nasa.gov/api/citations/20160011565/downloads/20160011565.pdf' },
  flight: { label: 'DeFazio and others, AAS 01-450, 2001', url: 'https://ntrs.nasa.gov/api/citations/20010095418/downloads/20010095418.pdf' },
  camera: { label: 'Lencioni and others, Lincoln Laboratory Journal 15-2, 2005', url: 'https://archive.ll.mit.edu/publications/journal/pdf/vol15_no2/15_2-02.pdf' },
  downlink: { label: 'Ingram and others, 2005', url: 'https://ntrs.nasa.gov/api/citations/20050210122/downloads/20050210122.pdf' },
  thruster: { label: 'L3Harris thruster data sheet (MR-103G)', url: 'https://www.l3harris.com/sites/default/files/2023-07/AJRD-LHX_Monopropellant_Rocket_Engines_SpecSheet_CMYK_061423_APPROVED.pdf' },
  tracking: { label: 'NORAD tracking of object 26619, CelesTrak', url: 'https://celestrak.org/satcat/search.php' },
  solar: { label: 'CelesTrak space weather data', url: 'https://celestrak.org/SpaceData/' }
} as const;
export type SourceId = keyof typeof SOURCES;

/** The same limits for every row. */
export const MATCH_LIMIT = 0.05, CLOSE_LIMIT = 0.2;
export type Verdict = 'MATCHES' | 'CLOSE' | 'MISSES';
export type Comparison = {
  id: string; group: string; quantity: string; unit: string; published: number; app: number;
  /** (app − published) / published */
  difference: number; verdict: Verdict; meaning: string; sources: SourceId[];
};

const LAUNCH_MASS_KG = 571, PAYLOAD_KG = 90, FUEL_KG = 22.3;
/** Halfway between the thruster's published 202 and 224 s. */
const ISP_S = 213;
const ALTITUDE_KM = 705, INCLINATION_DEG = 98.2;
/** It crossed the equator at 10:15 going south, so at 22:15 going north. */
const ASCENDING_HOUR = 22.25;

export const EO1: MissionDesign = {
  mission: { name: 'EO-1 (rebuilt)', type: 'Earth Observation', target: '43.55, -96.72', revisitDays: 16, lifetimeYears: 1.5, minElevationDeg: 5, maxMassKg: 588, launchSite: 'Vandenberg, USA' },
  payload: { name: 'Advanced Land Imager', massKg: PAYLOAD_KG, powerW: 100, dataRateMbps: 300, fovDeg: 3, resolutionM: 30, dutyCyclePct: 2, focalLengthMm: 937.5, detectorPitchUm: 39.6 },
  spacecraft: {
    busWidthM: 1.4, busHeightM: 2, busDepthM: 1.4, dryMassKg: LAUNCH_MASS_KG - PAYLOAD_KG - FUEL_KG, panelAreaM2: 5.405, solarEfficiency: 0.15,
    batteryWh: 1400, basePowerW: 327.5, txPowerW: 5, frequencyMHz: 8225, bandwidthMHz: 105, txGainDb: 15, rxGainDb: 57, downlinkMbps: 105, dataStorageGb: 6,
    thrustN: 4, ispS: ISP_S, propellantKg: FUEL_KG, inertiaX: 200, inertiaY: 200, inertiaZ: 200, pointingAccuracyDeg: 0.02, settlingTimeS: 60,
    thermalAreaM2: 5, absorptivity: 0.7, emissivity: 0.85, batteryEfficiencyPct: 90, batteryDoDPct: 25, solarDegradationPct: 15, thermalHotFactor: 1.25, thermalColdFactor: 0.9
  },
  orbit: { ...orbitFromAltitude(ALTITUDE_KM, INCLINATION_DEG), raan: Number(raanForAscendingHour(ASCENDING_HOUR).toFixed(2)) },
  maneuver: { altitudeKm: 705.4, inclinationDeg: INCLINATION_DEG }
};
/** Inputs the app needs that we found no published figure for. No comparison row rests on them, except where the row says so. */
export const ASSUMED = 'camera duty cycle, transmitter power and antenna gains, signal bandwidth, battery discharge limit, solar panel wear, turning inertia and settling time, and all thermal values';

export const NOT_COMPARED: [string, string][] = [
  ['Time in shadow', 'No published figure found.'],
  ['Battery discharge', 'No published figure found for how deeply the battery was used.'],
  ['Temperature', 'No published figure found that matches the app’s single average temperature.'],
  ['Radio link strength', 'The paper gives the receiver quality it needed, but not the elevation angle that goes with it.'],
  ['Revisit', 'EO-1 repeated its path every 16 days and could tilt to look sideways. Verification searches two days and looks straight down, so it cannot judge this.'],
  ['Re-entry date', 'NASA expects re-entry around 2056. The app has no re-entry date calculation.']
];

/** Mean distance from Earth's centre and inclination, worked out from public tracking data after the fuel ran out. */
export const TRACKED: { date: string; semiMajorKm: number; inclinationDeg: number }[] = ([
  ['2011-03-01', 7064.218, 98.1372], ['2012-01-15', 7063.264, 98.0987], ['2013-05-08', 7061.841, 98.0336], ['2014-09-01', 7059.899, 97.9722],
  ['2015-09-08', 7058.142, 97.9229], ['2017-03-12', 7057.244, 97.8493], ['2020-02-15', 7056.743, 97.8202], ['2026-08-03', 7041.579, 98.1202], ['2026-12-25', 7041.1, 98.1454]
] as const).map(([date, semiMajorKm, inclinationDeg]) => ({ date, semiMajorKm, inclinationDeg }));

export type HeightPoint = { time: number; heightKm: number };
export type HeightHistory = { tracked: HeightPoint[]; app: HeightPoint[] };

const time = (date: string) => Date.parse(`${date}T00:00:00Z`);
const NO_EXTRAS = { avoidanceMsPerYear: 0, reservePct: 0 };

/** The orbit's height after the fuel ran out: tracked, and as the app's own drag make-up figure says it should fall. */
export function heightHistory(): HeightHistory {
  const first = TRACKED[0], end = time(TRACKED[TRACKED.length - 1].date);
  const app: HeightPoint[] = [{ time: time(first.date), heightKm: first.semiMajorKm - EARTH_RADIUS }];
  let a: number = first.semiMajorKm;
  for (let month = 0; month < solarByMonth.length; month++) {
    const start = Date.UTC(2011, 2 + month, 1), stop = Math.min(end, Date.UTC(2011, 3 + month, 1));
    if (stop <= start) break;
    const [f107, ap] = solarByMonth[month];
    const orbit = { ...EO1.orbit, a, e: 0, altitudeKm: a - EARTH_RADIUS, i: first.inclinationDeg };
    const { dragMsPerYear } = lifetimeBudget(EO1.mission, EO1.payload, EO1.spacecraft, orbit, { ...NO_EXTRAS, disposalPerigeeKm: 200, holdLocalTime: false }, activityIndex({ f107, f107Average: f107, ap }));
    // The speed drag takes away each year, turned into height: da = 2·a/v·ΔV.
    a -= 2 * a / (Math.sqrt(MU / a) * 1000) * dragMsPerYear * (stop - start) / (365.25 * DAY_S * 1000);
    app.push({ time: stop, heightKm: a - EARTH_RADIUS });
  }
  return { tracked: TRACKED.map(point => ({ time: time(point.date), heightKm: point.semiMajorKm - EARTH_RADIUS })), app };
}

/** How fast the orbit plane turns, in degrees a day, from the app's step-by-step orbit with Earth's bulge. */
function planeTurnDegPerDay() {
  const state = elementsToState(EO1.orbit), days = 5, node = (r: readonly number[], v: readonly number[]) => Math.atan2(r[1] * v[2] - r[2] * v[1], r[0] * v[2] - r[2] * v[0]);
  const last = propagatePerturbed({ positionKm: state.r as Vec3, velocityKmS: state.v as Vec3 }, days * DAY_S, { j2: true }).finalState;
  const turn = node(last.positionKm, last.velocityKmS) - node(state.r, state.v);
  return Math.atan2(Math.sin(turn), Math.cos(turn)) * 180 / Math.PI / days;
}

export function compareRealMission(history = heightHistory()): { rows: Comparison[]; pointing: { allowedDeg: number; allowedM: number; actualM: number }; checksPassed: string[]; checksFailed: string[] } {
  const { mission, payload, spacecraft, orbit } = EO1;
  const propulsion = propulsionAnalysis(spacecraft, payload.massKg), adcs = adcsAnalysis(spacecraft, payload, orbit);
  const verification = systemVerification(mission, payload, spacecraft, orbit);
  const firstBurn = maneuverDeltaV(orbit, orbit.altitudeKm + 0.4, orbit.i).totalDvMs;
  const perigeeKm = orbit.a * (1 - orbit.e) - EARTH_RADIUS;
  // EO-1 spent all its fuel on upkeep, so nothing is set aside for collisions, disposal or reserve.
  const fuelYears = lifetimeBudget(mission, payload, spacecraft, orbit, { ...NO_EXTRAS, disposalPerigeeKm: perigeeKm, holdLocalTime: true }).supportedYears;
  const alaska = STATION_PRESETS.find(station => station.id === 'fairbanks')!;
  const contactMin = totalSeconds(stationContacts({ ...orbitFromAltitude(707, 98), raan: orbit.raan }, alaska, 5, 16 * DAY_S)) / 60 / 16;
  const [from, , to] = TRACKED, years = (time(to.date) - time(from.date)) / (365.25 * DAY_S * 1000);
  // The equator crossing moved from 22:00 to 21:41 between those dates, so take the middle.
  const tilt = sunSynchronous({ ...orbitFromAltitude(from.semiMajorKm - EARTH_RADIUS, from.inclinationDeg), raan: raanForAscendingHour(21.85) })!.inclinationDegPerYear;
  const fall = (points: HeightPoint[]) => points[0].heightKm - points[points.length - 1].heightKm;

  const row = (id: string, group: string, quantity: string, unit: string, published: number, app: number, meaning: string, sources: SourceId[]): Comparison => {
    const difference = (app - published) / Math.abs(published), size = Math.abs(difference);
    return { id, group, quantity, unit, published, app, difference: published < 0 ? -difference : difference, verdict: size <= MATCH_LIMIT ? 'MATCHES' : size <= CLOSE_LIMIT ? 'CLOSE' : 'MISSES', meaning, sources };
  };

  const rows = [
    row('RM-ORBITS', 'Orbit', 'Orbits per day', '', 87205 / 5973, 1440 / powerAnalysis(mission, payload, spacecraft, orbit).periodMin,
      'EO-1 made 87,205 orbits in 5,973 days. It sank slowly late in life, so its average is slightly faster than at the start.', ['decommission']),
    row('RM-PLANE', 'Orbit', 'Turn of the orbit plane', '° per day', 360 / 365.2422, planeTurnDegPerDay(),
      'EO-1 was kept in step with the Sun, which needs exactly one turn a year. The small gap is why real satellites trim their tilt.', ['eoportal']),
    row('RM-TILT', 'Orbit', 'Tilt change with no fuel, 2011 to 2013', '° per year', (to.inclinationDeg - from.inclinationDeg) / years, tilt,
      'The Sun’s pull slowly changes the orbit’s tilt. Real tracking shows it a little faster than the app’s formula, so allow extra propellant.', ['tracking']),
    row('RM-FALL', 'Orbit', 'Height lost to air drag, 2011 to 2026', 'km', fall(history.tracked), fall(history.app),
      'The app assumes the solar panels and the largest side of the body always face the wind. That is cautious: it asks for more propellant than a satellite like this needs.', ['tracking', 'solar']),
    row('RM-GSD', 'Camera', 'Size of one image pixel on the ground', 'm', 30, verification.performance.gsdM,
      'From the detector size, focal length and height.', ['camera', 'eoportal']),
    row('RM-SWATH', 'Camera', 'Width of the strip it images', 'km', 37, 2 * EARTH_RADIUS * footprintCentralAngleDeg(orbit.altitudeKm, payload.fovDeg) * Math.PI / 180,
      'From the 3° field of view and the height.', ['camera']),
    row('RM-DV', 'Propellant', 'Total ΔV', 'm/s', 85, propulsion.deltaVms,
      `From 22.3 kg of hydrazine and the middle of the thruster’s published range, ${ISP_S} s.`, ['eoportal', 'flight', 'thruster']),
    row('RM-BURN', 'Propellant', 'Fuel for the first 60-second burn', 'kg', 0.056, LAUNCH_MASS_KG * (1 - Math.exp(-firstBurn / (ISP_S * G0))),
      'The burn raised the orbit by about 400 m. Both figures are rounded, so this is a check of scale.', ['flight']),
    row('RM-BURNTIME', 'Propellant', 'Burn time to use 3.695 kg', 's', 4788, 3.695 / propulsion.massFlowKgs,
      'The app assumes full thrust all the time. The mission’s own plan was less than half that on average, so real burns can take far longer than the app says.', ['flight']),
    row('RM-FUELLIFE', 'Propellant', 'Years of orbit upkeep from the fuel', 'years', 10.2, fuelYears,
      'EO-1 used its fuel for upkeep until February 2011. This row led to a fix: the app used to leave out the fuel that keeps the orbit in step with the Sun, and said 76 years. It still leaves out reaching the first orbit and flying in formation.', ['history', 'decommission']),
    row('RM-POWER', 'Power', 'Solar panel output when new', 'W', 22.1 * 28, powerAnalysis(mission, payload, { ...spacecraft, solarDegradationPct: 0 }, orbit).sunlitGenerationW,
      'Published as 22.1 A, taken here at the 28 V bus voltage. The app allows for only 28% of losses, too few for panels that run hot and are not always square to the Sun. Allow extra panel area.', ['bus', 'eoportal']),
    row('RM-POWEREOL', 'Power', 'Solar panel output at end of life', 'W', 600, powerAnalysis(mission, payload, spacecraft, orbit).sunlitGenerationW,
      'This uses the app’s usual 15% wear, which is our assumption and not a published EO-1 figure.', ['eoportal']),
    row('RM-CONTACT', 'Data', 'Contact with one Alaska station', 'min per day', 585e9 / 105e6 / 60, contactMin,
      'Worked out from the paper’s 585 gigabits a day at 105 Mbps. Its table is headed gigabytes, but that would need over 12 hours of contact a day.', ['downlink'])
  ];

  return {
    rows,
    pointing: { allowedDeg: adcs.requiredPointingDeg, allowedM: adcs.allowedGroundErrorM, actualM: adcs.pointingGroundErrorM },
    checksPassed: verification.checks.filter(check => check.pass).map(check => check.id),
    checksFailed: verification.checks.filter(check => !check.pass).map(check => check.id)
  };
}
