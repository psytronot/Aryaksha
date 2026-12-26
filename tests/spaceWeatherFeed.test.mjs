import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSpaceWeatherHandler, parseSpaceWeather } from '../backend/spaceWeatherFeed.mjs';

const csv = readFileSync('tests/fixtures/space-weather.csv', 'utf8');
const START = Date.UTC(2026, 11, 26, 13);
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

async function call(handler) {
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({}, res);
  return res;
}

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe('space weather feed', () => {
  it('takes the latest measured day and leaves forecasts out', () => {
    // 26 December onwards is marked PRD (predicted) in this file.
    expect(parseSpaceWeather(csv, START)).toMatchObject({ date: '2026-12-25', f107: 95.6, f107Average: 105.5, ap: 13 });
    const days = csv.trim().split(/\r?\n/).map(line => line.split(',')).filter(row => row[0] > '2026-10-05' && row[0] <= '2026-12-25');
    expect(days).toHaveLength(81);
    expect(parseSpaceWeather(csv, START).apAverage).toBeCloseTo(days.reduce((sum, row) => sum + Number(row[20]), 0) / 81, 1);
  });

  it('refuses old, damaged or impossible data', () => {
    expect(() => parseSpaceWeather(csv, START + 8 * DAY)).toThrow('out of date');
    expect(() => parseSpaceWeather('<html>Busy</html>', START)).toThrow('no measured day');
    expect(() => parseSpaceWeather('', START)).toThrow('no measured day');
    expect(() => parseSpaceWeather(csv.replace(/95\.6,92\.5,OBS/, '0.0,0.0,OBS'), START)).toThrow('unexpected values');
  });

  it('downloads once per update, also for visitors who arrive together', async () => {
    let clock = START;
    const fetchImpl = vi.fn(async () => new Response(csv));
    const handler = createSpaceWeatherHandler({ fetchImpl, now: () => clock });
    const [first] = await Promise.all([call(handler), call(handler)]);
    expect(first).toMatchObject({ code: 200, body: { date: '2026-12-25', source: 'CelesTrak', stale: false } });
    clock += 3 * HOUR - 1;
    await call(handler);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    clock += 1;
    await call(handler);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('keeps the last reading for a week when updates fail, and waits 15 minutes between tries', async () => {
    let clock = START, down = false;
    const fetchImpl = vi.fn(async () => { if (down) throw new TypeError('fetch failed'); return new Response(csv); });
    const handler = createSpaceWeatherHandler({ fetchImpl, now: () => clock });
    await call(handler);
    down = true;
    clock += 3 * HOUR;
    expect((await call(handler)).body).toMatchObject({ date: '2026-12-25', stale: true });
    clock += 14 * MINUTE;
    await call(handler);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    clock += 8 * DAY;
    expect((await call(handler)).code).toBe(502);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('says so when there has never been a reading', async () => {
    const handler = createSpaceWeatherHandler({ fetchImpl: async () => new Response('', { status: 503 }), now: () => START });
    expect(await call(handler)).toMatchObject({ code: 502, body: { error: expect.stringContaining('unavailable') } });
  });
});
