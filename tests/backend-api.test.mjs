import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let apiProcess;
let baseUrl;

async function getAvailablePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolve);
  });

  const address = probe.address();
  if (!address || typeof address === 'string') {
    await new Promise(resolve => probe.close(resolve));
    throw new Error('Could not allocate a local test port.');
  }

  await new Promise((resolve, reject) => {
    probe.close(error => error ? reject(error) : resolve());
  });
  return address.port;
}

async function waitForHealth(url, child) {
  const deadline = Date.now() + 15_000;
  let lastError;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`API process exited before becoming healthy (code ${child.exitCode}).`);
    }

    try {
      const response = await fetch(`${url}/api/v1/health`);
      if (response.ok) return;
      lastError = new Error(`Health endpoint returned HTTP ${response.status}.`);
    } catch (error) {
      lastError = error;
    }

    await new Promise(resolve => setTimeout(resolve, 100));
  }

  throw new Error(`API did not become healthy within 15 seconds: ${lastError}`);
}

beforeAll(async () => {
  const port = await getAvailablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  apiProcess = spawn(process.execPath, ['backend/server.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), OREKIT_SERVICE_URL: '' },
    stdio: 'ignore'
  });
  await waitForHealth(baseUrl, apiProcess);
}, 20_000);

afterAll(() => {
  if (apiProcess && apiProcess.exitCode === null) apiProcess.kill('SIGTERM');
});

describe('standalone orbit-analysis HTTP contract', () => {
  it('fails explicitly when Orekit is not configured instead of returning a misleading fallback', async () => {
    const response = await fetch(`${baseUrl}/api/mission-analysis/orbit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ altitudeKm: 550, inclinationDeg: 97.6, eccentricity: 0.001 })
    });
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.error).toContain('Orekit service is not configured');
  });

  it.each([
    ['numeric strings', { altitudeKm: '550', inclinationDeg: '97.6', eccentricity: '0.001' }],
    ['additional fields', { altitudeKm: 550, inclinationDeg: 97.6, eccentricity: 0.001, surprise: true }],
    ['missing required field', { altitudeKm: 550, inclinationDeg: 97.6 }],
    ['null body', null],
    ['array body', [550, 97.6, 0.001]],
    ['negative propagation time', { altitudeKm: 550, inclinationDeg: 97.6, eccentricity: 0.001, elapsedSeconds: -1 }],
    ['propagation time beyond seven days', { altitudeKm: 550, inclinationDeg: 97.6, eccentricity: 0.001, elapsedSeconds: 604800.01 }],
    ['string propagation time', { altitudeKm: 550, inclinationDeg: 97.6, eccentricity: 0.001, elapsedSeconds: '600' }]
  ])('rejects %s in the request contract', async (_label, requestBody) => {
    const response = await fetch(`${baseUrl}/api/mission-analysis/orbit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(requestBody)
    });
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toEqual(expect.any(String));
    expect(payload.error.length).toBeGreaterThan(0);
  });

  it('rejects a physically Earth-intersecting orbit even when each field is in range', async () => {
    const response = await fetch(`${baseUrl}/api/mission-analysis/orbit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ altitudeKm: 120, inclinationDeg: 45, eccentricity: 0.02 })
    });
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toContain('intersects Earth');
  });

  it('returns a structured JSON error for malformed JSON', async () => {
    const response = await fetch(`${baseUrl}/api/mission-analysis/orbit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"altitudeKm":'
    });
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(payload.error).toBe('Request body must be valid JSON.');
  });

  it('returns a structured JSON error when the request body exceeds 64 KiB', async () => {
    const body = JSON.stringify({
      altitudeKm: 550,
      inclinationDeg: 97.6,
      eccentricity: 0.001,
      padding: 'x'.repeat(70 * 1024)
    });
    const response = await fetch(`${baseUrl}/api/mission-analysis/orbit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body
    });
    const payload = await response.json();

    expect(response.status).toBe(413);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(payload.error).toBe('Request body exceeds the 64 KiB limit.');
  });

  it('rejects negative simulation time with a structured JSON error', async () => {
    const response = await fetch(`${baseUrl}/api/simulation/propagate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ seconds: -1 })
    });
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe('Simulation time must be finite and non-negative.');
  });

  it('rejects TLE propagation when either TLE line is missing', async () => {
    const response = await fetch(`${baseUrl}/api/simulation/propagate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ seconds: 0, mode: 'tle', tle: { line1: '', line2: '' } })
    });
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toBe('Both TLE lines are required.');
  });

  it.each([
    ['time too far ahead', { seconds: 1e30 }],
    ['text that is not a TLE', { tle: { line1: '1 garbage', line2: '2 garbage' } }],
    ['a TLE whose numbers are not numbers', { tle: { line1: `1 ${'x'.repeat(67)}`, line2: `2 ${'x'.repeat(67)}` } }]
  ])('rejects TLE propagation with %s', async (_label, change) => {
    const tle = { line1: '1 00005U 58002B   00179.78495062  .00000023  00000-0  28098-4 0  4753', line2: '2 00005  34.2682 348.7242 1859667 331.7664  19.3264 10.82419157413667' };
    const send = body => fetch(`${baseUrl}/api/simulation/propagate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'tle', seconds: 60, tle, ...body }) });
    const good = await (await send({})).json();
    expect(good.valid).toBe(true);
    expect(good.r.every(Number.isFinite)).toBe(true);

    const response = await send(change);
    expect([400, 422]).toContain(response.status);
    expect((await response.json()).error).not.toMatch(/Invalid time value/);
  });

  it.each([
    ['an object as the time', { seconds: { toString: 1, valueOf: 1 } }],
    ['text as the time', { seconds: '60' }],
    ['an object as a TLE line', { tle: { line1: { toString: 1 }, line2: '2' } }],
    ['an object as the name', { tle: { name: { toString: 1 }, line1: '1', line2: '2' } }],
    ['a TLE that is only text', { tle: 'x' }]
  ])('answers %s with a 400, not a server error', async (_label, change) => {
    const response = await fetch(`${baseUrl}/api/simulation/propagate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'tle', seconds: 60, ...change }) });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toEqual(expect.any(String));
  });

  it.each(['/.env', '/.git/config.txt', '/.htpasswd'])('answers %s with a 404, not the web page', async address => {
    expect((await fetch(baseUrl + address)).status).toBe(404);
  });

  it.each(['__proto__', 'constructor', 'toString'])('does not treat %s as an imagery asset', async name => {
    expect((await fetch(`${baseUrl}/api/imagery/${name}`)).status).toBe(404);
  });

  it.each([['a bad page address', '/%E0%A4%A', {}], ['a bad API address', '/api/imagery/%E0', {}],
    ['an unsupported encoding', '/api/simulation/propagate', { method: 'POST', headers: { 'content-type': 'application/json', 'content-encoding': 'nope' }, body: '{}' }]
  ])('answers %s with a short JSON error that shows no server details', async (_label, address, options) => {
    const response = await fetch(baseUrl + address, options), text = await response.text();
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(text).not.toMatch(/node_modules|\.mjs|\n\s+at /);
  });

  it('answers unknown API routes with a JSON 404 instead of the web page', async () => {
    const response = await fetch(`${baseUrl}/api/nope`);

    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect((await response.json()).error).toBe('Unknown API route.');
  });

  it('answers missing files with a 404 instead of the web page', async () => {
    const response = await fetch(`${baseUrl}/assets/missing-chunk.js`);

    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).not.toContain('text/html');
  });
});
