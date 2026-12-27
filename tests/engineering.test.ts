import { describe, expect, it } from 'vitest';
import {
  adcsAnalysis, communicationsAnalysis, linkInputError, surfaceInputError, MAX_CODING_GAIN_DB, missionGeometry, orbitFromAltitude, orbitInputError, powerAnalysis, systemVerification, targetCoordinates,
  type Mission, type Payload, type Spacecraft
} from '../src/engineering';
import { worldLandPath } from '../src/worldLand';
import { calculate } from '../src/ScientificCalculator';

// The sample mission the app opens with.
const mission: Mission = {
  name: 'AgriWatch-01', type: 'Earth Observation', target: 'India',
  revisitDays: 2, lifetimeYears: 2, minElevationDeg: 10, maxMassKg: 50, launchSite: 'Sriharikota, India'
};
const payload: Payload = {
  name: 'Camera', massKg: 4.2, powerW: 18, dataRateMbps: 25, fovDeg: 12, resolutionM: 5,
  dutyCyclePct: 20, focalLengthMm: 550, detectorPitchUm: 5
};
const spacecraft: Spacecraft = {
  busWidthM: 0.1, busHeightM: 0.2, busDepthM: 0.1, dryMassKg: 8, panelAreaM2: 0.6, solarEfficiency: 0.25,
  batteryWh: 80, basePowerW: 12, txPowerW: 5, frequencyMHz: 437, bandwidthMHz: 2, txGainDb: 5, rxGainDb: 5, codingGainDb: 0, pointingLossDb: 0,
  downlinkMbps: 1, dataStorageGb: 8, thrustN: 0.5, ispS: 220, propellantKg: 2, inertiaX: 0.08, inertiaY: 0.09,
  inertiaZ: 0.1, pointingAccuracyDeg: 0.2, settlingTimeS: 5, thermalAreaM2: 1.2, absorptivity: 0.7,
  emissivity: 0.85, batteryEfficiencyPct: 90, batteryDoDPct: 80, solarDegradationPct: 15, solarLossPct: 28, dragAreaM2: 0,
  thermalHotFactor: 1.25, thermalColdFactor: 0.9
};
const orbit = orbitFromAltitude(550, 97.6);
const check = (result: ReturnType<typeof systemVerification>, id: string) => result.checks.find(item => item.id === id)!;

describe('radio link settings', () => {
  const link = (change: Partial<Spacecraft>) => communicationsAnalysis(mission, payload, { ...spacecraft, ...change }, orbit);
  it('adds coding gain to the margin and takes pointing loss off it', () => {
    const plain = link({}), set = link({ codingGainDb: 5.5, pointingLossDb: 2 });
    expect(plain.requiredCnrDb).toBe(10);
    expect(set.requiredCnrDb).toBeCloseTo(4.5, 9);
    expect(set.receivedDbm).toBeCloseTo(plain.receivedDbm - 2, 9);
    expect(set.marginDb).toBeCloseTo(plain.marginDb + 3.5, 9);
  });
  it('refuses more coding gain than any code can give, and a negative loss', () => {
    expect(MAX_CODING_GAIN_DB).toBeCloseTo(11.59, 2);
    expect(linkInputError(spacecraft)).toBeNull();
    expect(linkInputError({ ...spacecraft, codingGainDb: 12 })).toMatch(/Coding gain/);
    expect(linkInputError({ ...spacecraft, pointingLossDb: -1 })).toMatch(/ointing loss/);
    expect(linkInputError({ ...spacecraft, pointingLossDb: NaN })).toMatch(/ointing loss/);
  });
});

describe('solar losses and drag area', () => {
  it('takes the loss off the panel output, and 28% is the old fixed factor of 0.72', () => {
    const output = (solarLossPct: number) => powerAnalysis(mission, payload, { ...spacecraft, solarLossPct }, orbitFromAltitude(550, 97.6)).sunlitGenerationW;
    expect(output(28)).toBeCloseTo(output(0) * 0.72, 9);
    expect(output(14)).toBeCloseTo(output(0) * 0.86, 9);
  });
  it('refuses values that cannot be real, and Verification fails with them', () => {
    expect(surfaceInputError(spacecraft)).toBeNull();
    for (const [bad, message] of [[{ solarLossPct: 100 }, /Solar losses/], [{ solarLossPct: -1 }, /Solar losses/], [{ dragAreaM2: -1 }, /drag area/], [{ dragAreaM2: NaN }, /drag area/]] as const) {
      expect(surfaceInputError({ ...spacecraft, ...bad })).toMatch(message);
      expect(systemVerification(mission, payload, { ...spacecraft, ...bad }, orbitFromAltitude(550, 97.6)).checks[0]).toMatchObject({ id: 'SYS-INPUT', pass: false });
    }
  });
});

describe('orbit input limits', () => {
  it('accepts every built-in preset', () => {
    for (const [altitude, inclination] of [[400, 51.6], [420, 51.6], [550, 97.6], [650, 98], [820, 98.7], [20200, 55], [35786, 0]]) {
      expect(orbitInputError(orbitFromAltitude(altitude, inclination))).toBeNull();
    }
  });

  it.each([
    ['below Earth', { altitudeKm: -7000, a: -621.863 }],
    ['blank altitude', { altitudeKm: 0, a: 6378.137 }],
    ['beyond the model range', { altitudeKm: 3_000_000, a: 3_006_378.137 }],
    ['hyperbolic', { e: 1.2 }],
    ['perigee inside Earth', { e: 0.5 }],
    ['not a number', { raan: Number.NaN }]
  ])('rejects an orbit that is %s', (_name, patch) => {
    const broken = { ...orbit, ...patch };
    expect(orbitInputError(broken)).toBeTruthy();
    expect(check(systemVerification(mission, payload, spacecraft, broken), 'SYS-INPUT').pass).toBe(false);
  });
});

describe('mission target', () => {
  it('reads coordinates and named targets', () => {
    expect(targetCoordinates('-14.2, -51.9')).toEqual({ lat: -14.2, lon: -51.9 });
    expect(targetCoordinates('Chennai')).toEqual({ lat: 13.0827, lon: 80.2707 });
    expect(targetCoordinates('95, 10')).toBeNull();
    expect(targetCoordinates('Brazil')).toBeNull();
  });

  it('says the target is unknown and still reports the footprint', () => {
    const known = missionGeometry(mission, payload, orbit);
    const unknown = missionGeometry({ ...mission, target: 'Brazil' }, payload, orbit);
    expect(unknown.revisitStatus).toBe('UNKNOWN_TARGET');
    expect(unknown.passesWithinRequirement).toBe(false);
    expect(unknown.footprintRadiusKm).toBeCloseTo(known.footprintRadiusKm, 9);
  });
});

describe('verification checks', () => {
  it('keeps the sample mission result at 8 of 10', () => {
    const result = systemVerification(mission, payload, spacecraft, orbit);
    expect(result.checks.filter(item => !item.pass).map(item => item.id)).toEqual(['MIS-REV', 'COMMS-LINK']);
    expect(result.passCount).toBe(8);
  });

  it('fails a battery that cannot last through eclipse', () => {
    const small = { ...spacecraft, batteryWh: 1 };
    expect(powerAnalysis(mission, payload, small, orbit).pass).toBe(false);
    const eps = check(systemVerification(mission, payload, small, orbit), 'EPS-MARGIN');
    expect(eps).toMatchObject({ pass: false, unit: 'Wh' });
    expect(eps.value).toBeLessThan(0);
  });

  it('judges the hot and cold cases separately', () => {
    const result = systemVerification(mission, payload, { ...spacecraft, thermalHotFactor: 4 }, orbit);
    expect(check(result, 'THM-HOT').pass).toBe(false);
    expect(check(result, 'THM-COLD').pass).toBe(true);
  });
});

describe('world map coastlines', () => {
  it('never draws a line across the map where land crosses 180 degrees', () => {
    for (const ring of worldLandPath(3600, 1800).split('Z').filter(Boolean)) {
      const xs = ring.slice(1).split('L').map(point => point.split(' ').map(Number));
      xs.slice(1).forEach(([x, y], i) => {
        // Only the closing edge along the South Pole may be this long.
        if (Math.abs(x - xs[i][0]) > 1800) expect([y, xs[i][1]]).toEqual([1800, 1800]);
      });
    }
  });
});

describe('calculator precedence', () => {
  it.each([
    ['-3^2', -9], ['(-3)^2', 9], ['2^-1', 0.5], ['2^3^2', 512], ['2×-3', -6], ['5--3', 8], ['-sin(30)', -0.5], ['1-2^2', -3]
  ])('evaluates %s', (expression, expected) => {
    expect(calculate(expression, 'DEG')).toBeCloseTo(expected, 12);
  });

  it('judges pointing against the field of view, not the pixel', () => {
    const point = (pointingAccuracyDeg: number, fovDeg: number) => adcsAnalysis({ ...spacecraft, pointingAccuracyDeg }, { ...payload, fovDeg }, orbitFromAltitude(705, 98.2));
    expect(point(0.02, 3)).toMatchObject({ pointingPass: true });
    expect(point(0.02, 0.1)).toMatchObject({ pointingPass: false });
    // 6.76 km/s over the ground, 705 km up, half a pixel per line.
    expect(point(0.02, 3).steadinessDegPerS).toBeCloseTo(0.5 * 6.76 / 705 * 180 / Math.PI, 2);
  });
});
