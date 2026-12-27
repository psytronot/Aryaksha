import { DAY_S, stationContacts, stationMaskDeg, totalSeconds } from '../access';
import { orbitFromAltitude, powerAnalysis } from '../engineering';
import type { MissionDesign } from '../missionFile';
import { EARTH_RADIUS } from '../orbit';
import { decay, reentryWindow, tumblingAreaM2 } from '../reentry';
import { compareRow, type Comparison } from './comparison';

/**
 * The CubeSat MinXSS-1 (2016 to 2017), rebuilt from published figures and run through the app's own functions. It was
 * picked because it is small, like the app's sample mission: 3.5 kg, no thrusters, dropped off by the space station.
 * Nothing in the app is tuned to it. docs/THIRD_MISSION_MINXSS.md explains every figure.
 */

export const MINXSS_SOURCES = {
  design: { label: 'Mason and others, MinXSS design, 2015', url: 'https://arxiv.org/pdf/1508.05354' },
  flight: { label: 'Mason and others, MinXSS-1 in flight, 2017', url: 'https://arxiv.org/pdf/1706.06967' },
  end: { label: 'University of Colorado, MinXSS-1 deorbited, 2017', url: 'https://lasp.colorado.edu/minxss/2017/05/08/minxss-1-deorbited/' },
  solar: { label: 'CelesTrak space weather data', url: 'https://celestrak.org/SpaceData/' }
} as const;
export type MinxssSourceId = keyof typeof MINXSS_SOURCES;

const MASS_KG = 3.5112, DEPLOYED_KM = 411, INCLINATION_DEG = 51.65;
const DEPLOYED = Date.UTC(2016, 4, 16);
/** The last radio contact. It was at 174 km and burned up within hours. */
const LAST_CONTACT = Date.parse('2017-05-06T02:37:26Z');
/** The published most its 19 cells could make, 23.41 W, is sunlight × 30% × this area. */
const CELL_AREA_M2 = 23.41 / (1361 * 0.3);
const X123_W = 2.78, X123_KG = 0.324;
/** Average use in flight while doing science. */
const LOAD_W = 8.01;

export const MINXSS: MissionDesign = {
  mission: { name: 'MinXSS-1 (rebuilt)', type: 'Science', target: '40.01, -105.24', revisitDays: 1, lifetimeYears: 0.5, minElevationDeg: 10, maxMassKg: 4.8, launchSite: 'Cape Canaveral, USA' },
  // An X-ray sensor that looks at the Sun, so these camera numbers only fill the form.
  payload: { name: 'X123 X-ray sensor', massKg: X123_KG, powerW: X123_W, dataRateMbps: 0.0001, fovDeg: 8, resolutionM: 1000, dutyCyclePct: 100, focalLengthMm: 100, detectorPitchUm: 100 },
  spacecraft: {
    busWidthM: 0.1, busHeightM: 0.3405, busDepthM: 0.1, dryMassKg: MASS_KG - X123_KG, panelAreaM2: CELL_AREA_M2, solarEfficiency: 0.3,
    batteryWh: 4 * 7.4, basePowerW: LOAD_W - X123_W, txPowerW: 0, frequencyMHz: 437.345, bandwidthMHz: 0.015, txGainDb: 0, rxGainDb: 17, codingGainDb: 0, pointingLossDb: 0, downlinkMbps: 0.0096, dataStorageGb: 4,
    thrustN: 0, ispS: 0, propellantKg: 0, inertiaX: 0.04, inertiaY: 0.04, inertiaZ: 0.01, pointingAccuracyDeg: 0.0117, settlingTimeS: 60,
    thermalAreaM2: 0.2, absorptivity: 0.5, emissivity: 0.8, batteryEfficiencyPct: 90, batteryDoDPct: 60, solarDegradationPct: 0, solarLossPct: 28, dragAreaM2: 0, thermalHotFactor: 1.25, thermalColdFactor: 0.9
  },
  orbit: orbitFromAltitude(DEPLOYED_KM, INCLINATION_DEG, 0.0005),
  maneuver: { altitudeKm: DEPLOYED_KM, inclinationDeg: INCLINATION_DEG }
};
export const MINXSS_ASSUMED = 'the outer size (a standard three-unit CubeSat, because the papers give no measured size), the battery’s 7.4 V, turning inertia, settling time and all thermal values';

const fallInput = (areaM2: number) => ({ a: EARTH_RADIUS + DEPLOYED_KM, e: 0.0005, i: INCLINATION_DEG, start: new Date(DEPLOYED), massKg: MASS_KG, areaM2 });
const daysUp = (end: number) => (end - DEPLOYED) / (DAY_S * 1000);

/** The most that 9,600 bits a second can bring down over Boulder in a day, averaged over ten days. */
export function contactDataKbPerDay() {
  const days = 10, contacts = stationContacts(MINXSS.orbit, { lat: 40.01, lon: -105.24 }, stationMaskDeg(MINXSS.mission.minElevationDeg), days * DAY_S);
  return totalSeconds(contacts) / days * MINXSS.spacecraft.downlinkMbps * 1e6 / 8 / 1000;
}

export function compareMinxss() {
  const { mission, payload, spacecraft, orbit } = MINXSS, power = powerAnalysis(mission, payload, spacecraft, orbit);
  const areaM2 = tumblingAreaM2(spacecraft), fall = reentryWindow(fallInput(areaM2));
  const rows: Comparison<MinxssSourceId>[] = [
    compareRow('MX-PERIOD', 'Orbit', 'Time for one orbit', 'min', 93, power.periodMin, 'At 411 km, where the space station let it go.', ['design', 'flight']),
    compareRow('MX-SHADOW', 'Orbit', 'Longest time in shadow', 'min', 38, power.eclipseMin, 'With the Sun in the plane of the orbit. The team used 38 minutes for its ground test, so it is a test setting and was not measured in flight.', ['design']),
    compareRow('MX-DESIGN', 'Power', 'Solar panel output the team designed for', 'W', 22, power.sunlitGenerationW,
      'At the end of its life, facing the Sun. The app takes off 28% for heat, angle and wiring. The team’s figure takes off only 6% from the most the cells can make.', ['design', 'flight']),
    compareRow('MX-SUNLIT', 'Power', 'Mean solar power in sunlight, whole mission', 'W', 10.81, power.sunlitGenerationW,
      'MinXSS-1 took from its panels only what the battery and electronics could use. The app gives the most the panels can make.', ['flight']),
    compareRow('MX-AVERAGE', 'Power', 'Solar power averaged over a day of science', 'W', 8.91, power.generationW, 'Shadow included. The app gives the most the panels can make, so it should come out higher.', ['flight']),
    compareRow('MX-FALL', 'Air drag', 'Days from release to its last contact, just before burning up', 'days', daysUp(LAST_CONTACT), daysUp(fall.likely.reentry!.getTime()),
      'Released at 411 km on 16 May 2016 and last heard at 174 km on 6 May 2017. The app used only the size, the mass and the measured Sun.', ['flight', 'end', 'design', 'solar'], 0)
  ];
  return { rows, areaM2, fall };
}

/** The area that would give the real date. This is a diagnosis: no result above uses it. */
export function minxssAreaThatFits() {
  let low = 0.01, high = 0.3;
  for (let k = 0; k < 16; k++) { const middle = (low + high) / 2; if (decay(fallInput(middle)).reentry!.getTime() < LAST_CONTACT) high = middle; else low = middle; }
  return (low + high) / 2;
}
