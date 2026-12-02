import { describe, expect, it } from 'vitest';
import { communicationsAnalysis, orbitFromAltitude, type Mission, type Payload, type Spacecraft } from '../src/engineering';

const mission: Mission = {
  name: 'Ground-station contact fixture', type: 'Technology Demonstration', target: 'Target label',
  targetPoint: { latitudeDeg: 0, longitudeDeg: 0, datum: 'WGS84' },
  groundStation: { name: 'Explicit station', latitudeDeg: 13.72, longitudeDeg: 80.23, datum: 'WGS84', elevationMaskDeg: 10 },
  revisitDays: 2, lifetimeYears: 1, minElevationDeg: 10, maxMassKg: 50, launchSite: 'Launch site label',
};
const payload: Payload = {
  name: 'Fixture payload', massKg: 2, powerW: 10, dataRateMbps: 1,
  fovDeg: 10, resolutionM: 10, dutyCyclePct: 20, focalLengthMm: 500, detectorPitchUm: 5,
};
const spacecraft = {
  busWidthM: 0.1, busHeightM: 0.2, busDepthM: 0.1, dryMassKg: 8,
  panelAreaM2: 0.6, solarEfficiency: 0.25, batteryWh: 80, basePowerW: 12,
  txPowerW: 5, transmitterDutyCyclePct: 10, frequencyMHz: 437, bandwidthMHz: 2,
  txGainDb: 5, rxGainDb: 5, downlinkMbps: 1, dataStorageGb: 8, thrustN: 0.5,
  ispS: 220, propellantKg: 2, inertiaX: 0.08, inertiaY: 0.09, inertiaZ: 0.1,
  pointingAccuracyDeg: 0.2, settlingTimeS: 5, thermalAreaM2: 1.2,
  absorptivity: 0.7, emissivity: 0.85, batteryEfficiencyPct: 90,
  batteryDoDPct: 80, solarDegradationPct: 15, thermalHotFactor: 1.25, thermalColdFactor: 0.9,
  receiverNoiseFigureDb: 3, additionalLinkLossesDb: 2, requiredCnrDb: 10,
} as Spacecraft;

describe('explicit ground-station geometry and RF link budget', () => {
  it('uses station coordinates and elevation mask to derive contact windows', () => {
    const result = communicationsAnalysis(mission, payload, spacecraft, orbitFromAltitude(550, 97.6), new Date('2026-01-01T00:00:00.000Z'));
    expect(result.valid).toBe(true);
    expect(result.groundStation).toMatchObject({ name: 'Explicit station', latitudeDeg: 13.72, longitudeDeg: 80.23 });
    expect(result.contactsPerDay).toBe(result.contactWindows.length);
    expect(result.assumptions.join(' ')).toMatch(/geometric/i);
  });

  it('matches Orekit ElevationDetector rise/set reference times within the spherical-model tolerance', () => {
    const referenceMission: Mission = {
      ...mission,
      groundStation: { name: 'Orekit testIssue110 station', latitudeDeg: 35, longitudeDeg: 149.8, datum: 'WGS84', elevationMaskDeg: 5 },
    };
    const referenceOrbit = {
      altitudeKm: 621.863,
      a: 7000,
      e: 0,
      i: 180 / 2.2,
      raan: 90,
      argp: 0,
      nu: 0,
    };
    const result = communicationsAnalysis(
      referenceMission,
      payload,
      spacecraft,
      referenceOrbit,
      new Date('2000-01-01T12:00:00.000Z'),
    );
    expect(result.valid).toBe(true);
    if (!result.valid) throw new Error(result.error);
    expect(result.contactWindows.length).toBeGreaterThan(0);
    expect(Math.abs(result.contactWindows[0].startSeconds - 478.945)).toBeLessThan(10);
    expect(Math.abs(result.contactWindows[0].endSeconds - 665.721)).toBeLessThan(10);
  });

  it('returns no contacts for a high-latitude station beyond the orbit inclination at an extreme elevation mask', () => {
    const edgeMission: Mission = {
      ...mission,
      groundStation: { name: 'Polar edge station', latitudeDeg: 89, longitudeDeg: 0, datum: 'WGS84', elevationMaskDeg: 89 },
    };
    const edgeOrbit = { altitudeKm: 621.863, a: 7000, e: 0, i: 180 / 2.2, raan: 90, argp: 0, nu: 0 };
    const result = communicationsAnalysis(edgeMission, payload, spacecraft, edgeOrbit, new Date('2000-01-01T12:00:00.000Z'));
    expect(result.valid).toBe(true);
    if (!result.valid) throw new Error(result.error);
    expect(result.contactWindows).toHaveLength(0);
    expect(result.contactsPerDay).toBe(0);
  });

  it('rejects invalid station coordinates instead of falling back to a named location', () => {
    const invalidMission = { ...mission, groundStation: { ...mission.groundStation, latitudeDeg: 95 } };
    const result = communicationsAnalysis(invalidMission, payload, spacecraft, orbitFromAltitude(550, 97.6), new Date('2026-01-01T00:00:00.000Z'));
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/latitude/i);
  });
  it('rejects invalid analysis epochs before propagation', () => {
    const result = communicationsAnalysis(mission, payload, spacecraft, orbitFromAltitude(550, 97.6), new Date('invalid'));
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/epoch/i);
  });
});
