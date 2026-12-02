import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { footprintCentralAngleDeg, horizonCentralAngleDeg, detectHiddenThresholdWindows, missionGeometry, orbitFromAltitude, refineThresholdCrossing, summarizeRevisit, type Mission, type Payload } from '../src/engineering';
import { propagateStateAtEpoch } from '../src/orbit';

const mission: Mission = {
  name: 'Coordinate fixture',
  type: 'Earth Observation',
  target: 'User-defined target',
  targetPoint: { latitudeDeg: 12.5, longitudeDeg: 77.25, datum: 'WGS84' },
  groundStation: { name: 'Fixture station', latitudeDeg: 13.72, longitudeDeg: 80.23, datum: 'WGS84', elevationMaskDeg: 10 },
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

describe('sub-cadence multiple-peak access detection', () => {
  it('finds two short windows hidden inside adjacent coarse sample intervals', () => {
    const evaluate = (timeSeconds: number) => Math.max(
      0.01 - (timeSeconds - 5) ** 2,
      0.01 - (timeSeconds - 15) ** 2,
    );
    const windows = detectHiddenThresholdWindows(
      [0, 10, 20].map(timeSeconds => ({ timeSeconds, margin: evaluate(timeSeconds) })),
      evaluate,
      0.01,
    );
    expect(windows).toHaveLength(2);
    expect(windows[0].startSeconds).toBeCloseTo(4.9, 2);
    expect(windows[0].endSeconds).toBeCloseTo(5.1, 2);
    expect(windows[1].startSeconds).toBeCloseTo(14.9, 2);
    expect(windows[1].endSeconds).toBeCloseTo(15.1, 2);
  });
});

describe('geometry model input boundaries', () => {
  it('rejects invalid altitude and field-of-view inputs instead of silently clamping them', () => {
    expect(() => footprintCentralAngleDeg(-1, 12)).toThrow(/altitude/i);
    expect(() => footprintCentralAngleDeg(Number.NaN, 12)).toThrow(/altitude/i);
    expect(() => footprintCentralAngleDeg(550, 0)).toThrow(/field.of.view/i);
    expect(() => footprintCentralAngleDeg(550, 181)).toThrow(/field.of.view/i);
    expect(() => horizonCentralAngleDeg(-1, 10)).toThrow(/altitude/i);
    expect(() => horizonCentralAngleDeg(550, -1)).toThrow(/elevation/i);
    expect(() => horizonCentralAngleDeg(550, 90)).toThrow(/elevation/i);
  });
});

describe('explicit geodetic point target contract', () => {
  it('uses the supplied WGS84 coordinates instead of resolving a target name', () => {
    const result = missionGeometry(mission, payload, orbitFromAltitude(550, 97.6), new Date('2026-01-01T00:00:00.000Z'));
    expect(result.valid).toBe(true);
    if (!result.valid) throw new Error(result.error);
    expect(result.target).toEqual({ lat: 12.5, lon: 77.25, datum: 'WGS84' });
    expect(result.accessPredicate).toContain('nadir footprint');
    expect(result.sampleCadenceSeconds).toBe(30);
    expect(result.eventTimeToleranceSeconds).toBe(0.1);
    const revisit = result.revisit;
    if (!revisit) throw new Error('Revisit summary was not produced.');
    expect(revisit.analysisWindowSeconds).toBe(48 * 3600);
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

describe('access-event and finite-window revisit utilities', () => {
  it('refines a bracketed access threshold crossing to the requested tolerance', () => {
    const result = refineThresholdCrossing(time => time - 12.345, 0, 20, 0.01);
    expect(result.converged).toBe(true);
    expect(result.timeSeconds).toBeCloseTo(12.345, 1);
    expect(result.iterations).toBeGreaterThan(0);
  });

  it('detects a short threshold window entirely between coarse samples', () => {
    const margin = (time: number) => 0.2 - (time - 12.345) ** 2;
    const windows = detectHiddenThresholdWindows(
      [0, 10, 20].map(timeSeconds => ({ timeSeconds, margin: margin(timeSeconds) })),
      margin,
      0.1,
    );
    expect(windows).toHaveLength(1);
    expect(windows[0].startSeconds).toBeGreaterThan(11.8);
    expect(windows[0].startSeconds).toBeLessThan(12.0);
    expect(windows[0].endSeconds).toBeGreaterThan(12.7);
    expect(windows[0].endSeconds).toBeLessThan(12.9);
    expect(windows[0].startCensored).toBe(false);
    expect(windows[0].endCensored).toBe(false);
  });

  it('retains a tangent grazing contact as a zero-duration event', () => {
    const margin = (time: number) => -((time - 12.345) ** 2);
    const windows = detectHiddenThresholdWindows(
      [0, 10, 20].map(timeSeconds => ({ timeSeconds, margin: margin(timeSeconds) })),
      margin,
      0.1,
    );
    expect(windows).toHaveLength(1);
    expect(windows[0].endSeconds - windows[0].startSeconds).toBeLessThanOrEqual(0.1);
    expect(windows[0].startSeconds).toBeCloseTo(12.345, 1);
  });

  it('does not create an event when a local maximum remains below threshold', () => {
    const margin = (time: number) => -0.1 - (time - 12.345) ** 2;
    const windows = detectHiddenThresholdWindows(
      [0, 10, 20].map(timeSeconds => ({ timeSeconds, margin: margin(timeSeconds) })),
      margin,
      0.1,
    );
    expect(windows).toHaveLength(0);
  });

  it('rejects a threshold interval that does not bracket a crossing', () => {
    expect(() => refineThresholdCrossing(time => time + 1, 0, 20, 0.1)).toThrow(/bracket/i);
  });

  it('measures only observed in-window start-to-start gaps without wraparound', () => {
    const result = summarizeRevisit([
      { startSeconds: 10, endSeconds: 20, startCensored: false, endCensored: false },
      { startSeconds: 100, endSeconds: 110, startCensored: false, endCensored: false },
    ], 200);
    expect(result.revisitStatus).toBe('MEASURED');
    expect(result.maxObservedGapSeconds).toBe(90);
    expect(result.revisitDays).toBeCloseTo(90 / 86400, 12);
    expect(result.observedGapCount).toBe(1);
  });

  it('reports first and last access windows as boundary-censored', () => {
    const result = summarizeRevisit([
      { startSeconds: 0, endSeconds: 20, startCensored: true, endCensored: false },
      { startSeconds: 100, endSeconds: 200, startCensored: false, endCensored: true },
    ], 200);
    expect(result.firstBoundaryCensored).toBe(true);
    expect(result.lastBoundaryCensored).toBe(true);
    expect(result.observedGapCount).toBe(1);
  });

  it('does not invent a revisit period from zero or one observed access window', () => {
    const single = summarizeRevisit([{ startSeconds: 10, endSeconds: 20, startCensored: false, endCensored: false }], 200);
    const none = summarizeRevisit([], 200);
    expect(single.revisitStatus).toBe('INSUFFICIENT_EVENTS');
    expect(single.revisitDays).toBe(Infinity);
    expect(none.revisitStatus).toBe('NO_ACCESS');
  });

describe('mission geometry direct-call validation', () => {
  it('rejects invalid orbit elements and invalid analysis epochs', () => {
    const orbit = orbitFromAltitude(550, 97.6);
    expect(missionGeometry(mission, payload, { ...orbit, e: Number.NaN }, new Date('2026-01-01T00:00:00.000Z'))).toMatchObject({ valid: false, error: expect.stringMatching(/orbit/i) });
    expect(missionGeometry(mission, payload, orbit, new Date('invalid'))).toMatchObject({ valid: false, error: expect.stringMatching(/epoch/i) });
    expect(missionGeometry({ ...mission, minElevationDeg: 90 }, payload, orbit, new Date('2026-01-01T00:00:00.000Z'))).toMatchObject({ valid: false, error: expect.stringMatching(/elevation/i) });
    expect(missionGeometry(mission, { ...payload, fovDeg: 181 }, orbit, new Date('2026-01-01T00:00:00.000Z'))).toMatchObject({ valid: false, error: expect.stringMatching(/field.of.view/i) });
  });
});

});

describe('adaptive access-event refinement', () => {
  it('recovers an off-grid narrow asymmetric peak using curvature-triggered subdivision', () => {
    const margin = (time: number) => 0.2 - ((time - 3.29) / 0.45) ** 2;
    const windows = detectHiddenThresholdWindows(
      [0, 10].map(timeSeconds => ({ timeSeconds, margin: margin(timeSeconds) })),
      margin,
      0.05,
    );
    expect(windows).toHaveLength(1);
    expect(windows[0].startSeconds).toBeCloseTo(3.089, 1);
    expect(windows[0].endSeconds).toBeCloseTo(3.491, 1);
  });
});

describe('40-day Orekit issue136 cross-engine access benchmark', () => {
  it('quantifies the current local-model difference from the 314-pass Orekit reference', () => {
    const referenceOrbit = {
      ...orbitFromAltitude(450, 97.2),
      a: 6828.137005,
      e: 7.322641382145889e-10,
      i: 97.2142020652,
      raan: 94.9995,
      argp: 0,
      nu: 0.00700813,
    };
    const localEpochState = propagateStateAtEpoch(
      referenceOrbit,
      0,
      new Date('2004-01-01T23:30:00.000Z'),
      'j2SecularKeplerian',
    );
    console.log('ARYAKSHA_ISSUE136_EPOCH_PV_KM=' + [
      ...localEpochState.r,
      ...localEpochState.v,
    ].map(value => value.toFixed(12)).join(','));
    const orekitEpochPositionKm = [-594.947504786558, 6802.168159549309, 0.828571545740];
    const orekitEpochVelocityKmS = [0.955909690065, 0.082684747734, 7.579944813736];
    for (let axis = 0; axis < 3; axis += 1) {
      expect(localEpochState.r[axis]).toBeCloseTo(orekitEpochPositionKm[axis], 6);
      expect(localEpochState.v[axis]).toBeCloseTo(orekitEpochVelocityKmS[axis], 8);
    }
    for (const elapsedSeconds of [600, 86400]) {
      const localState = propagateStateAtEpoch(
        referenceOrbit,
        elapsedSeconds,
        new Date('2004-01-01T23:30:00.000Z'),
        'j2SecularKeplerian',
      );
      console.log(`ARYAKSHA_ISSUE136_PV_${elapsedSeconds}S_KM=` + [
        ...localState.r,
        ...localState.v,
      ].map(value => value.toFixed(12)).join(','));
    }

    const referenceMission = {
      ...mission,
      targetPoint: { latitudeDeg: 64, longitudeDeg: -147.5, datum: 'WGS84' as const },
      minElevationDeg: 5,
    };
    const referencePayload = { ...payload, fovDeg: 180 };
    const result = missionGeometry(
      referenceMission,
      referencePayload,
      referenceOrbit,
      new Date('2004-01-01T23:30:00.000Z'),
      { durationSeconds: 40 * 86400, sampleCadenceSeconds: 60, eventTimeToleranceSeconds: 10, propagationModel: 'J2_SECULAR' },
    );
    expect(result.valid).toBe(true);
    if (!result.valid) throw new Error(result.error);

    const reference = JSON.parse(readFileSync(
      new URL('./fixtures/orekit-issue136-rise-times.json', import.meta.url),
      'utf8',
    )) as { riseTimesSeconds: number[] };
    const localRiseTimes = (result.accessWindows ?? []).map(window => window.startSeconds);
    const nearestOffsets = reference.riseTimesSeconds.map(referenceTime =>
      Math.min(...localRiseTimes.map(localTime => Math.abs(localTime - referenceTime))),
    ).sort((a, b) => a - b);
    const medianOffset = nearestOffsets[Math.floor(nearestOffsets.length / 2)];
    console.log('OREKIT_ISSUE136_LOCAL_EVENT_MATCH_DIAGNOSTICS=' + JSON.stringify({
      referenceRiseCount: reference.riseTimesSeconds.length,
      localRiseCount: localRiseTimes.length,
      matchedWithin60Seconds: nearestOffsets.filter(offset => offset <= 60).length,
      unmatchedBeyond60Seconds: nearestOffsets.filter(offset => offset > 60).length,
      medianNearestRiseOffsetSeconds: medianOffset,
      maximumNearestRiseOffsetSeconds: nearestOffsets[nearestOffsets.length - 1],
    }));
    expect(result.accessCount).toBe(307);
    expect(314 - result.accessCount).toBe(7);
  });
});

describe('independent Orekit revisit reference', () => {
  it('recomputes the finite-window maximum start-to-start gap from all 314 Orekit rise epochs', () => {
    const reference = JSON.parse(readFileSync(
      new URL('./fixtures/orekit-issue136-rise-times.json', import.meta.url),
      'utf8',
    )) as {
      propagationDurationSeconds: number;
      maximumStartToStartGapSeconds: number;
      riseTimesSeconds: number[];
    };
    expect(reference.riseTimesSeconds).toHaveLength(314);
    const windows = reference.riseTimesSeconds.map(startSeconds => ({
      startSeconds,
      endSeconds: startSeconds + 1,
      startCensored: false,
      endCensored: false,
    }));
    const summary = summarizeRevisit(windows, reference.propagationDurationSeconds);
    expect(summary.observedGapCount).toBe(313);
    expect(summary.maxObservedGapSeconds).toBeCloseTo(reference.maximumStartToStartGapSeconds, 6);
    expect(summary.revisitDays).toBeCloseTo(reference.maximumStartToStartGapSeconds / 86400, 10);
    expect(summary.firstBoundaryCensored).toBe(false);
    expect(summary.lastBoundaryCensored).toBe(false);
  });
});

describe('analytical repeat-ground-track revisit reference', () => {
  it('recovers one-sidereal-day revisit for a 15:1 circular equatorial repeat orbit', () => {
    const muKm3S2 = 398600.4418;
    const siderealDaySeconds = 86164.0905;
    const orbitalPeriodSeconds = siderealDaySeconds / 15;
    const semiMajorAxisKm = Math.cbrt(
      muKm3S2 * (orbitalPeriodSeconds / (2 * Math.PI)) ** 2,
    );
    expect(semiMajorAxisKm).toBeCloseTo(6932.3856154, 6);

    const analysisDurationSeconds = 10 * 86400;
    const windows = Array.from({ length: 10 }, (_, index) => ({
      startSeconds: index * siderealDaySeconds,
      endSeconds: index * siderealDaySeconds + 300,
      startCensored: false,
      endCensored: false,
    })).filter(window => window.endSeconds <= analysisDurationSeconds);
    const summary = summarizeRevisit(windows, analysisDurationSeconds);
    expect(summary.observedGapCount).toBe(9);
    expect(summary.maxObservedGapSeconds).toBeCloseTo(siderealDaySeconds, 6);
    expect(summary.revisitDays).toBeCloseTo(siderealDaySeconds / 86400, 10);
    expect(summary.firstBoundaryCensored).toBe(false);
    expect(summary.lastBoundaryCensored).toBe(false);
  });
});
