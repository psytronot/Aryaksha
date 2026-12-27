import { describe, expect, it } from 'vitest';
import { adcsAnalysis, orbitFromAltitude, type Payload, type Spacecraft } from '../src/engineering';

const spacecraft: Spacecraft = {
  busWidthM: 0.1, busHeightM: 0.2, busDepthM: 0.1,
  dryMassKg: 8, panelAreaM2: 0.6, solarEfficiency: 0.25, batteryWh: 80, basePowerW: 12,
  txPowerW: 5, transmitterDutyCyclePct: 10, frequencyMHz: 437, bandwidthMHz: 2, txGainDb: 5, rxGainDb: 5,
  downlinkMbps: 1, dataStorageGb: 8, thrustN: 0.5, ispS: 220, propellantKg: 2,
  inertiaX: 0.08, inertiaY: 0.09, inertiaZ: 0.1, pointingAccuracyDeg: 0.2,
  settlingTimeS: 5, thermalAreaM2: 1.2, absorptivity: 0.7, emissivity: 0.85,
  batteryEfficiencyPct: 90, batteryDoDPct: 80, solarDegradationPct: 15,
  thermalHotFactor: 1.25, thermalColdFactor: 0.9,
};

const payload: Payload = {
  name: 'Optical payload', massKg: 4, powerW: 10, dataRateMbps: 1,
  fovDeg: 12, resolutionM: 10, dutyCyclePct: 10, focalLengthMm: 500, detectorPitchUm: 5,
};

describe('ADCS preliminary torque estimate boundary', () => {
  it('does not invent actuator capability when no rated torque is supplied', () => {
    const result = adcsAnalysis(spacecraft, payload, orbitFromAltitude(550, 97.6));
    expect(result.actuatorMarginNm).toBeNull();
    expect(result.actuatorAssessment).toBe('NOT_ASSESSED');
    expect(result.fidelity).toMatch(/preliminary/i);
  });

  it('compares against an explicitly supplied actuator torque without treating it as validated hardware data', () => {
    const configured = { ...spacecraft, actuatorMaxTorqueNm: 0.05 };
    const result = adcsAnalysis(configured, payload, orbitFromAltitude(550, 97.6));
    if (!result.valid) throw new Error(result.error);
    if (result.requiredTorqueNm === null) throw new Error('Torque estimate was not calculated.');
    expect(result.actuatorMarginNm).toBeCloseTo(0.05 - result.requiredTorqueNm, 12);
    expect(result.actuatorAssessment).toBe('USER_INPUT_NOT_VERIFIED');
  });

  it('rejects non-physical inertia and settling-time inputs instead of clamping them', () => {
    const invalidInertia = adcsAnalysis({ ...spacecraft, inertiaX: -1 }, payload, orbitFromAltitude(550, 97.6));
    const invalidSettling = adcsAnalysis({ ...spacecraft, settlingTimeS: 0 }, payload, orbitFromAltitude(550, 97.6));
    expect(invalidInertia.valid).toBe(false);
    expect(invalidInertia.error).toMatch(/inertia/i);
    expect(invalidSettling.valid).toBe(false);
    expect(invalidSettling.error).toMatch(/settling/i);
  });
  it('rejects finite ADCS inputs whose torque arithmetic overflows', () => {
    const result = adcsAnalysis({ ...spacecraft, inertiaX: Number.MAX_VALUE, settlingTimeS: 1e-100 }, payload, orbitFromAltitude(550, 97.6));
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/overflow|finite/i);
  });
});
