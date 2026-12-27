import { gstime } from 'satellite.js';
import { describe, expect, it } from 'vitest';
import { driftedState, opsDate, orbitTrack, sampleOrbit, siteOnEllipsoid, elevationDeg, stateOverEarth, stationContacts, totalSeconds } from '../src/access';
import { greenwichMeanSiderealAngle } from '../src/daynight';
import { communicationsAnalysis, groundStation, missionGeometry, orbitFromAltitude, systemVerification } from '../src/engineering';
import { REFERENCE_MISSION as mission, REFERENCE_PAYLOAD as payload, REFERENCE_SPACECRAFT as spacecraft } from '../src/evaluation/benchmarks';
import { DEFAULT_OPTIONS, searchDesigns } from '../src/designSearch/search';
import { targetCoverage } from '../src/fleet/coverage';
import { computeAccess, LIFETIME_DEFAULTS, lifetimeBudget, STATION_PRESETS } from '../src/missionOperations';
import { disposalForecast } from '../src/reentry';
import { eciToEcef, EARTH_RADIUS, MU, propagateState, SIMULATION_EPOCH } from '../src/orbit';
import { Tracker } from '../src/orbitDetermination/observations';
import { evaluate, QUANTITIES } from '../src/uncertainty';
import { EARTH_RADIUS_KM, MU_EARTH_KM3_S2, type Vec3 } from '../src/orbitalLabDynamics';

/** The workspaces were built separately. These tests fail if two of them start giving different answers to the same question. */
describe('workspaces agree with each other', () => {
  const orbit = orbitFromAltitude(550, 97.6);
  const epoch = Date.parse(SIMULATION_EPOCH);

  it('uses one Earth and one rotation angle everywhere', () => {
    expect([MU_EARTH_KM3_S2, EARTH_RADIUS_KM]).toEqual([MU, EARTH_RADIUS]);
    for (const day of [0, 100.3, 400.7]) {
      const date = new Date(epoch + day * 86400_000), [c, s] = eciToEcef([1, 0, 0], date), turned = Math.atan2(-s, c);
      const apart = (other: number) => Math.abs(Math.sin((other - turned) / 2) * 2);
      expect(apart(greenwichMeanSiderealAngle(date))).toBeLessThan(1e-9);
      expect(apart(gstime(date))).toBeLessThan(1e-5);
    }
  });

  it.each(['Sriharikota, India', 'Bangalore', 'Chennai', 'Mumbai', 'Kourou'])('gives the same contacts in Engineering Analysis and Operations for a launch from %s', launchSite => {
    const link = communicationsAnalysis({ ...mission, launchSite }, payload, spacecraft, orbit);
    const station = STATION_PRESETS.find(item => item.name === link.groundStation)!;
    expect(station).toEqual(groundStation(launchSite));
    const { contacts } = computeAccess(mission, orbit, { days: 3, stations: [station], maxOffNadirDeg: 30 });
    expect(contacts.length / 3).toBeCloseTo(link.contactsPerDay, 9);
    expect(totalSeconds(contacts) / 60 / 3).toBeCloseTo(link.contactMinutesPerDay, 6);
  });

  it.each([[0, 0], [7, 0], [0, 4], [6.5, 3]])('uses the same radio link and propellant in Verification, Design Search and Result Confidence, with %s dB coding gain and %s dB pointing loss', (codingGainDb, pointingLossDb) => {
    const craft = { ...spacecraft, codingGainDb, pointingLossDb };
    const plain = communicationsAnalysis(mission, payload, spacecraft, orbit), checked = systemVerification(mission, payload, craft, orbit);
    const budget = lifetimeBudget(mission, payload, craft, orbit, LIFETIME_DEFAULTS);
    const shift = codingGainDb - spacecraft.codingGainDb - (pointingLossDb - spacecraft.pointingLossDb);
    expect(checked.comms.marginDb).toBeCloseTo(plain.marginDb + shift, 9);

    const { values } = evaluate({ mission, payload, spacecraft: craft, orbit }), value = (id: string) => values[QUANTITIES.findIndex(quantity => quantity.id === id)];
    expect(value('link')).toBe(checked.comms.marginDb);
    expect(value('years')).toBe(budget.supportedYears);

    const only = { ...DEFAULT_OPTIONS, orbit: false, camera: false, imagingTime: false, power: false };
    const steps = searchDesigns({ mission, payload, spacecraft: craft, orbit, maneuver: { altitudeKm: 700, inclinationDeg: 97.6 } }, only);
    let step = steps.next();
    while (!step.done) step = steps.next();
    const { base, picks } = step.value;
    expect(base.checks).toEqual(checked.checks.map(({ id, name, pass }) => ({ id, name, pass })));
    expect(base.metrics.propellantYears).toBe(budget.supportedYears);
    for (const { candidate } of picks) {
      expect(candidate.design.spacecraft).toMatchObject({ codingGainDb, pointingLossDb });
      expect(candidate.passCount).toBe(systemVerification(mission, candidate.design.payload, candidate.design.spacecraft, candidate.design.orbit).passCount);
    }
  });

  it.each([[28, 0], [14, 0], [28, 0.12], [40, 0.9]])('uses the same solar losses and drag area everywhere, with %s%% and %s m²', (solarLossPct, dragAreaM2) => {
    const craft = { ...spacecraft, solarLossPct, dragAreaM2 }, design = { mission, payload, spacecraft: craft, orbit, maneuver: { altitudeKm: 700, inclinationDeg: 97.6 } };
    const budget = lifetimeBudget(mission, payload, craft, orbit, LIFETIME_DEFAULTS), power = systemVerification(mission, payload, craft, orbit).power;
    const { values } = evaluate(design), value = (id: string) => values[QUANTITIES.findIndex(quantity => quantity.id === id)];
    expect(value('years')).toBe(budget.supportedYears);
    expect(value('power')).toBe(power.marginW);
    if (dragAreaM2) expect([budget.dragAreaM2, disposalForecast(mission, payload, craft, orbit, 200)!.areaM2]).toEqual([dragAreaM2, dragAreaM2]);
    const steps = searchDesigns(design, { ...DEFAULT_OPTIONS, orbit: false, camera: false, imagingTime: false, radio: false });
    let step = steps.next();
    while (!step.done) step = steps.next();
    const { base, picks } = step.value;
    expect([base.metrics.propellantYears, base.metrics.sparePowerW]).toEqual([budget.supportedYears, power.marginW]);
    for (const { candidate: { design: { spacecraft: found } } } of picks) {
      expect(found.solarLossPct).toBe(solarLossPct);
      expect(found.dragAreaM2).toBeCloseTo(dragAreaM2 && Math.max(0.001, dragAreaM2 + 2 / Math.PI * (found.panelAreaM2 - craft.panelAreaM2)), 3);
    }
  });

  it('puts the satellite on the Simulation map where the pass times say it is', () => {
    const tilted = { ...orbit, e: 0.01 }, station = STATION_PRESETS[0], mask = 10, contacts = stationContacts(tilted, station, mask, 3 * 86400);
    expect(contacts.length).toBeGreaterThan(3);
    for (const { start, end } of contacts.filter(c => c.start > 0 && c.end < 3 * 86400)) for (const t of [start, end]) {
      const { r } = stateOverEarth(tilted, t);
      expect(elevationDeg(siteOnEllipsoid(station.lat, station.lon), eciToEcef(r, opsDate(t)))).toBeCloseTo(mask, 1);
    }
    // The path that is drawn and the marker that moves along it are the same orbit.
    const path = sampleOrbit(tilted, 6000, 20);
    expect(path).toHaveLength(301);
    expect(path[300]).toEqual(stateOverEarth(tilted, 6000));
  });

  it('gives a one-satellite fleet the same contact time and target passes as the mission pages', () => {
    const circular = { ...orbit, e: 0 }, station = STATION_PRESETS[0];
    const design = { kind: 'delta' as const, total: 1, planes: 1, phasing: 0, inclinationDeg: 97.6, altitudeKm: 550 };
    const { contacts } = computeAccess(mission, circular, { days: 1, stations: [station], maxOffNadirDeg: 30 });
    const antenna = targetCoverage(design, { mode: 'antenna', minElevationDeg: 10, fovDeg: 12 }, station, 86400);
    expect(antenna.passes).toBe(contacts.length);
    // Both include the slow J2 drift of the orbit. The fleet study counts time in steps.
    expect(antenna.coveredFraction * 86400 / totalSeconds(contacts)).toBeCloseTo(1, 1);

    const wide = { ...payload, fovDeg: 90 };
    const target = missionGeometry({ ...mission, target: '60, 20' }, wide, circular);
    const camera = targetCoverage(design, { mode: 'camera', minElevationDeg: 10, fovDeg: 90 }, { lat: 60, lon: 20 }, 2 * 86400);
    expect(target.accessCount).toBeGreaterThan(2);
    expect(Math.abs(camera.passes - target.accessCount)).toBeLessThanOrEqual(1);
  });

  it('places stations the same way in Orbit Determination', () => {
    const station = STATION_PRESETS[0], t = 40_000;
    const tracker = new Tracker(epoch, [{ name: station.name, latDeg: station.lat, lonDeg: station.lon, altM: 0 }]);
    const state = driftedState(orbit, t);
    const measured = tracker.measure({ positionKm: state.r as Vec3, velocityKmS: state.v as Vec3 }, station.name, t);
    expect(measured.elevation).toBeCloseTo(elevationDeg(siteOnEllipsoid(station.lat, station.lon), orbitTrack(orbit).position(t).ecef), 2);
  });
});

describe('target passes and contacts', () => {
  it('finds a pass far shorter than the time between samples', () => {
    const orbit = orbitFromAltitude(550, 97.6), t = 5_000.123;
    const [x, y, z] = eciToEcef(propagateState(orbit, t).r, new Date(Date.parse(SIMULATION_EPOCH) + t * 1000));
    // Geodetic latitude of the point below the satellite, close enough for a 0.5 degree field of view.
    const lat = Math.atan2(z, Math.hypot(x, y) * (1 - 0.00669437999014 * EARTH_RADIUS / (EARTH_RADIUS + 550))) * 180 / Math.PI;
    const target = `${lat.toFixed(5)}, ${(Math.atan2(y, x) * 180 / Math.PI).toFixed(5)}`;
    const geometry = missionGeometry({ ...mission, target }, { ...payload, fovDeg: 0.5 }, orbit);
    expect(geometry.accessCount).toBeGreaterThanOrEqual(1);
    expect(geometry.accessSeconds).toBeLessThan(2);
  });

  it('treats a target that never leaves view as covered, not as a single unconfirmed pass', () => {
    const geostationary = { ...orbitFromAltitude(35786, 0, 0), nu: 180 };
    const targets = Array.from({ length: 36 }, (_, k) => missionGeometry({ ...mission, target: `0, ${k * 10 - 175}` }, { ...payload, fovDeg: 17 }, geostationary));
    const always = targets.filter(item => item.accessFraction === 1);
    expect(always.length).toBeGreaterThan(5);
    for (const item of always) expect(item).toMatchObject({ revisitDays: 0, revisitStatus: 'MEASURED', passesWithinRequirement: true });
  });

  it('reports no contact when the station is never in view', () => {
    const link = communicationsAnalysis(mission, payload, spacecraft, orbitFromAltitude(35786, 0));
    expect(link).toMatchObject({ contactsPerDay: 0, capacityGb: 0, pass: false });
  });

  it('keeps an impossible orbit cheap and finite in the checks that do not need it', () => {
    const started = performance.now();
    const result = systemVerification(mission, payload, spacecraft, { ...orbitFromAltitude(550, 97.6), a: 1, altitudeKm: -6377 });
    expect(result.checks[0].pass).toBe(false);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
