import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { diagnoseTelemetryCsv } from '../src/faultDiagnosis';
import { evaluateOnRealTelemetry, readStretches } from '../src/evaluation/realTelemetry';

const stretches = readStretches(gunzipSync(readFileSync(new URL('./fixtures/ops-sat-ad.txt.gz', import.meta.url))).toString());

describe('detector on real OPS-SAT telemetry', () => {
  it('has the size and labels the data set publishes', () => {
    const count = (training: boolean, faulty: boolean) => stretches.filter(item => item.training === training && item.faulty === faulty).length;
    expect(stretches.reduce((sum, item) => sum + item.values.length, 0)).toBe(303493);
    expect([count(true, false), count(true, true), count(false, false), count(false, true)]).toEqual([1273, 321, 416, 113]);
    expect(stretches.every(item => item.times.length === item.values.length && item.values.every(Number.isFinite))).toBe(true);
  });

  // The page shows this file. After changing the detector, update it with: npx vitest run tests/realTelemetry.test.ts -u
  it('gives the results shown on the Model Evaluation page', async () => {
    const results = evaluateOnRealTelemetry(stretches);
    await expect(`${JSON.stringify(results, null, 2)}\n`).toMatchFileSnapshot('../src/evaluation/realTelemetryResults.json');
    const used = results.scores.find(score => score.threshold === 4.5)!;
    expect(used.found / used.faulty).toBeGreaterThan(0.7);
    expect(used.falseAlarms / used.healthy).toBeLessThan(0.1);
  }, 60000);

  it('cannot be read by Fault Diagnosis, which says so and does not guess', async () => {
    const { channel, times, values } = stretches.find(item => item.faulty && item.values.length > 200)!;
    const csv = [`timestamp,${channel}`, ...values.map((value, k) => `${new Date(times[k] * 1000).toISOString()},${value}`)].join('\n');
    const outcome = await diagnoseTelemetryCsv(csv, 'ops-sat.csv').then(result => result.verdict, (cause: Error) => cause.message);
    expect(outcome).toMatch(/NOT_ASSESSED|channel/i);
  });
});
