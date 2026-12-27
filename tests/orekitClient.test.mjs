import { describe, expect, it, vi } from 'vitest';
import { requestOrbitAnalysis } from '../backend/orekitClient.mjs';

const input = { altitudeKm: 550, inclinationDeg: 97.6, eccentricity: 0.001, elapsedSeconds: 0 };
const json = (status, body = {}, headers = {}) => new Response(JSON.stringify(body), { status, headers });

function harness(...responses) {
  let clock = 0;
  const fetchImpl = vi.fn(async () => {
    const next = responses.length > 1 ? responses.shift() : responses[0];
    if (next instanceof Error) throw next;
    return next.clone();
  });
  const sleep = vi.fn(async ms => { clock += ms; });
  return { fetchImpl, sleep, now: () => clock, elapsed: () => clock };
}

describe('Orekit client', () => {
  it('retries brief host failures and returns the engine result', async () => {
    const h = harness(json(429), new TypeError('fetch failed'), json(200, { valid: true }));
    await expect(requestOrbitAnalysis('https://orekit.test', input, h)).resolves.toEqual({ valid: true });
    expect(h.fetchImpl).toHaveBeenCalledTimes(3);
    expect(h.fetchImpl).toHaveBeenLastCalledWith('https://orekit.test/api/v1/orbit/analysis', expect.objectContaining({ body: JSON.stringify(input) }));
  });

  it('reports a persistent host failure within seconds', async () => {
    const h = harness(json(502));
    await expect(requestOrbitAnalysis('https://orekit.test', input, h)).rejects.toThrow('returned HTTP 502 after 3 attempt(s)');
    expect(h.elapsed()).toBeLessThan(10_000);
  });

  it('does not retry a rejected request', async () => {
    const h = harness(json(400));
    await expect(requestOrbitAnalysis('https://orekit.test', input, h)).rejects.toThrow('returned HTTP 400');
    expect(h.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('honours Retry-After when it asks for longer than the default delay', async () => {
    const h = harness(json(429, {}, { 'retry-after': '20' }), json(200, { valid: true }));
    await requestOrbitAnalysis('https://orekit.test', input, h);
    expect(h.sleep).toHaveBeenCalledWith(20_000);
  });

  it('gives up instead of sleeping past the deadline', async () => {
    const h = harness(json(429, {}, { 'retry-after': '3600' }));
    await expect(requestOrbitAnalysis('https://orekit.test', input, h)).rejects.toThrow('HTTP 429 after 1 attempt(s)');
    expect(h.sleep).not.toHaveBeenCalled();
  });

  it('reports a request that hangs until the deadline', async () => {
    const fetchImpl = vi.fn((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    await expect(requestOrbitAnalysis('https://orekit.test', input, { fetchImpl, deadlineMs: 20 })).rejects.toThrow('did not answer');
  });
});
