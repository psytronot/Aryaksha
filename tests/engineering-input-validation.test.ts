import { describe, expect, it } from 'vitest';
import { orbitFromAltitude, validateEngineeringInputs, propulsionAnalysis, maneuverDeltaV, systemVerification, type Mission, type Payload, type Spacecraft } from '../src/engineering';

const mission: Mission = {
  name: 'Validation fixture', type: 'Technology Demonstration', target: 'Label',
  targetPoint: { latitudeDeg: 0, longitudeDeg: 0, datum: 'WGS84' },
  groundStation: { name: 'Station', latitudeDeg: 13.72, longitudeDeg: 80.23, datum: 'WGS84', elevationMaskDeg: 10 },
  revisitDays: 2, lifetimeYears: 1, minElevationDeg: 10, maxMassKg: 50, launchSite: 'Label',
};
const payload: Payload = {
  name: 'Payload', massKg: 2, powerW: 10, dataRateMbps: 1, fovDeg: 10,
  resolutionM: 10, dutyCyclePct: 20, focalLengthMm: 500, detectorPitchUm: 5,
};
const spacecraft: Spacecraft = {
  busWidthM: 0.1, busHeightM: 0.2, busDepthM: 0.1, dryMassKg: 8,
  panelAreaM2: 0.6, solarEfficiency: 0.25, batteryWh: 80, basePowerW: 12,
  txPowerW: 5, transmitterDutyCyclePct: 10, frequencyMHz: 437, bandwidthMHz: 2,
  txGainDb: 5, rxGainDb: 5, downlinkMbps: 1, dataStorageGb: 8, thrustN: 0.5,
  ispS: 220, propellantKg: 2, inertiaX: 0.08, inertiaY: 0.09, inertiaZ: 0.1,
  pointingAccuracyDeg: 0.2, settlingTimeS: 5, thermalAreaM2: 1.2,
  absorptivity: 0.7, emissivity: 0.85, batteryEfficiencyPct: 90,
  batteryDoDPct: 80, solarDegradationPct: 15, thermalHotFactor: 1.25, thermalColdFactor: 0.9,
};

describe('engineering input validation and diagnostics', () => {
  it('rejects invalid orbit-design inputs instead of creating physically invalid elements', () => {
    expect(() => orbitFromAltitude(0, 97.6)).toThrow(/altitude/i);
    expect(() => orbitFromAltitude(-10, 97.6)).toThrow(/altitude/i);
    expect(() => orbitFromAltitude(550, Number.NaN)).toThrow(/inclination/i);
    expect(() => orbitFromAltitude(550, 181)).toThrow(/inclination/i);
    expect(() => orbitFromAltitude(550, 97.6, 1)).toThrow(/eccentricity/i);
    expect(() => orbitFromAltitude(550, 97.6, -0.1)).toThrow(/eccentricity/i);
  });
  it('reports invalid direct propulsion calls instead of clamping negative propellant', () => {
    const result = propulsionAnalysis({ ...spacecraft, propellantKg: -1 }, payload.massKg);
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/propellant/i);
    expect(Number.isNaN(result.deltaVms)).toBe(true);
  });

  it('reports invalid maneuver geometry instead of calculating with invalid orbit inputs', () => {
    const orbit = orbitFromAltitude(550, 97.6);
    const invalidAltitude = maneuverDeltaV(orbit, -10, 97.6);
    const invalidInclination = maneuverDeltaV(orbit, 600, 181);
    expect(invalidAltitude.valid).toBe(false);
    expect(invalidInclination.valid).toBe(false);
  });

  it('labels the generated reference maneuver as a demonstration scenario, not a mission requirement', () => {
    const orbit = orbitFromAltitude(550, 97.6);
    const result = systemVerification(mission, payload, spacecraft, orbit, new Date('2026-01-01T00:00:00.000Z'));
    expect(result.maneuverScenario).toMatchObject({
      targetAltitudeKm: 650,
      targetInclinationDeg: 97.6,
    });
    expect(result.maneuverScenario.basis).toMatch(/not a mission requirement/i);
  });

  it('accepts valid inputs and preserves physically meaningful zero duty cycles and equatorial coordinates', () => {
    const result = validateEngineeringInputs(
      mission,
      { ...payload, dutyCyclePct: 0 },
      { ...spacecraft, transmitterDutyCyclePct: 0 },
      orbitFromAltitude(550, 97.6),
    );
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it('returns field-level diagnostics for invalid ranges instead of coercing values', () => {
    const result = validateEngineeringInputs(
      { ...mission, groundStation: { ...mission.groundStation, latitudeDeg: 91 } },
      { ...payload, dutyCyclePct: 120 },
      { ...spacecraft, solarEfficiency: 1.5, transmitterDutyCyclePct: 101, actuatorMaxTorqueNm: -0.1 },
      orbitFromAltitude(550, 97.6),
    );
    expect(result.valid).toBe(false);
    const fields = result.issues.map(issue => issue.field);
    expect(fields).toContain('mission.groundStation.latitudeDeg');
    expect(fields).toContain('payload.dutyCyclePct');
    expect(fields).toContain('spacecraft.solarEfficiency');
    expect(fields).toContain('spacecraft.transmitterDutyCyclePct');
    expect(fields).toContain('spacecraft.actuatorMaxTorqueNm');
  });
  it('rejects propulsion mass arithmetic that overflows despite finite inputs', () => {
    const result = propulsionAnalysis({ ...spacecraft, dryMassKg: Number.MAX_VALUE, propellantKg: Number.MAX_VALUE }, payload.massKg);
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/mass|overflow|finite/i);
  });

  it('rejects non-circular initial orbits for the circular Hohmann maneuver approximation', () => {
    const eccentricOrbit = { ...orbitFromAltitude(550, 97.6), e: 0.1 };
    const result = maneuverDeltaV(eccentricOrbit, 650, 97.6);
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/circular/i);
  });

});
