import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIssFeedHandler } from '../backend/issFeed.mjs';

const START = Date.UTC(2024, 0, 2);
const line1 = '1 25544U 98067A   24001.50000000  .00016717  00000+0  30163-3 0  9990';
const line2 = '2 25544  51.6416  17.0426 0004105  61.5794  53.7712 15.50000000432109';
const celestrak = () => new Response(`ISS (ZARYA)\r\n${line1}\r\n${line2}\r\n`);
const fallback = () => new Response(JSON.stringify({ header: 'ISS (ZARYA)', line1, line2 }));

async function call(handler) {
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({}, res);
  return res;
}

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe('live ISS feed', () => {
  it('downloads once per two-hour update', async () => {
    let clock = START;
    const fetchImpl = vi.fn(async () => celestrak());
    const handler = createIssFeedHandler({ fetchImpl, now: () => clock });
    expect((await call(handler)).body).toMatchObject({ name: 'ISS (ZARYA)', line1, line2, source: 'CelesTrak GP', cached: false, stale: false });
    expect((await call(handler)).body.cached).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    clock += 2 * 60 * 60 * 1000;
    await call(handler);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('uses the second source when CelesTrak cannot be reached', async () => {
    const fetchImpl = vi.fn(async url => {
      if (url.includes('celestrak')) throw new TypeError('fetch failed');
      return fallback();
    });
    expect((await call(createIssFeedHandler({ fetchImpl, now: () => START }))).body).toMatchObject({ line1, source: 'wheretheiss.at' });
  });

  it('leaves failing sources alone for 15 minutes', async () => {
    let clock = START;
    const fetchImpl = vi.fn(async () => new Response('', { status: 403 }));
    const handler = createIssFeedHandler({ fetchImpl, now: () => clock });
    expect((await call(handler)).code).toBe(502);
    expect((await call(handler)).code).toBe(502);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    clock += 15 * 60 * 1000;
    await call(handler);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it('rejects out-of-date elements and marks retained data as stale', async () => {
    let clock = START;
    const fetchImpl = vi.fn(async url => url.includes('celestrak') ? celestrak() : fallback());
    const handler = createIssFeedHandler({ fetchImpl, now: () => clock });
    await call(handler);
    clock += 30 * 24 * 60 * 60 * 1000;
    expect((await call(handler)).body).toMatchObject({ line1, cached: true, stale: true });
    expect((await call(createIssFeedHandler({ fetchImpl, now: () => clock }))).code).toBe(502);
  });
});
