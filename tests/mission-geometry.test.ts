import { describe, expect, it } from 'vitest';
import { missionGeometry, orbitFromAltitude, type Mission, type Payload } from '../src/engineering';

const mission: Mission = {
  name: 'Coordinate fixture',
  type: 'Earth Observation',
  target: 'User-defined target',
  targetPoint: { latitudeDeg: 12.5, longitudeDeg: 77.25, datum: 'WGS84' },
  revisitDays: 2,
  lifetimeYears: 2,
  minElevationDeg: 10,
  maxMassKg: 50,
  launchSite: 'Test site',
};

const payload: Payload = {
  name: 'Optical payload',
  massKg: 4,
  powerW: 10,
  dataRateMbps: 1,
  fovDeg: 12,
  resolutionM: 10,
  dutyCyclePct: 10,
  focalLengthMm: 500,
  detectorPitchUm: 5,
};

describe('explicit geodetic point target contract', () => {
  it('uses the supplied WGS84 coordinates instead of resolving a target name', () => {
    const result = missionGeometry(mission, payload, orbitFromAltitude(550, 97.6), new Date('2026-01-01T00:00:00.000Z'));
    expect(result.valid).toBe(true);
    expect(result.target).toEqual({ lat: 12.5, lon: 77.25, datum: 'WGS84' });
  });

  it('rejects missing or out-of-range target coordinates rather than guessing from a name', () => {
    const missing = { ...mission, targetPoint: undefined } as unknown as Mission;
    const outOfRange = { ...mission, targetPoint: { latitudeDeg: 95, longitudeDeg: 77, datum: 'WGS84' as const } };
    const orbit = orbitFromAltitude(550, 97.6);
    expect(missionGeometry(missing, payload, orbit, new Date('2026-01-01T00:00:00.000Z'))).toMatchObject({
      valid: false,
      error: expect.stringMatching(/coordinates/i),
    });
    expect(missionGeometry(outOfRange, payload, orbit, new Date('2026-01-01T00:00:00.000Z'))).toMatchObject({
      valid: false,
      error: expect.stringMatching(/latitude/i),
    });
  });
});
