import { DAY_S, stationContacts, totalSeconds } from '../access';
import {
  adcsAnalysis, footprintCentralAngleDeg, G0, maneuverDeltaV, orbitFromAltitude, powerAnalysis, propulsionAnalysis, systemVerification
} from '../engineering';
import type { MissionDesign } from '../missionFile';
import { LIFETIME_DEFAULTS, lifetimeBudget, raanForAscendingHour, STATION_PRESETS, sunSynchronous, thrusterTimeS } from '../missionOperations';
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
  tank: { label: 'Northrop Grumman tank list (80225-1)', url: 'https://www.northropgrumman.com/what-we-do/space/mission-enabling-products/diaphragm-tanks-data-sheets-sorted-by-part-number' },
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
/** Propellant used to reach the working orbit beside Landsat 7. */
const ARRIVAL_FUEL_KG = 3.4;
/** The tank holds 30.6 litres in all. Hydrazine at 20 °C weighs 1.008 kg a litre, and the rest is pressurising gas. */
const TANK_L = 30.6, PRESSURE_RATIO = TANK_L / (TANK_L - FUEL_KG / 1.008);
/** Two of the four thrusters were on "about 50% of the time", the other two "almost all of the time". */
const THRUSTER_ON_PCT = 75;
/** The seven planned burns that reached the working orbit: seconds, kg. */
export const BURNS: [number, number][] = [[60, 0.056], [659.012, 0.589], [983.272, 0.817], [1082.443, 0.833], [802.209, 0.58], [773.638, 0.534], [428.011, 0.286]];
const ALTITUDE_KM = 705, INCLINATION_DEG = 98.2;
/** It crossed the equator at 10:15 going south, so at 22:15 going north. */
const ASCENDING_HOUR = 22.25;

export const EO1: MissionDesign = {
  mission: { name: 'EO-1 (rebuilt)', type: 'Earth Observation', target: '43.55, -96.72', revisitDays: 16, lifetimeYears: 1.5, minElevationDeg: 5, maxMassKg: 588, launchSite: 'Vandenberg, USA' },
  payload: { name: 'Advanced Land Imager', massKg: PAYLOAD_KG, powerW: 100, dataRateMbps: 300, fovDeg: 3, resolutionM: 30, dutyCyclePct: 2, focalLengthMm: 937.5, detectorPitchUm: 39.6 },
  spacecraft: {
    busWidthM: 1.4, busHeightM: 2, busDepthM: 1.4, dryMassKg: LAUNCH_MASS_KG - PAYLOAD_KG - FUEL_KG, panelAreaM2: 5.405, solarEfficiency: 0.15,
    batteryWh: 1400, basePowerW: 327.5, txPowerW: 5, frequencyMHz: 8225, bandwidthMHz: 105, txGainDb: 15, rxGainDb: 57, codingGainDb: 0, pointingLossDb: 0, downlinkMbps: 105, dataStorageGb: 6,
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
  ['Re-entry date', 'It is still in orbit. NASA expects re-entry around 2056. The app says around 2080, with a range of 2058 to 2114, so the two disagree and nobody knows yet which is closer.']
];

/** Mean distance from Earth's centre and inclination, worked out from public tracking data after the fuel ran out. */
export const TRACKED: { date: string; semiMajorKm: number; inclinationDeg: number }[] = ([
  ['2011-03-01', 7064.218, 98.1372], ['2012-01-15', 7063.264, 98.0987], ['2013-05-08', 7061.841, 98.0336], ['2014-09-01', 7059.899, 97.9722],
  ['2015-09-08', 7058.142, 97.9229], ['2017-03-12', 7057.244, 97.8493], ['2020-02-15', 7056.743, 97.8202], ['2026-08-03', 7041.579, 98.1202], ['2026-12-25', 7041.1, 98.1454]
] as const).map(([date, semiMajorKm, inclinationDeg]) => ({ date, semiMajorKm, inclinationDeg }));

export type HeightPoint = { time: number; heightKm: number };
export type HeightHistory = { tracked: HeightPoint[]; app: HeightPoint[] };

const time = (date: string) => Date.parse(`${date}T00:00:00Z`);
const NO_EXTRAS = { ...LIFETIME_DEFAULTS, avoidanceMsPerYear: 0, reservePct: 0 };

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

export function compareRealMission(history = heightHistory()): { rows: Comparison[]; pointing: { allowedDeg: number; actualM: number; steadinessDegPerS: number }; checksPassed: string[]; checksFailed: string[] } {
  const { mission, payload, spacecraft, orbit } = EO1;
  const propulsion = propulsionAnalysis(spacecraft, payload.massKg), adcs = adcsAnalysis(spacecraft, payload, orbit);
  const verification = systemVerification(mission, payload, spacecraft, orbit);
  const firstBurn = maneuverDeltaV(orbit, orbit.altitudeKm + 0.4, orbit.i).totalDvMs;
  const perigeeKm = orbit.a * (1 - orbit.e) - EARTH_RADIUS;
  // EO-1 spent the rest of its fuel on upkeep, so nothing is set aside for collisions, disposal or reserve.
  const arrivalMs = ISP_S * G0 * Math.log(LAUNCH_MASS_KG / (LAUNCH_MASS_KG - ARRIVAL_FUEL_KG));
  const fuelYears = lifetimeBudget(mission, payload, spacecraft, orbit, { ...NO_EXTRAS, arrivalMs, disposalPerigeeKm: perigeeKm, holdLocalTime: true }).supportedYears;
  const burnS = (kg: number) => thrusterTimeS(spacecraft, kg, { pressureRatio: PRESSURE_RATIO, thrusterOnPct: THRUSTER_ON_PCT });
  const burned = BURNS.reduce((sum, [, kg]) => sum + kg, 0), lastKg = BURNS[BURNS.length - 1][1], flow = ([seconds, kg]: [number, number]) => kg / seconds;
  const flowDrop = { published: (flow(BURNS[BURNS.length - 1]) / flow(BURNS[0]) - 1) * 100, app: (flow([burnS(burned) - burnS(burned - lastKg), lastKg]) / flow([burnS(BURNS[0][1]), BURNS[0][1]]) - 1) * 100 };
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
      'The Sun’s pull slowly changes the orbit’s tilt. The app used to leave out the tide the Sun raises in the solid Earth, and was 12% low.', ['tracking']),
    row('RM-FALL', 'Orbit', 'Height lost to air drag, 2011 to 2026', 'km', fall(history.tracked), fall(history.app),
      'The app used to hold the solar panels flat to the wind all the time, and gave 59% too much. Panels that follow the Sun turn through the wind, so it now uses their average area. Part of this close match is luck: air density alone is uncertain by more than 4%.', ['tracking', 'solar']),
    row('RM-GSD', 'Camera', 'Size of one image pixel on the ground', 'm', 30, verification.performance.gsdM,
      'From the detector size, focal length and height.', ['camera', 'eoportal']),
    row('RM-SWATH', 'Camera', 'Width of the strip it images', 'km', 37, 2 * EARTH_RADIUS * footprintCentralAngleDeg(orbit.altitudeKm, payload.fovDeg) * Math.PI / 180,
      'From the 3° field of view and the height.', ['camera']),
    row('RM-DV', 'Propellant', 'Total ΔV', 'm/s', 85, propulsion.deltaVms,
      `From 22.3 kg of hydrazine and the middle of the thruster’s published range, ${ISP_S} s.`, ['eoportal', 'flight', 'thruster']),
    row('RM-BURN', 'Propellant', 'Fuel for the first 60-second burn', 'kg', 0.056, LAUNCH_MASS_KG * (1 - Math.exp(-firstBurn / (ISP_S * G0))),
      'The burn raised the orbit by about 400 m. Both figures are rounded, so this is a check of scale.', ['flight']),
    row('RM-FLOW', 'Propellant', 'Change in fuel flow, first burn to seventh', '%', flowDrop.published, flowDrop.app,
      'The gas that pushes the fuel out weakens as the tank empties. The app gets this from the size of the tank and the fuel in it.', ['flight', 'tank']),
    row('RM-BURNTIME', 'Propellant', 'Burn time to use 3.695 kg', 's', BURNS.reduce((sum, [seconds]) => sum + seconds, 0), burnS(burned),
      'The app now counts the falling tank pressure and the time thrusters are switched off to steer. That closed less than half of the gap. The rest fits thrusters giving about 0.65 N with a full tank, not the 1 N in their name. The real figure is not published, so we did not guess it. Enter measured thrust, not the thruster’s name.', ['flight', 'tank', 'eoportal']),
    row('RM-FUELLIFE', 'Propellant', 'Years of orbit upkeep from the fuel', 'years', 10.2, fuelYears,
      'EO-1 used its fuel until February 2011. The app first said 76 years, because it left out keeping the orbit in step with the Sun, and then 14. It now also counts the Sun’s tide and the 3.4 kg spent reaching the working orbit. Flying in formation with Landsat 7 is still left out.', ['history', 'decommission', 'flight']),
    row('RM-POWER', 'Power', 'Solar panel output when new', 'W', 22.1 * 28, powerAnalysis(mission, payload, { ...spacecraft, solarDegradationPct: 0 }, orbit).sunlitGenerationW,
      'Not fixed, because the published figure is not exact enough. The report gives 22.1 A but no voltage, and we assume 28 V. The battery ran between 24 and 34 V and early readings reached 24 A, so the truth lies between about 530 and 820 W. EO-1 also joined its panels straight to the battery, which cannot draw their full power. The app gives the most the panels could make, so allow extra area.', ['bus', 'eoportal']),
    row('RM-POWEREOL', 'Power', 'Solar panel output at end of life', 'W', 600, powerAnalysis(mission, payload, spacecraft, orbit).sunlitGenerationW,
      'This uses the app’s usual 15% wear, which is our assumption and not a published EO-1 figure.', ['eoportal']),
    row('RM-CONTACT', 'Data', 'Contact with one Alaska station', 'min per day', 585e9 / 105e6 / 60, contactMin,
      'Worked out from the paper’s 585 gigabits a day at 105 Mbps. Its table is headed gigabytes, but that would need over 12 hours of contact a day.', ['downlink'])
  ];

  return {
    rows,
    pointing: { allowedDeg: adcs.requiredPointingDeg, actualM: adcs.pointingGroundErrorM, steadinessDegPerS: adcs.steadinessDegPerS },
    checksPassed: verification.checks.filter(check => check.pass).map(check => check.id),
    checksFailed: verification.checks.filter(check => !check.pass).map(check => check.id)
  };
}
