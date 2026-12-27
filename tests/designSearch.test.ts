import { expect, test } from 'vitest';
import { DAY_S, findWindows, orbitTrack } from '../src/access';
import { missionContacts, missionGeometry, orbitFromAltitude, systemVerification, type Mission, type Payload, type Spacecraft } from '../src/engineering';
import type { MissionDesign } from '../src/missionFile';
import { localSolarHours, sunSynchronous } from '../src/missionOperations';
import { ecefToLla } from '../src/orbit';
import { opsDate } from '../src/access';
import { approaches, dailyRepeatAltitude, longestWaitDays, sunSynchronousInclination, timedOrbit } from '../src/designSearch/orbits';
import { cameraOptions, DEFAULT_OPTIONS, orbitOptions, searchDesigns, type SearchOptions, type SearchResult } from '../src/designSearch/search';

const mission: Mission = { name: 'AgriWatch-01', type: 'Earth Observation', target: 'India', revisitDays: 2, lifetimeYears: 2, minElevationDeg: 10, maxMassKg: 50, launchSite: 'Sriharikota, India' };
const payload: Payload = { name: 'Camera', massKg: 4.2, powerW: 18, dataRateMbps: 25, fovDeg: 12, resolutionM: 5, dutyCyclePct: 20, focalLengthMm: 550, detectorPitchUm: 5 };
const spacecraft: Spacecraft = {
  busWidthM: 0.1, busHeightM: 0.2, busDepthM: 0.1, dryMassKg: 8, panelAreaM2: 0.6, solarEfficiency: 0.25, batteryWh: 80, basePowerW: 12,
  txPowerW: 5, frequencyMHz: 437, bandwidthMHz: 2, txGainDb: 5, rxGainDb: 5, codingGainDb: 0, pointingLossDb: 0, downlinkMbps: 1, dataStorageGb: 8, thrustN: 0.5, ispS: 220, propellantKg: 2,
  inertiaX: 0.08, inertiaY: 0.09, inertiaZ: 0.1, pointingAccuracyDeg: 0.2, settlingTimeS: 5, thermalAreaM2: 1.2, absorptivity: 0.7, emissivity: 0.85,
  batteryEfficiencyPct: 90, batteryDoDPct: 80, solarDegradationPct: 15, solarLossPct: 28, dragAreaM2: 0, thermalHotFactor: 1.25, thermalColdFactor: 0.9
};
const base: MissionDesign = { mission, payload, spacecraft, orbit: orbitFromAltitude(550, 97.6), maneuver: { altitudeKm: 700, inclinationDeg: 97.6 } };
const india = { lat: 22.5, lon: 78.96 };
const RAD = Math.PI / 180;

function search(design: MissionDesign, options: Partial<SearchOptions> = {}): SearchResult {
  const steps = searchDesigns(design, { ...DEFAULT_OPTIONS, ...options });
  for (;;) { const step = steps.next(); if (step.done) return step.value; }
}
const verify = ({ mission, payload, spacecraft, orbit }: MissionDesign) => systemVerification(mission, payload, spacecraft, orbit);

test('the quick pass finder agrees with stepping through time', () => {
  const orbits = [base.orbit, orbitFromAltitude(700, 23), { ...orbitFromAltitude(600, 51.6, 0.02), raan: 80, argp: 120, nu: 40 }, orbitFromAltitude(500, 40)];
  for (const orbit of orbits) for (const limit of [0.5, 2, 6]) {
    const { position, step } = orbitTrack(orbit);
    const windows = findWindows(t => {
      const at = ecefToLla(position(t).ecef);
      return limit - Math.acos(Math.min(1, Math.sin(at.lat * RAD) * Math.sin(india.lat * RAD) + Math.cos(at.lat * RAD) * Math.cos(india.lat * RAD) * Math.cos((at.lon - india.lon) * RAD))) / RAD;
    }, 10 * DAY_S, step);
    const quick = approaches(orbit, india, 10, limit);
    expect(quick.length, `${orbit.i}° ${limit}°`).toBe(windows.length);
    quick.forEach((pass, k) => { expect(pass.t).toBeGreaterThan(windows[k].start - 2); expect(pass.t).toBeLessThan(windows[k].end + 2); });
  }
});

test('a timed orbit passes over the place at the hour asked for', () => {
  for (const inclination of [97.6, 23, 51.6]) {
    const [first] = approaches(timedOrbit(560, inclination, india, 10.5), india, 1, 0.1).filter(pass => Math.abs(localSolarHours(india.lon, opsDate(pass.t)) - 10.5) < 0.2);
    expect(first, `${inclination}°`).toBeDefined();
  }
});

test('the daily repeat orbit is Sun-synchronous and returns every day for two months', () => {
  const altitude = dailyRepeatAltitude(15, sunSynchronousInclination)!;
  // Textbook value for 15 orbits a day: about 560 to 567 km, depending on the force model.
  expect(altitude).toBeGreaterThan(555); expect(altitude).toBeLessThan(570);
  const orbit = timedOrbit(altitude, sunSynchronousInclination(altitude)!, india, 10.5);
  expect(sunSynchronous(orbit)).not.toBeNull();
  const passes = approaches(orbit, india, 60, 0.5);
  expect(longestWaitDays(passes, 0.5, 60, true)).toBeLessThan(1.01);
  expect(longestWaitDays([], 0.5, 60, false)).toBe(Infinity);
});

test('known passes give the same verification as working them out', () => {
  const known = { geometry: missionGeometry(mission, payload, base.orbit), contacts: missionContacts(mission, base.orbit) };
  expect(systemVerification(mission, payload, spacecraft, base.orbit, undefined, known)).toEqual(verify(base));
});

test('finds designs for the sample mission that pass every check, and Verification agrees', () => {
  const result = search(base);
  expect(result.base.passCount).toBe(verify(base).passCount);
  expect(result.passing).toBeGreaterThan(0);
  expect(result.passing).toBeLessThan(result.tried);
  expect(result.picks.length).toBeGreaterThan(1);
  for (const { candidate } of result.picks) {
    expect(verify(candidate.design).failCount).toBe(0);
    expect(candidate).toMatchObject({ holds: true, fuelLasts: true, passCount: 10 });
    expect(candidate.design.mission).toEqual(mission);
    expect(candidate.design.payload.resolutionM).toBe(payload.resolutionM);
  }
  const lightest = result.picks.find(pick => pick.reasons.includes('lightest'))!, sharpest = result.picks.find(pick => pick.reasons.includes('sharpest'))!;
  for (const { candidate } of result.picks) {
    expect(lightest.candidate.metrics.massKg).toBeLessThanOrEqual(candidate.metrics.massKg + 0.05);
    expect(sharpest.candidate.metrics.detailM).toBeLessThanOrEqual(candidate.metrics.detailM + 0.05);
  }
}, 60_000);

test('parts that may not change stay as they are', () => {
  const result = search(base, { orbit: false, power: false, radio: false });
  expect(result.orbits).toBe(1);
  for (const { candidate: { design } } of result.picks) {
    expect(design.orbit).toEqual(base.orbit);
    expect(design.spacecraft).toEqual(spacecraft);
  }
  expect(orbitOptions(base, { ...DEFAULT_OPTIONS, sunSynchronousOnly: true }).every(({ orbit }) => sunSynchronous(orbit))).toBe(true);
});

test('bigger parts cost mass', () => {
  const cameras = cameraOptions(base, 550, DEFAULT_OPTIONS), sharper = cameras.find(camera => camera.focalLengthMm === 825)!;
  expect(sharper.massKg).toBeCloseTo(4.2 * 1.5 ** 3, 1);
  expect(sharper.fovDeg).toBeLessThan(payload.fovDeg);
  expect(sharper.dataRateMbps).toBeCloseTo(25 * 1.5, 1);
  const [pick] = search(base, { orbit: false, camera: false, imagingTime: false, radio: false }).picks;
  const { batteryWh, panelAreaM2, dryMassKg } = pick.candidate.design.spacecraft;
  expect(Math.sign(dryMassKg - 8)).toBe(Math.sign((batteryWh - 80) / 120 + (panelAreaM2 - 0.6) * 4.86));
});
