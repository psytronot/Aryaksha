import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { evaluateOnRealPowerLog, readRecordings } from '../src/evaluation/realPowerLog';

const recordings = readRecordings(gunzipSync(readFileSync(new URL('./fixtures/birds-eps.txt.gz', import.meta.url))).toString());

describe('Fault Diagnosis on real BIRDS satellite power telemetry', () => {
  it('has the satellites and the dead panels the data set describes', () => {
    expect(recordings).toHaveLength(48);
    expect(recordings.reduce((sum, r) => sum + r.rows.length, 0)).toBe(31725);
    for (const { satellite, date, rows } of recordings) {
      const plusY = rows.map(row => row[1]).filter(Number.isFinite).sort((a, b) => a - b);
      const high = plusY[Math.floor(0.99 * plusY.length)];
      if (['UGUISU', 'RAAVANA'].includes(satellite)) expect(high, `${satellite} ${date}`).toBeLessThan(30);
      else expect(high, `${satellite} ${date}`).toBeGreaterThan(200);
    }
  });

  // The page shows this file. After changing the diagnosis, update it with: npx vitest run tests/realPowerLog.test.ts -u
  it('gives the results shown on the Model Evaluation page', async () => {
    const results = await evaluateOnRealPowerLog(recordings);
    await expect(`${JSON.stringify(results, null, 2)}\n`).toMatchFileSnapshot('../src/evaluation/realPowerLogResults.json');
    // The page says these in words.
    expect(results.relationsTested).toBe(1);
    expect(results.test.recordings).toBe(results.added[0].recordings + results.test.alerts.length + results.test.notTested);
    for (const { eclipseLoad: [before, after] } of results.test.alerts) {
      expect(Math.abs(after - before)).toBeGreaterThan(0.055);
      expect(Math.abs(after - before)).toBeLessThan(0.105);
    }
    expect(results.added.every(fault => fault.found === fault.named)).toBe(true);
  }, 60000);
});
