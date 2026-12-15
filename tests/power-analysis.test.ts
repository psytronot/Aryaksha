import { describe, expect, it } from 'vitest';
import { orbitFromAltitude, powerAnalysis, type Mission, type Payload, type Spacecraft } from '../src/engineering';

const mission: Mission = {
  name: 'EPS fixture', type: 'Technology Demonstration', target: 'Fixture',
  targetPoint: { latitudeDeg: 0, longitudeDeg: 0, datum: 'WGS84' },
  groundStation: { name: 'Fixture station', latitudeDeg: 13.72, longitudeDeg: 80.23, datum: 'WGS84', elevationMaskDeg: 10 },
  revisitDays: 2, lifetimeYears: 1, minElevationDeg: 10, maxMassKg: 50, launchSite: 'Test',
};
const payload: Payload = {
  name: 'Fixture payload', massKg: 2, powerW: 10, dataRateMbps: 1,
  fovDeg: 10, resolutionM: 10, dutyCyclePct: 20, focalLengthMm: 500, detectorPitchUm: 5,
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

describe('scenario-based EPS energy balance', () => {
  it('reports named solar-array and transmitter-duty assumptions', () => {
    const result = powerAnalysis(mission, payload, spacecraft, orbitFromAltitude(550, 97.6));
    expect(result.valid).toBe(true);
    expect(result.transmitterDutyCyclePct).toBe(10);
    expect(result.solarArrayPerformanceFactor).toBe(0.72);
    expect(result.assumptions.join(' ')).toMatch(/circular/i);
  });

  it('rejects invalid battery and power inputs instead of silently clamping them', () => {
    const result = powerAnalysis(mission, payload, { ...spacecraft, batteryWh: -10 }, orbitFromAltitude(550, 97.6));
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/battery/i);
  });

  it('reports an unmet eclipse-energy requirement without clamping the remaining battery energy to zero', () => {
    const highLoad = { ...spacecraft, basePowerW: 10000 };
    const result = powerAnalysis(mission, payload, highLoad, orbitFromAltitude(550, 97.6));
    expect(result.valid).toBe(true);
    expect(result.batteryEndWh).toBeLessThan(0);
    expect(result.unmetEclipseEnergyWh).toBeGreaterThan(0);
    expect(result.pass).toBe(false);
  });
  it('rejects finite EPS inputs whose energy arithmetic overflows', () => {
    const result = powerAnalysis(mission, payload, { ...spacecraft, basePowerW: Number.MAX_VALUE, txPowerW: Number.MAX_VALUE }, orbitFromAltitude(550, 97.6));
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/overflow|finite/i);
  });
});
