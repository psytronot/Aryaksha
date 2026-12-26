import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { createCors, securityHeaders } from '../backend/security.mjs';

const blueprint = readFileSync('render.yaml', 'utf8');
const SITE = 'https://site.test';

afterEach(() => vi.unstubAllEnvs());

function call(allowed, { origin, method = 'GET' } = {}) {
  const headers = {}, result = { headers, status: undefined, passedOn: false };
  const res = { setHeader: (name, value) => { headers[name] = value; }, status(code) { result.status = code; return this; }, end() {} };
  createCors(allowed)({ method, headers: { origin } }, res, () => { result.passedOn = true; });
  return result;
}

it('gives the static site the same security headers as the backend, plus the API address', () => {
  const api = blueprint.match(/VITE_API_ORIGIN=(\S+)/)[1];
  const published = Object.fromEntries([...blueprint.matchAll(/path: \/\*\n\s+name: (\S+)\n\s+value: (.+)/g)].map(([, name, value]) => [name, value.replace(/^"|"$/g, '')]));
  vi.stubEnv('OREKIT_SERVICE_URL', 'https://aryaksha-orekit-quality-preview.onrender.com');
  const expected = {};
  securityHeaders({}, { setHeader: (name, value) => { expected[name] = value; } }, () => {});
  expected['Content-Security-Policy'] = expected['Content-Security-Policy'].replace('; worker-src', ` ${api}; worker-src`);
  expect(published).toEqual(expected);
});

it('answers only the listed site, and says so to caches', () => {
  expect(call(`${SITE}/ , https://other.test`, { origin: SITE })).toMatchObject({ passedOn: true, headers: { 'Access-Control-Allow-Origin': SITE, Vary: 'Origin' } });
  for (const origin of ['https://evil.test', 'https://site.test.evil.test', 'null', undefined]) {
    expect(call(SITE, { origin }).headers).toEqual({ Vary: 'Origin' });
  }
});

it('answers the browser check before a POST', () => {
  expect(call(SITE, { origin: SITE, method: 'OPTIONS' })).toMatchObject({ passedOn: false, status: 204, headers: { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'content-type' } });
});

it('stays closed when unset or invalid', () => {
  for (const allowed of [undefined, '', '*', 'site.test', 'data:text/plain,x']) expect(call(allowed, { origin: allowed === 'data:text/plain,x' ? 'null' : SITE }).headers['Access-Control-Allow-Origin']).toBeUndefined();
});
