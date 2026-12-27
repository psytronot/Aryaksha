import { describe, expect, it } from 'vitest';
import { EARTH_RADIUS, MU } from '../src/orbit';
import { orbitFromAltitude, type Mission, type Payload, type Spacecraft } from '../src/engineering';
import { elevationDeg, findWindows, siteOnEllipsoid } from '../src/access';
import {
  LIFETIME_DEFAULTS, STATION_PRESETS, assessPlan, computeAccess, lifetimeBudget, lifetimeInputError, thrusterTimeS, offNadirDeg, opsInputError, planCsv, planOperations,
  resourceAt, simulateResources, subtractWindows, suggestRaan, type Access, type OpsSettings, type ResourceModel
} from '../src/missionOperations';

const mission: Mission = { name: 'AgriWatch-01', type: 'Earth Observation', target: 'India', revisitDays: 2, lifetimeYears: 2, minElevationDeg: 10, maxMassKg: 50, launchSite: 'Sriharikota, India' };
const payload: Payload = { name: 'Camera', massKg: 4.2, powerW: 18, dataRateMbps: 25, fovDeg: 12, resolutionM: 5, dutyCyclePct: 20, focalLengthMm: 550, detectorPitchUm: 5 };
const spacecraft: Spacecraft = {
  busWidthM: 0.1, busHeightM: 0.2, busDepthM: 0.1, dryMassKg: 8, panelAreaM2: 0.6, solarEfficiency: 0.25, batteryWh: 80, basePowerW: 12, txPowerW: 5,
  frequencyMHz: 437, bandwidthMHz: 2, txGainDb: 5, rxGainDb: 5, codingGainDb: 0, pointingLossDb: 0, downlinkMbps: 1, dataStorageGb: 8, thrustN: 0.5, ispS: 220, propellantKg: 2,
  inertiaX: 0.08, inertiaY: 0.09, inertiaZ: 0.1, pointingAccuracyDeg: 0.2, settlingTimeS: 5, thermalAreaM2: 1.2, absorptivity: 0.7, emissivity: 0.85,
  batteryEfficiencyPct: 90, batteryDoDPct: 80, solarDegradationPct: 15, solarLossPct: 28, dragAreaM2: 0, thermalHotFactor: 1.25, thermalColdFactor: 0.9
};
const settings: OpsSettings = { days: 3, stations: [STATION_PRESETS[0]], captureMode: 'target', maxOffNadirDeg: 30, daylightOnly: true, priority: 'image', contactSetupS: 60, maxContactGapH: 12 };
const sample = orbitFromAltitude(550, 97.6);
const daylit = { ...sample, raan: 80 };

const window = (start: number, end: number) => ({ start, end });
const contact = (start: number, end: number, station = 'A') => ({ start, end, station, maxElevationDeg: 45 });
const pass = (start: number, end: number, sunElevationDeg = 40) => ({ start, end, sunElevationDeg, localSolarHours: 10.5 });
const access = (extra: Partial<Access>): Access => ({ durationS: 86400, periodS: 5730, eclipses: [], contacts: [], opportunities: [], targetKnown: true, ...extra });
const plan = (a: Access, change: Partial<OpsSettings> = {}, craft: Partial<Spacecraft> = {}, load: Partial<Payload> = {}) =>
  planOperations(a, mission, { ...payload, ...load }, { ...spacecraft, ...craft }, sample, { ...settings, ...change });

describe('viewing geometry', () => {
  it('puts a satellite straight above a site at 90 degrees elevation', () => {
    const site = siteOnEllipsoid(35, 60);
    const above = site.position.map((value, i) => value + 550 * site.up[i]);
    expect(elevationDeg(site, above)).toBeCloseTo(90, 5);
  });

  it('matches the spherical relation between tilt, elevation and Earth angle', () => {
    const site = siteOnEllipsoid(0, 0), radius = EARTH_RADIUS + 550, angle = 5 * Math.PI / 180;
    const satellite = [radius * Math.cos(angle), radius * Math.sin(angle), 0];
    // On the equator the triangle is spherical: tilt + elevation + Earth angle = 90 degrees.
    expect(offNadirDeg(site, satellite) + elevationDeg(site, satellite) + 5).toBeCloseTo(90, 9);
  });

  it('bisects window edges and finds a window that lies between two samples', () => {
    const windows = findWindows(t => 3 - Math.abs(t - 505), 1000, 20);
    expect(windows).toHaveLength(1);
    expect(windows[0].start).toBeCloseTo(502, 0);
    expect(windows[0].end).toBeCloseTo(508, 0);
    expect(findWindows(() => 1, 1000, 20)).toEqual([window(0, 1000)]);
    expect(findWindows(() => -1, 1000, 20)).toEqual([]);
  });

  it('gives the longest eclipse the cylindrical-shadow value when the Sun lies in the orbit plane', () => {
    // On 1 January the Sun is near RA 281 degrees, 23 degrees south: this plane contains it.
    const { eclipses, periodS } = computeAccess(mission, { ...orbitFromAltitude(550, 90), raan: 281.5 }, { days: 1, stations: [], maxOffNadirDeg: 30 });
    const expected = periodS * Math.asin(EARTH_RADIUS / (EARTH_RADIUS + 550)) / Math.PI;
    const full = eclipses.filter(e => e.start > 0 && e.end < 86400).map(e => e.end - e.start);
    expect(full.length).toBeGreaterThan(12);
    for (const length of full) expect(Math.abs(length - expected)).toBeLessThan(15);
  });

  it('keeps every contact inside the overhead-pass limit for the orbit', () => {
    const { contacts, periodS } = computeAccess(mission, sample, settings);
    const r = EARTH_RADIUS + 550, el = 10 * Math.PI / 180;
    const halfAngle = Math.acos(EARTH_RADIUS / r * Math.cos(el)) - el;
    const longest = 2 * halfAngle / (2 * Math.PI) * periodS;
    expect(contacts.length).toBeGreaterThan(6);
    for (const c of contacts) {
      expect(c.end - c.start).toBeLessThan(longest * 1.08);
      expect(c.maxElevationDeg).toBeGreaterThanOrEqual(10 - 1e-3);
    }
  });

  it('sees a station near the pole on every orbit and an unknown target on none', () => {
    const result = computeAccess({ ...mission, target: 'Atlantis' }, sample, { ...settings, days: 1, stations: [{ id: 'custom', name: 'Near the pole', lat: 89, lon: 0 }] });
    expect(result.contacts.length).toBeGreaterThanOrEqual(15);
    expect(result.targetKnown).toBe(false);
    expect(result.opportunities).toEqual([]);
  });
});

describe('battery and recorder', () => {
  const model: ResourceModel = { durationS: 7200, batteryWh: 100, storageGb: 10, generationW: 50, chargeEfficiency: 0.9, baseW: 20, payloadW: 10, txW: 5, imageGbPerS: 0.01, downlinkGbPerS: 0.004 };

  it('discharges at the load and recharges at the charging efficiency', () => {
    const points = simulateResources(model, [window(0, 3600)], [], []);
    expect(resourceAt(points, 3600).batteryWh).toBeCloseTo(80, 9);
    // 30 W spare at 90% puts back 27 Wh in an hour, so 20 Wh takes 2,666.7 s and then it stays full.
    expect(resourceAt(points, 3600 + 1800).batteryWh).toBeCloseTo(93.5, 9);
    expect(points[points.length - 1].batteryWh).toBe(100);
  });

  it('reports the energy it could not supply once the battery is empty', () => {
    const points = simulateResources({ ...model, batteryWh: 10 }, [window(0, 3600)], [], []);
    expect(resourceAt(points, 1800).batteryWh).toBeCloseTo(0, 9);
    expect(resourceAt(points, 3600).unmetWh).toBeCloseTo(10, 9);
  });

  it('loses what does not fit and never sends more than it holds', () => {
    const points = simulateResources(model, [], [window(0, 1500)], [window(2000, 7000)]);
    const end = points[points.length - 1];
    expect(end.recordedGb).toBeCloseTo(10, 9);
    expect(end.lostGb).toBeCloseTo(5, 9);
    expect(end.deliveredGb).toBeCloseTo(10, 9);
    expect(end.storageGb).toBeCloseTo(0, 9);
    for (const p of points) expect(p.recordedGb - p.deliveredGb).toBeCloseTo(p.storageGb, 9);
  });

  it('passes data straight through while imaging and sending at once', () => {
    const fast = simulateResources({ ...model, downlinkGbPerS: 0.02 }, [], [window(0, 100)], [window(0, 100)]);
    expect(fast[fast.length - 1].deliveredGb).toBeCloseTo(1, 9);
    expect(Math.max(...fast.map(p => p.storageGb))).toBeCloseTo(0, 9);
  });
});

describe('activity plan', () => {
  it('cuts windows and drops short pieces', () => {
    expect(subtractWindows([window(0, 100)], [window(40, 60), window(97, 200)], 5)).toEqual([window(0, 40), window(60, 97)]);
    expect(subtractWindows([window(0, 100)], [window(0, 100)])).toEqual([]);
  });

  it('skips dark passes only when daylight is required', () => {
    const a = access({ opportunities: [pass(1000, 1060, -20), pass(9000, 9060)] });
    expect(plan(a).images.map(i => i.reason)).toEqual(['dark', undefined]);
    expect(plan(a, { daylightOnly: false }).images.every(i => i.status === 'planned')).toBe(true);
  });

  it('applies the chosen priority when a contact and a target pass overlap', () => {
    const a = access({ contacts: [contact(1000, 1500)], opportunities: [pass(1200, 1300)] });
    expect(plan(a).contactSeconds).toBeCloseTo(440 - 110, 6);
    const downlink = plan(a, { priority: 'downlink' });
    expect(downlink.contactSeconds).toBeCloseTo(440, 6);
    expect(downlink.images[0].reason).toBe('contact');
    const both = plan(a, { priority: 'both' });
    expect(both.contactSeconds).toBeCloseTo(440, 6);
    expect(both.images[0].status).toBe('planned');
  });

  it('uses one station at a time', () => {
    const result = plan(access({ contacts: [contact(1000, 1500), contact(1200, 1400, 'B'), contact(1300, 1800, 'C')] }));
    expect(result.contacts.map(c => Math.round(c.usableS))).toEqual([440, 0, 240]);
  });

  it('refuses an image that would take the battery below its reserve, then continues', () => {
    // 12 W base load in a 5.5 h eclipse uses 66 of 80 Wh, below the 16 Wh reserve.
    const result = plan(access({ eclipses: [window(0, 19800)], opportunities: [pass(3600, 3660), pass(19600, 19660), pass(60000, 60060)] }));
    expect(result.images.map(i => i.reason)).toEqual([undefined, 'battery', undefined]);
    expect(result.lowestBatteryPct).toBeLessThan(20);
    expect(assessPlan(result, mission, settings, null).find(c => c.id === 'OPS-BATTERY')!.pass).toBe(false);
  });

  it('refuses an image when the recorder is full and counts what is missed', () => {
    const result = plan(access({ opportunities: [pass(1000, 1100), pass(9000, 9100)] }), {}, { dataStorageGb: 0.2 });
    expect(result.images.map(i => i.reason)).toEqual([undefined, 'recorder']);
    expect(result.lostGb).toBeCloseTo(0.1125, 6);
    expect(result.demandGb).toBeCloseTo(0.625, 6);
  });

  it('reports when each image reaches the ground, first in first out', () => {
    // 100 s at 25 Mbps is 2,500 Mb: at 10 Mbps it needs 250 s of link.
    const result = plan(access({ contacts: [contact(2000, 2160), contact(8000, 8500)], opportunities: [pass(1000, 1100), pass(9000, 9100)] }), {}, { downlinkMbps: 10 });
    expect(result.images[0].deliveredAt).toBeCloseTo(8060 + 150, 3);
    expect(result.images[1].deliveredAt).toBeNull();
    expect(result.undeliveredImages).toBe(1);
  });

  it('follows the design duty cycle when asked', () => {
    const result = plan(access({ durationS: 57300 }), { captureMode: 'duty' }, { dataStorageGb: 1000 });
    expect(result.images).toHaveLength(10);
    expect(result.recordedGb).toBeCloseTo(57300 * 0.2 * 25 / 8000, 6);
  });

  it('plans the sample mission in a daylit orbit plane', () => {
    const result = planOperations(computeAccess(mission, daylit, settings), mission, payload, spacecraft, daylit, settings);
    expect(result.images.filter(i => i.status === 'planned').length).toBeGreaterThanOrEqual(3);
    expect(result.recordedGb - result.deliveredGb).toBeCloseTo(result.endStorageGb, 9);
    expect(planCsv(result).split('\r\n')).toHaveLength(1 + result.images.length + result.contacts.length + result.eclipses.length);
  });

  it('suggests an orbit plane that sees the target when the current one does not', () => {
    expect(computeAccess(mission, sample, settings).opportunities).toHaveLength(0);
    const suggestion = suggestRaan(mission, sample, settings)!;
    const usable = computeAccess(mission, { ...sample, raan: suggestion.raan }, settings).opportunities.filter(p => p.sunElevationDeg >= 10);
    expect(usable).toHaveLength(suggestion.passes);
    expect(suggestion.passes).toBeGreaterThan(0);
  });
});

describe('propellant budget', () => {
  const lifetime = LIFETIME_DEFAULTS;

  it('adds up, and supports exactly the lifetime its margin allows', () => {
    const lifetime = { ...LIFETIME_DEFAULTS, arrivalMs: 5 }, budget = lifetimeBudget(mission, payload, spacecraft, sample, lifetime);
    expect(budget.arrivalMs + budget.dragMs + budget.avoidanceMs + budget.planeMs + budget.disposalMs + budget.reserveMs).toBeCloseTo(budget.requiredMs, 9);
    const atLimit = lifetimeBudget({ ...mission, lifetimeYears: budget.supportedYears }, payload, spacecraft, sample, lifetime);
    expect(atLimit.marginMs).toBeCloseTo(0, 6);
  });

  it('gives panels that follow the Sun their average area in the wind', () => {
    const area = (panelsTurn: boolean) => lifetimeBudget(mission, payload, spacecraft, sample, { ...lifetime, panelsTurn }).dragAreaM2;
    const body = area(false) - spacecraft.panelAreaM2;
    // Averaged round the orbit, step by step, with the Sun in the orbit plane.
    let sum = 0;
    for (let k = 0; k < 3600; k++) sum += Math.abs(Math.cos((k + 0.5) / 3600 * 2 * Math.PI)) / 3600;
    expect(area(true) - body).toBeCloseTo(spacecraft.panelAreaM2 * sum, 6);
  });

  it('counts the drag height from the flattened Earth', () => {
    const drag = (i: number) => lifetimeBudget(mission, payload, spacecraft, orbitFromAltitude(550, i), lifetime).dragMsPerYear;
    // A polar orbit flies 10.7 km higher above the ground on average than one over the equator.
    expect(drag(90)).toBeCloseTo(lifetimeBudget(mission, payload, spacecraft, orbitFromAltitude(560.6925, 0), lifetime).dragMsPerYear, 1);
    expect(drag(90)).toBeLessThan(drag(0));
  });

  it('takes longer to burn as the tank pressure falls and thrusters switch off', () => {
    const flow = spacecraft.thrustN / (spacecraft.ispS * 9.80665), kg = spacecraft.propellantKg;
    const time = (used: number, pressureRatio: number, thrusterOnPct: number) => thrusterTimeS(spacecraft, used, { pressureRatio, thrusterOnPct });
    expect(time(kg, 1, 100)).toBeCloseTo(kg / flow, 6);
    expect(time(kg, 1, 50)).toBeCloseTo(2 * kg / flow, 6);
    // The same tank emptied in small steps, with gas pressure × gas volume held constant.
    let seconds = 0; const steps = 20000, step = kg / 2 / steps;
    for (let k = 0; k < steps; k++) { const gas = 1 + 2.5 * (k + 0.5) * step / kg; seconds += step / (flow / gas); }
    expect(time(kg / 2, 3.5, 100)).toBeCloseTo(seconds, 4);
    expect(thrusterTimeS({ ...spacecraft, thrustN: 0 }, kg, lifetime)).toBe(0);
  });

  it('explains unusable settings', () => {
    expect(lifetimeInputError(lifetime)).toBeNull();
    expect(lifetimeInputError({ ...lifetime, arrivalMs: -1 })).toMatch(/first orbit/);
    expect(lifetimeInputError({ ...lifetime, pressureRatio: 0.5 })).toMatch(/pressure/);
    expect(lifetimeInputError({ ...lifetime, thrusterOnPct: 0 })).toMatch(/on-time/);
  });

  it('uses vis-viva for a single perigee-lowering burn', () => {
    const orbit = orbitFromAltitude(550, 97.6, 0), r = EARTH_RADIUS + 550, rp = EARTH_RADIUS + 200;
    const expected = (Math.sqrt(MU / r) - Math.sqrt(2 * MU * rp / (r * (r + rp)))) * 1000;
    expect(lifetimeBudget(mission, payload, spacecraft, orbit, lifetime).disposalMs).toBeCloseTo(expected, 6);
  });

  it('needs more drag make-up lower down and raises a high orbit instead of lowering it', () => {
    const at = (km: number) => lifetimeBudget(mission, payload, spacecraft, orbitFromAltitude(km, 97.6), lifetime);
    expect(at(400).dragMsPerYear).toBeGreaterThan(at(550).dragMsPerYear * 8);
    expect(at(35786).disposalKind).toBe('raise');
    expect(at(35786).dragMsPerYear).toBe(0);
    expect(at(35786).disposalMs).toBeCloseTo(10.8, 0);
  });
});

describe('input checks', () => {
  it('explains unusable values and accepts the sample mission', () => {
    expect(opsInputError(mission, payload, spacecraft, sample, settings)).toBeNull();
    expect(opsInputError(mission, payload, { ...spacecraft, batteryWh: 0 }, sample, settings)).toMatch(/Battery capacity/);
    expect(opsInputError(mission, payload, spacecraft, { ...sample, i: 181 }, settings)).toMatch(/Inclination/);
    expect(opsInputError(mission, payload, spacecraft, sample, { ...settings, stations: [{ id: 'custom', name: 'Custom station', lat: 95, lon: 0 }] })).toMatch(/Custom station/);
  });

  it('does not judge revisit from a plan shorter than the requirement', () => {
    const result = plan(access({}));
    expect(assessPlan(result, mission, { ...settings, days: 1 }, null).find(c => c.id === 'OPS-IMAGING')!.pass).toBeNull();
  });
});
