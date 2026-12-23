import { describe, expect, it } from 'vitest';
import { footprintCentralAngleDeg, orbitFromAltitude } from '../src/engineering';
import {
  benchmarks, REFERENCE_MISSION, REFERENCE_PAYLOAD, REFERENCE_SPACECRAFT, runBenchmark, runBenchmarks
} from '../src/evaluation/benchmarks';
import { DEFAULT_THRESHOLD, evaluateDetector, syntheticChannel } from '../src/evaluation/detectorEvaluation';
import { missionChecks } from '../src/evaluation/missionChecks';
import type { Benchmark } from '../src/evaluation/types';
import { analyzeTelemetryCsv } from '../src/orbitalLabTelemetry';

const sample = (reference: number[], model: number[], tolerance: Benchmark['tolerance']): Benchmark => ({
  id: 'T', model: 'two-body', quantity: '', setup: '', evidence: 'EXACT', source: '', unit: 'km', tolerance, ifOutside: '',
  compute: () => ({ reference, model })
});

describe('benchmark runner', () => {
  it('applies relative and absolute tolerances to the length of the difference', () => {
    expect(runBenchmark(sample([3, 4], [3, 4.4], { kind: 'relative', value: 0.1 }))).toMatchObject({ verdict: 'AGREES' });
    expect(runBenchmark(sample([3, 4], [3, 4.6], { kind: 'relative', value: 0.1 }))).toMatchObject({ verdict: 'OUTSIDE' });
    expect(runBenchmark(sample([0], [0.2], { kind: 'absolute', value: 0.1 }))).toMatchObject({ verdict: 'OUTSIDE', relativeError: null });
  });

  it('never reports agreement for a missing, mismatched or throwing result', () => {
    const tolerance = { kind: 'relative', value: 1 } as const;
    expect(runBenchmark(sample([1], [NaN], tolerance)).verdict).toBe('ERROR');
    expect(runBenchmark(sample([1, 2], [1], tolerance)).verdict).toBe('ERROR');
    expect(runBenchmark(sample([0], [1], tolerance)).verdict).toBe('OUTSIDE');
    expect(runBenchmark(sample([0], [0], tolerance)).verdict).toBe('AGREES');
    expect(runBenchmark({ ...sample([1], [1], tolerance), compute: () => { throw new Error('boom'); } }))
      .toMatchObject({ verdict: 'ERROR', message: 'boom' });
  });

  it('has unique ids', () => {
    expect(new Set(benchmarks.map(item => item.id)).size).toBe(benchmarks.length);
  });
});

describe('Aryaksha models', () => {
  // These are known limits, shown to the user on the page. If you improve one of these models, remove it
  // from this list and update its card in src/knowledge/modelCards.ts.
  it('agree with every reference except the known limits', async () => {
    const results = await runBenchmarks();
    expect(results.filter(item => item.verdict === 'ERROR')).toEqual([]);
    expect(results.filter(item => item.verdict === 'OUTSIDE').map(item => item.id).sort())
      .toEqual(['ACC-PASSES', 'ATM-200', 'ATM-800', 'LNK-CONTACT']);
    // The pass count means nothing unless the detailed search finds passes to compare with.
    const passes = results.find(item => item.id === 'ACC-PASSES')!;
    expect(passes.reference[0]).toBeGreaterThanOrEqual(10);
    expect(passes.modelValue[0]).toBeLessThan(passes.reference[0]);
  }, 30_000);

  it('gives a wide field of view its true footprint, and stops at the horizon', () => {
    // A 60° cone from 550 km used to be reported as reaching the horizon, 23° away.
    expect(footprintCentralAngleDeg(550, 60)).toBeCloseTo(2.896, 3);
    expect(footprintCentralAngleDeg(550, 160)).toBeCloseTo(22.984, 3);
  });
});

describe('mission checks', () => {
  it('compares the quick and detailed models for low, medium and geostationary orbits', () => {
    for (const [altitude, inclination] of [[400, 51.6], [550, 97.6], [35786, 0]]) {
      const checks = missionChecks(REFERENCE_MISSION, REFERENCE_PAYLOAD, REFERENCE_SPACECRAFT, orbitFromAltitude(altitude, inclination));
      expect(checks).toHaveLength(3);
      expect(JSON.stringify(checks)).not.toMatch(/NaN|Infinity|undefined/);
    }
  });

  it('knows every ground station the link model can choose', () => {
    for (const launchSite of ['Sriharikota', 'Bengaluru', 'Chennai', 'Mumbai', 'Kourou']) {
      expect(() => missionChecks({ ...REFERENCE_MISSION, launchSite }, REFERENCE_PAYLOAD, REFERENCE_SPACECRAFT, orbitFromAltitude(550, 97.6))).not.toThrow();
    }
  });
});

describe('detector evaluation', () => {
  it('is repeatable and consistent', async () => {
    const [first, second] = await Promise.all([evaluateDetector(7), evaluateDetector(7)]);
    expect(first).toEqual(second);
    for (const score of first.scores) expect(score.truePositives + score.falseNegatives).toBe(first.faultySamples);
    const recall = first.scores.map(score => score.recall);
    expect(recall).toEqual([...recall].sort((a, b) => b - a));
  });

  it('sweeps thresholds the same way the detector applies them', async () => {
    const evaluation = await evaluateDetector(7);
    const used = evaluation.scores.find(score => score.threshold === DEFAULT_THRESHOLD)!;
    let flagged = 0;
    for (const [index, fault] of (['spike', 'step', 'drift', 'stuck'] as const).entries()) {
      for (let run = 0; run < 5; run++) {
        const { values } = syntheticChannel(fault, 7 + index * 100 + run);
        const rows = values.map((value, k) => `${new Date(Date.UTC(2026, 0, 1) + k * 60000).toISOString()},${value}`);
        // No threshold passed, so this also fails if the detector's own default moves away from ours.
        flagged += (await analyzeTelemetryCsv(['timestamp,t', ...rows].join('\n'))).anomalies.length;
      }
    }
    expect(used.truePositives + used.falsePositives).toBe(flagged);
  });
});
